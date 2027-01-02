from __future__ import annotations

import base64
from urllib.parse import parse_qs
import httpx

from app.core.config import settings
from app.models.call import Call
from app.services import escalation_service, settings_service, supabase_service, telephony_service
from app.services.live_session_manager import LiveCallBridge, session_registry
from app.services.policy_engine import PolicyEngine
from app.services.tool_service import ToolCallingService
from tests.test_supabase_manager import _setup_test_app_with_supabase


class _DummyWebSocket:
    def __init__(self) -> None:
        self.sent_json: list[dict] = []
        self.sent_bytes: list[bytes] = []

    async def send_json(self, payload: dict) -> None:
        self.sent_json.append(payload)

    async def send_bytes(self, data: bytes) -> None:
        self.sent_bytes.append(data)


def test_handoff_consent_duplicate_validation_and_unavailable_fallback():
    client, SessionLocal, fake_sb = _setup_test_app_with_supabase()
    fake_sb.store["manager_escalations"] = []
    prev_sid, prev_tok, prev_from, prev_base = (
        settings.twilio_account_sid,
        settings.twilio_auth_token,
        settings.twilio_from_number,
        settings.public_webhook_base_url,
    )
    settings.twilio_account_sid = ""
    settings.twilio_auth_token = ""
    settings.twilio_from_number = ""
    settings.public_webhook_base_url = ""

    try:
        with SessionLocal() as db:
            cfg = settings_service.get_voice_settings(db)
            assert cfg.manager_phone == "9892409460"

            call = Call(language="en", status="active")
            db.add(call)
            db.commit()
            db.refresh(call)

            prompt = PolicyEngine.build_system_instruction(cfg, call_session_id=call.id)
            assert "Would you like me to connect you with our manager for further assistance?" in prompt
            assert call.id in prompt

            # 1. Refused consent -> rejected, zero escalation saved
            refused = ToolCallingService.execute_tool(
                db,
                call,
                "mh-1",
                "request_manager_handoff",
                {
                    "reason": "Customer requested exception",
                    "customer_issue_summary": "Wants partial refund",
                    "customer_consent": False,
                    "call_session_id": call.id,
                },
            )
            assert refused["success"] is False
            assert refused["error_code"] == "CONSENT_REQUIRED"
            assert len(fake_sb.store["manager_escalations"]) == 0

            # 2. Invalid session ID -> rejected
            bad_sess = ToolCallingService.execute_tool(
                db,
                call,
                "mh-2",
                "request_manager_handoff",
                {
                    "reason": "Manual review",
                    "customer_issue_summary": "Order issue",
                    "customer_consent": True,
                    "call_session_id": "CALL-DOESNOTEXIST",
                },
            )
            assert bad_sess["success"] is False
            assert bad_sess["error_code"] == "INVALID_CALL_SESSION"

            ToolCallingService.execute_tool(
                db,
                call,
                "mh-v",
                "get_order_details",
                {"order_number": "ORD-103", "customer_phone": "1177"},
            )

            # 3. Missing Twilio credentials -> honest Failed record + fallback prompt
            no_twilio = ToolCallingService.execute_tool(
                db,
                call,
                "mh-3",
                "request_manager_handoff",
                {
                    "reason": "Customer wants special exception",
                    "customer_issue_summary": "Verified ORD-103, asking for expedited custom handling.",
                    "customer_consent": True,
                    "call_session_id": call.id,
                },
            )
            assert no_twilio["success"] is False
            assert no_twilio["call_initiated"] is False
            assert no_twilio["error_code"] == "MANAGER_UNAVAILABLE"
            assert "unavailable right now" in no_twilio["message"]
            assert len(fake_sb.store["manager_escalations"]) == 1
            esc = fake_sb.store["manager_escalations"][0]
            assert esc["status"] == "Failed"
            assert esc["call_outcome"] == "telephony_not_configured"
            assert esc["manager_phone"] == "9892409460"
            assert esc["order_number"] == "ORD-103"
            assert esc["customer_consent"] is True

        # 4. Protected manager endpoints & privacy of manager_phone
        pub_voice = client.get("/api/v1/settings/voice")
        assert pub_voice.status_code == 200
        assert "manager_phone" not in pub_voice.json()

        mgr_headers = {"Authorization": "Bearer valid-manager-token"}
        assert client.get("/api/v1/manager/settings/escalation-phone").status_code == 401
        assert (
            client.get(
                "/api/v1/manager/settings/escalation-phone",
                headers={"Authorization": "Bearer customer-token"},
            ).status_code
            == 403
        )

        phone_cfg = client.get("/api/v1/manager/settings/escalation-phone", headers=mgr_headers)
        assert phone_cfg.status_code == 200
        assert phone_cfg.json()["manager_phone"] == "9892409460"

        upd_phone = client.put(
            "/api/v1/manager/settings/escalation-phone",
            headers=mgr_headers,
            json={"manager_phone": "+919892409460"},
        )
        assert upd_phone.status_code == 200
        assert upd_phone.json()["manager_phone"] == "+919892409460"

        esc_list = client.get("/api/v1/manager/escalations", headers=mgr_headers)
        assert esc_list.status_code == 200
        assert len(esc_list.json()) == 1
        esc_id = esc_list.json()[0]["id"]

        resolved = client.post(
            f"/api/v1/manager/escalations/{esc_id}/resolve",
            headers=mgr_headers,
            json={"resolution_notes": "Called customer back manually"},
        )
        assert resolved.status_code == 200
        assert resolved.json()["status"] == "Resolved"
    finally:
        settings.twilio_account_sid = prev_sid
        settings.twilio_auth_token = prev_tok
        settings.twilio_from_number = prev_from
        settings.public_webhook_base_url = prev_base
        supabase_service.set_client_override(None)


