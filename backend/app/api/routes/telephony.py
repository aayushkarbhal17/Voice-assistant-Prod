from __future__ import annotations

import base64
from datetime import datetime, timezone
import json
import logging
from fastapi import (
    APIRouter,
    Depends,
    Header,
    HTTPException,
    Query,
    Request,
    Response,
    WebSocket,
    WebSocketDisconnect,
    status,
)
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.database import SessionLocal, get_db
from app.services import escalation_service, telephony_service
from app.services.escalation_service import EscalationNotFoundError
from app.services.live_session_manager import session_registry

logger = logging.getLogger("aria.telephony_routes")

router = APIRouter(prefix="/telephony", tags=["telephony"])


async def _validate_twilio_webhook(
    request: Request,
    x_twilio_signature: str | None = Header(default=None, alias="X-Twilio-Signature"),
) -> dict[str, str]:
    form = await request.form()
    params = {str(k): str(v) for k, v in form.items()}

    if not settings.twilio_auth_token.strip():
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Twilio auth token is not configured.",
        )

    # Reconstruct external webhook URL if behind reverse proxy/tunnel
    base = settings.resolved_public_webhook_base_url
    if base:
        qs = f"?{request.url.query}" if request.url.query else ""
        full_url = f"{base}{request.url.path}{qs}"
    else:
        full_url = str(request.url)

    valid = telephony_service.verify_twilio_signature(x_twilio_signature, full_url, params)
    if not valid and full_url != str(request.url):
        valid = telephony_service.verify_twilio_signature(x_twilio_signature, str(request.url), params)

    if not valid:
        logger.warning("Rejected Twilio webhook due to invalid signature on %s", request.url.path)
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Invalid Twilio signature.")
    return params


@router.post("/twilio/answer")
async def twilio_answer_webhook(
    escalation_id: str = Query(...),
    _: dict[str, str] = Depends(_validate_twilio_webhook),
    db: Session = Depends(get_db),
) -> Response:
    logger.info("[handoff escalation=%s] stage=manager_answered_webhook", escalation_id)
    try:
        esc = escalation_service.get_escalation(db, escalation_id)
    except EscalationNotFoundError:
        xml = telephony_service.build_twiml_hangup("Escalation record not found. Goodbye.")
        return Response(content=xml, media_type="application/xml")

    bridge = session_registry.get(esc.call_session_id)
    if bridge is None or bridge.closed:
        escalation_service.update_escalation(
            db,
            esc.id,
            status="Failed",
            call_outcome="customer_disconnected_before_answer",
            ended_at=datetime.now(timezone.utc),
        )
        xml = telephony_service.build_twiml_hangup(
            "The customer call is no longer connected. Thank you."
        )
        return Response(content=xml, media_type="application/xml")

    intro = telephony_service.build_manager_intro_text(
        customer_name=esc.customer_name,
        customer_phone=esc.customer_phone,
        order_number=esc.order_number,
        issue_summary=esc.issue_summary,
        escalation_reason=esc.escalation_reason,
    )
    xml = telephony_service.build_twiml_manager_answer(
        escalation_id=esc.id,
        intro_text=intro,
        base_url=settings.resolved_public_webhook_base_url,
    )
    return Response(content=xml, media_type="application/xml")


@router.post("/twilio/accept")
async def twilio_accept_webhook(
    escalation_id: str = Query(...),
    params: dict[str, str] = Depends(_validate_twilio_webhook),
    db: Session = Depends(get_db),
) -> Response:
    digits = params.get("Digits", "").strip()
    logger.info("[handoff escalation=%s] stage=manager_accept_gather digits=%s", escalation_id, digits or "-")
    try:
        esc = escalation_service.get_escalation(db, escalation_id)
    except EscalationNotFoundError:
        return Response(
            content=telephony_service.build_twiml_hangup("Escalation record not found."),
            media_type="application/xml",
        )

    bridge = session_registry.get(esc.call_session_id)
    if digits != "1":
        escalation_service.update_escalation(
            db,
            esc.id,
            status="Failed",
            call_outcome="manager_declined",
            ended_at=datetime.now(timezone.utc),
        )
        if bridge:
            await bridge.notify_handoff_failed("manager_declined")
        return Response(
            content=telephony_service.build_twiml_hangup("Transfer declined. Goodbye."),
            media_type="application/xml",
        )

    if bridge is None or bridge.closed:
        escalation_service.update_escalation(
            db,
            esc.id,
            status="Failed",
            call_outcome="customer_disconnected",
            ended_at=datetime.now(timezone.utc),
        )
        return Response(
            content=telephony_service.build_twiml_hangup("The customer is no longer on the line."),
            media_type="application/xml",
        )

    escalation_service.update_escalation(
        db,
        esc.id,
        status="Connected",
        call_outcome="manager_accepted",
        connected_at=datetime.now(timezone.utc),
    )

    base = settings.resolved_public_webhook_base_url
    ws_base = base.replace("https://", "wss://").replace("http://", "ws://")
    stream_ws_url = f"{ws_base}/api/v1/telephony/twilio/media/{esc.id}"
    xml = telephony_service.build_twiml_bridge_stream(stream_ws_url=stream_ws_url)
    return Response(content=xml, media_type="application/xml")


