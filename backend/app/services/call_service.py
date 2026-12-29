from datetime import datetime, timezone
from sqlalchemy.orm import Session, joinedload

from app.models.call import Call, TranscriptEntry
from app.schemas.call import CallCreateRequest, CallEndRequest, DashboardMetricsOut
from app.services import order_service, settings_service
from app.services.voice_provider import get_voice_provider


class CallNotFoundError(Exception):
    """Raised when a call ID does not exist."""


def create_call(db: Session, payload: CallCreateRequest) -> Call:
    if payload.order_id:
        order_service.get_order_by_id(db, payload.order_id)

    voice_settings = settings_service.get_voice_settings(db)
    provider = get_voice_provider()
    provider_status = provider.get_status()

    if not voice_settings.is_active:
        initial_status = "rejected"
        initial_outcome = "agent_paused"
    elif provider_status.is_configured:
        initial_status = "active"
        initial_outcome = None
    else:
        initial_status = "awaiting_provider"
        initial_outcome = "unconfigured"

    call = Call(
        customer_name=payload.customer_name.strip() if payload.customer_name else None,
        language=payload.language.strip(),
        status=initial_status,
        outcome=initial_outcome,
        order_id=order_service.normalize_order_id(payload.order_id) if payload.order_id else None,
        provider_name=provider_status.provider_name,
    )
    db.add(call)
    db.flush()

    system_note = (
        f"Call session initialized. {provider_status.detail}"
        if voice_settings.is_active
        else "Aria is currently paused by the support manager."
    )
    db.add(
        TranscriptEntry(
            call_id=call.id,
            speaker="system",
            text=system_note,
            language=call.language,
        )
    )
    db.commit()
    db.refresh(call)
    return call


def end_call(db: Session, call_id: str, payload: CallEndRequest) -> Call:
    call = db.query(Call).filter(Call.id == call_id).first()
    if call is None:
        raise CallNotFoundError(f"Call '{call_id}' was not found.")

    if call.ended_at is None:
        now = datetime.now(timezone.utc)
        started_at = call.started_at
        if started_at.tzinfo is None:
            started_at = started_at.replace(tzinfo=timezone.utc)
        call.ended_at = now
        call.duration_seconds = max(0, int((now - started_at).total_seconds()))

    if payload.outcome == "resolved":
        call.status = "resolved"
    elif payload.outcome == "handoff_required":
        call.status = "pending_handoff"
    else:
        call.status = "ended"

    call.outcome = payload.outcome
    if payload.handoff_reason is not None:
        call.handoff_reason = payload.handoff_reason.strip() or None
    if payload.summary is not None:
        call.summary = payload.summary.strip() or None

    db.add(
        TranscriptEntry(
            call_id=call.id,
            speaker="system",
            text=f"Call ended ({payload.outcome}).",
            language=call.language,
        )
    )
    db.commit()
    db.refresh(call)
    return call


def list_calls(db: Session, limit: int = 50) -> list[Call]:
    return db.query(Call).order_by(Call.started_at.desc()).limit(limit).all()


def get_call_detail(db: Session, call_id: str) -> Call:
    call = (
        db.query(Call)
        .options(joinedload(Call.transcripts))
        .filter(Call.id == call_id)
        .first()
    )
    if call is None:
        raise CallNotFoundError(f"Call '{call_id}' was not found.")
    return call


def get_dashboard_metrics(db: Session) -> DashboardMetricsOut:
    total_calls = db.query(Call).count()
    active_calls = db.query(Call).filter(Call.status.in_(["active", "awaiting_provider"])).count()
    resolved_calls = db.query(Call).filter(Call.status == "resolved").count()
    pending_handoffs = db.query(Call).filter(Call.status == "pending_handoff").count()
    recent_calls = db.query(Call).order_by(Call.started_at.desc()).limit(5).all()

    voice_settings = settings_service.get_voice_settings(db)
    provider_status = get_voice_provider().get_status()

    return DashboardMetricsOut(
        total_calls=total_calls,
        active_calls=active_calls,
        resolved_calls=resolved_calls,
        pending_handoffs=pending_handoffs,
        has_real_calls=total_calls > 0,
        voice_provider_name=provider_status.provider_name,
        voice_provider_configured=provider_status.is_configured,
        agent_active=voice_settings.is_active,
        recent_calls=recent_calls,
    )