def test_twilio_http_rejection_and_network_failure_capture():
    _, SessionLocal, fake_sb = _setup_test_app_with_supabase()
    fake_sb.store["manager_escalations"] = []

    prev_sid, prev_tok, prev_from, prev_base = (
        settings.twilio_account_sid,
        settings.twilio_auth_token,
        settings.twilio_from_number,
        settings.public_webhook_base_url,
    )
    settings.twilio_account_sid = "ACtest0000000000000000000000000000"
    settings.twilio_auth_token = "twilio_test_auth_secret_token"
    settings.twilio_from_number = "+13186506286"
    settings.public_webhook_base_url = "https://voice-assistant-prod.onrender.com"

    try:
        # 1. Twilio 400 API rejection (e.g. code 21215 Geo-permissions)
        def reject_handler(request: httpx.Request) -> httpx.Response:
            return httpx.Response(
                400,
                json={
                    "code": 21215,
                    "message": "Account not authorized to call +919892409460. Perhaps you need to enable some international permissions",
                    "status": 400,
                },
            )

        telephony_service.set_httpx_client_factory(
            lambda: httpx.Client(transport=httpx.MockTransport(reject_handler))
        )

        with SessionLocal() as db:
            call = Call(language="en", status="active", customer_name="Ananya Patel", order_id="ORD-103")
            call.verification_status = "verified"
            db.add(call)
            db.commit()
            db.refresh(call)

            rej = ToolCallingService.execute_tool(
                db,
                call,
                "rej-1",
                "request_manager_handoff",
                {
                    "reason": "Manual approval",
                    "customer_issue_summary": "Needs exception on ORD-103",
                    "customer_consent": True,
                    "call_session_id": call.id,
                },
            )
            assert rej["success"] is False
            assert rej["error_code"] == "MANAGER_UNAVAILABLE"
            assert rej["twilio_error_code"] == "21215"
            assert "21215" in rej["call_outcome"]
            assert fake_sb.store["manager_escalations"][0]["status"] == "Failed"
            assert "code_21215" in fake_sb.store["manager_escalations"][0]["call_outcome"]

        # 2. Genuine network exception via httpx.ConnectError
        def network_fail_handler(request: httpx.Request) -> httpx.Response:
            raise httpx.ConnectError("Connection timed out", request=request)

        telephony_service.set_httpx_client_factory(
            lambda: httpx.Client(transport=httpx.MockTransport(network_fail_handler))
        )

        with SessionLocal() as db:
            call2 = Call(language="en", status="active")
            db.add(call2)
            db.commit()
            db.refresh(call2)

            net = ToolCallingService.execute_tool(
                db,
                call2,
                "net-1",
                "request_manager_handoff",
                {
                    "reason": "Escalation requested",
                    "customer_issue_summary": "Customer wants manager",
                    "customer_consent": True,
                    "call_session_id": call2.id,
                },
            )
            assert net["success"] is False
            assert net["call_outcome"] == "twilio_network_error: ConnectError"
    finally:
        telephony_service.set_httpx_client_factory(None)
        settings.twilio_account_sid = prev_sid
        settings.twilio_auth_token = prev_tok
        settings.twilio_from_number = prev_from
        settings.public_webhook_base_url = prev_base
        supabase_service.set_client_override(None)