@router.post("/twilio/status")
async def twilio_status_webhook(
    escalation_id: str = Query(...),
    params: dict[str, str] = Depends(_validate_twilio_webhook),
    db: Session = Depends(get_db),
) -> dict:
    call_status = params.get("CallStatus", "").strip().lower()
    call_sid = params.get("CallSid", "").strip() or None

    try:
        esc = escalation_service.get_escalation(db, escalation_id)
    except EscalationNotFoundError:
        return {"ok": True, "ignored": "escalation_not_found"}

    # Idempotent handling for webhook retries
    bridge = session_registry.get(esc.call_session_id)

    if call_status in ("initiated", "ringing", "queued"):
        if esc.status == "Pending":
            escalation_service.update_escalation(
                db,
                esc.id,
                status="Calling",
                telephony_call_sid=call_sid,
                call_outcome=call_status,
            )
        return {"ok": True, "status": esc.status}

    if call_status in ("busy", "no-answer", "failed", "canceled"):
        logger.warning(
            "[handoff escalation=%s] stage=manager_did_not_answer call_status=%s call_sid=%s",
            escalation_id,
            call_status,
            call_sid or "-",
        )
        if esc.status not in ("Failed", "Resolved"):
            escalation_service.update_escalation(
                db,
                esc.id,
                status="Failed",
                telephony_call_sid=call_sid,
                call_outcome=call_status,
                ended_at=datetime.now(timezone.utc),
            )
            if bridge:
                await bridge.notify_handoff_failed(call_status)
        return {"ok": True, "status": "Failed"}

    if call_status == "completed":
        if esc.status == "Connected":
            escalation_service.update_escalation(
                db,
                esc.id,
                status="Resolved",
                telephony_call_sid=call_sid,
                call_outcome="completed",
                ended_at=datetime.now(timezone.utc),
            )
            if bridge:
                await bridge.detach_manager_bridge("Manager call completed")
        elif esc.status in ("Pending", "Calling"):
            escalation_service.update_escalation(
                db,
                esc.id,
                status="Failed",
                telephony_call_sid=call_sid,
                call_outcome="ended_without_bridge",
                ended_at=datetime.now(timezone.utc),
            )
            if bridge:
                await bridge.notify_handoff_failed("manager_hung_up_before_accept")
    return {"ok": True}


@router.websocket("/twilio/media/{escalation_id}")
async def twilio_media_stream_ws(websocket: WebSocket, escalation_id: str) -> None:
    await websocket.accept()
    logger.info("[escalation=%s] Twilio Media Stream WebSocket accepted", escalation_id)

    with SessionLocal() as db:
        try:
            esc = escalation_service.get_escalation(db, escalation_id)
        except EscalationNotFoundError:
            await websocket.close(code=1008)
            return

    bridge = session_registry.get(esc.call_session_id)
    logger.info(
        "[handoff escalation=%s] stage=bridge_attempted call_session_id=%s bridge_found=%s",
        escalation_id,
        esc.call_session_id,
        bool(bridge and not bridge.closed),
    )
    if bridge is None or bridge.closed:
        with SessionLocal() as db_upd:
            escalation_service.update_escalation(
                db_upd,
                escalation_id,
                status="Failed",
                call_outcome="customer_bridge_unavailable",
                ended_at=datetime.now(timezone.utc),
            )
        await websocket.close(code=1008)
        return

    stream_sid = ""
    try:
        while True:
            raw = await websocket.receive_text()
            msg = json.loads(raw)
            event = msg.get("event")

            if event == "start":
                stream_sid = str((msg.get("start") or {}).get("streamSid") or msg.get("streamSid") or "")
                logger.info(
                    "[handoff escalation=%s] stage=bridge_stream_started call_session_id=%s stream_sid=%s",
                    escalation_id,
                    esc.call_session_id,
                    stream_sid,
                )
                await bridge.attach_manager_bridge(websocket, stream_sid)
            elif event == "media":
                payload = (msg.get("media") or {}).get("payload")
                if payload:
                    mulaw_bytes = base64.b64decode(payload)
                    await bridge.forward_manager_mulaw_to_customer(mulaw_bytes)
            elif event == "stop":
                break
    except WebSocketDisconnect:
        logger.info("[escalation=%s] Twilio Media Stream disconnected", escalation_id)
    finally:
        with SessionLocal() as db:
            try:
                cur = escalation_service.get_escalation(db, escalation_id)
                if cur.status == "Connected":
                    escalation_service.update_escalation(
                        db,
                        escalation_id,
                        status="Resolved",
                        call_outcome="bridge_completed",
                        ended_at=datetime.now(timezone.utc),
                    )
            except Exception:
                pass
        await bridge.detach_manager_bridge("Manager call ended")