def test_twilio_outbound_call_signature_bridge_and_duplicate_guard():
    client, SessionLocal, fake_sb = _setup_test_app_with_supabase()
    fake_sb.store["manager_escalations"] = []

    prev_sid, prev_tok, prev_from, prev_base = (
        settings.twilio_account_sid,
        settings.twilio_auth_token,
        settings.twilio_from_number,
        settings.public_webhook_base_url,
    )
    settings.twilio_account_sid = "ACtest0000000000000000000000000000"
    settings.twilio_auth_token = "twilio_test_auth_secret_token"
    settings.twilio_from_number = "+13186506286"
    settings.public_webhook_base_url = "https://voice-assistant-prod.onrender.com"

    captured_requests: list[dict] = []

    def success_twilio_handler(request: httpx.Request) -> httpx.Response:
        parsed = parse_qs(request.content.decode("utf-8"))
        captured_requests.append({"url": str(request.url), "params": parsed})
        return httpx.Response(201, json={"sid": "CA999888777", "status": "queued"})

    telephony_service.set_httpx_client_factory(
        lambda: httpx.Client(transport=httpx.MockTransport(success_twilio_handler))
    )

    try:
        with SessionLocal() as db:
            call = Call(language="en", status="active", customer_name="Ananya Patel", order_id="ORD-103")
            call.verification_status = "verified"
            db.add(call)
            db.commit()
            db.refresh(call)
            call_id = call.id

            dummy_customer_ws = _DummyWebSocket()
            bridge = LiveCallBridge(websocket=dummy_customer_ws, call_id=call_id)
            session_registry.register(call_id, bridge)

            res = ToolCallingService.execute_tool(
                db,
                call,
                "tw-1",
                "request_manager_handoff",
                {
                    "reason": "Customer requested manager",
                    "customer_issue_summary": "Needs manual address exception on ORD-103.",
                    "order_number": "ORD-103",
                    "customer_consent": True,
                    "call_session_id": call_id,
                    "manager_phone": "+911111111111",  # Must be ignored in favor of backend settings
                },
            )
            assert res["success"] is True
            assert res["call_initiated"] is True
            assert res["status"] == "Calling"
            assert res["telephony_call_sid"] == "CA999888777"
            assert len(captured_requests) == 1
            assert captured_requests[0]["params"]["To"] == ["+919892409460"]
            assert captured_requests[0]["params"]["From"] == ["+13186506286"]
            assert captured_requests[0]["params"]["StatusCallbackEvent"] == [
                "initiated",
                "ringing",
                "answered",
                "completed",
            ]
            escalation_id = res["escalation_id"]

            # Duplicate handoff in same session -> blocked
            dup = ToolCallingService.execute_tool(
                db,
                call,
                "tw-2",
                "request_manager_handoff",
                {
                    "reason": "Second try",
                    "customer_issue_summary": "Still waiting",
                    "customer_consent": True,
                    "call_session_id": call_id,
                },
            )
            assert dup["success"] is False
            assert dup["duplicate_prevented"] is True
            assert dup["error_code"] == "DUPLICATE_HANDOFF_BLOCKED"
            assert len(captured_requests) == 1

        # Forged webhook signature -> 403 Forbidden
        forged = client.post(
            f"/api/v1/telephony/twilio/answer?escalation_id={escalation_id}",
            data={"CallSid": "CA999888777"},
            headers={"X-Twilio-Signature": "invalid-signature"},
        )
        assert forged.status_code == 403

        # Ringing callback keeps status Calling
        status_url = f"{settings.resolved_public_webhook_base_url}/api/v1/telephony/twilio/status?escalation_id={escalation_id}"
        ring_params = {"CallSid": "CA999888777", "CallStatus": "ringing"}
        ring_sig = telephony_service.compute_twilio_signature(
            settings.twilio_auth_token, status_url, ring_params
        )
        ring_resp = client.post(
            f"/api/v1/telephony/twilio/status?escalation_id={escalation_id}",
            data=ring_params,
            headers={"X-Twilio-Signature": ring_sig},
        )
        assert ring_resp.status_code == 200
        assert ring_resp.json()["status"] == "Calling"

        # Manager answers -> /answer returns Your Ai Assistant's exact intro + Gather
        answer_url = f"{settings.resolved_public_webhook_base_url}/api/v1/telephony/twilio/answer?escalation_id={escalation_id}"
        answer_params = {"CallSid": "CA999888777", "CallStatus": "in-progress"}
        answer_sig = telephony_service.compute_twilio_signature(
            settings.twilio_auth_token, answer_url, answer_params
        )
        ans_resp = client.post(
            f"/api/v1/telephony/twilio/answer?escalation_id={escalation_id}",
            data=answer_params,
            headers={"X-Twilio-Signature": answer_sig},
        )
        assert ans_resp.status_code == 200
        assert "Hello, this is Aura Skincare&#x27;s AI assistant Your Ai Assistant." in ans_resp.text
        assert "ORD-103" in ans_resp.text
        assert "<Gather" in ans_resp.text

        # Manager accepts (Digits=1) -> Connected + Stream bridge TwiML
        accept_url = f"{settings.resolved_public_webhook_base_url}/api/v1/telephony/twilio/accept?escalation_id={escalation_id}"
        accept_params = {"CallSid": "CA999888777", "Digits": "1"}
        accept_sig = telephony_service.compute_twilio_signature(
            settings.twilio_auth_token, accept_url, accept_params
        )
        acc_resp = client.post(
            f"/api/v1/telephony/twilio/accept?escalation_id={escalation_id}",
            data=accept_params,
            headers={"X-Twilio-Signature": accept_sig},
        )
        assert acc_resp.status_code == 200
        assert "<Stream" in acc_resp.text
        assert f"/api/v1/telephony/twilio/media/{escalation_id}" in acc_resp.text
        assert fake_sb.store["manager_escalations"][0]["status"] == "Connected"

        # Twilio Media Stream WebSocket bridge -> attaches & forwards audio cleanly
        with client.websocket_connect(f"/api/v1/telephony/twilio/media/{escalation_id}") as tw_ws:
            tw_ws.send_json({"event": "start", "start": {"streamSid": "MZ12345"}})
            mulaw_sample = telephony_service.pcm16_16k_to_mulaw_8k(b"\x10\x20" * 320)
            tw_ws.send_json(
                {
                    "event": "media",
                    "media": {"payload": base64.b64encode(mulaw_sample).decode("ascii")},
                }
            )
            tw_ws.send_json({"event": "stop"})

        assert bridge._handoff_event.is_set()
        assert any(m.get("type") == "handoff_connected" for m in dummy_customer_ws.sent_json)
        assert len(dummy_customer_ws.sent_bytes) > 0
        assert fake_sb.store["manager_escalations"][0]["status"] == "Resolved"

        # No-answer + webhook retry idempotency
        with SessionLocal() as db:
            call2 = Call(language="en", status="active")
            db.add(call2)
            db.commit()
            db.refresh(call2)
            dummy2 = _DummyWebSocket()
            bridge2 = LiveCallBridge(websocket=dummy2, call_id=call2.id)
            session_registry.register(call2.id, bridge2)
            esc2 = escalation_service.create_escalation(
                db,
                customer_name="Priya",
                customer_phone="9820014321",
                order_number="ORD-101",
                issue_summary="Delivery urgency",
                escalation_reason="Needs callback",
                customer_consent=True,
                manager_phone="9892409460",
                call_session_id=call2.id,
                status="Calling",
            )

        status_url2 = f"{settings.resolved_public_webhook_base_url}/api/v1/telephony/twilio/status?escalation_id={esc2.id}"
        noans_params = {"CallSid": "CA_NOANS", "CallStatus": "no-answer"}
        noans_sig = telephony_service.compute_twilio_signature(
            settings.twilio_auth_token, status_url2, noans_params
        )
        s1 = client.post(
            f"/api/v1/telephony/twilio/status?escalation_id={esc2.id}",
            data=noans_params,
            headers={"X-Twilio-Signature": noans_sig},
        )
        s2 = client.post(
            f"/api/v1/telephony/twilio/status?escalation_id={esc2.id}",
            data=noans_params,
            headers={"X-Twilio-Signature": noans_sig},
        )
        assert s1.status_code == 200 and s2.status_code == 200
        assert any(m.get("type") == "handoff_failed" for m in dummy2.sent_json)
        assert any(
            row["id"] == esc2.id and row["status"] == "Failed" and row["call_outcome"] == "no-answer"
            for row in fake_sb.store["manager_escalations"]
        )
    finally:
        telephony_service.set_httpx_client_factory(None)
        for cid in list(session_registry.active_call_ids()):
            session_registry.unregister(cid)
        settings.twilio_account_sid = prev_sid
        settings.twilio_auth_token = prev_tok
        settings.twilio_from_number = prev_from
        settings.public_webhook_base_url = prev_base
        supabase_service.set_client_override(None)
