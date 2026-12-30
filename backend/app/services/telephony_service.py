from __future__ import annotations

from array import array
import base64
from dataclasses import dataclass
from html import escape
import hashlib
import hmac
import logging
from typing import Mapping
import httpx

from app.core.config import settings
from app.services import settings_service

logger = logging.getLogger("aria.telephony")

# ----------------------------------------------------------------------------
# Pure-Python G.711 mu-law <-> PCM16 Audio Codec (Python 3.14 removed `audioop`)
# ----------------------------------------------------------------------------

_MULAW_DECODE_TABLE: list[int] = []
for _i in range(256):
    _v = ~_i & 0xFF
    _sign = -1 if (_v & 0x80) else 1
    _exp = (_v >> 4) & 0x07
    _mant = _v & 0x0F
    _sample = ((_mant << 3) + 0x84) << _exp
    _sample -= 0x84
    _MULAW_DECODE_TABLE.append(_sign * _sample)


def _linear16_to_mulaw_byte(sample: int) -> int:
    sign = 0
    if sample < 0:
        sign = 0x80
        sample = -sample
    if sample > 32635:
        sample = 32635
    sample += 0x84

    exp = 7
    exp_mask = 0x4000
    while exp > 0 and not (sample & exp_mask):
        exp -= 1
        exp_mask >>= 1

    mant = (sample >> (exp + 3)) & 0x0F
    return (~(sign | (exp << 4) | mant)) & 0xFF


def pcm16_16k_to_mulaw_8k(pcm16_bytes: bytes) -> bytes:
    """Downsample 16 kHz PCM16 mono bytes to 8 kHz G.711 mu-law bytes for Twilio Media Streams."""
    usable = len(pcm16_bytes) - (len(pcm16_bytes) % 2)
    if usable <= 0:
        return b""
    samples = array("h")
    samples.frombytes(pcm16_bytes[:usable])
    out = bytearray()
    for idx in range(0, len(samples), 2):
        s0 = samples[idx]
        s1 = samples[idx + 1] if idx + 1 < len(samples) else s0
        avg = (s0 + s1) // 2
        out.append(_linear16_to_mulaw_byte(avg))
    return bytes(out)


def mulaw_8k_to_pcm16_24k(mulaw_bytes: bytes) -> bytes:
    """Decode 8 kHz G.711 mu-law bytes and upsample 3x to 24 kHz PCM16 for browser playback."""
    if not mulaw_bytes:
        return b""
    out = array("h")
    decoded = [_MULAW_DECODE_TABLE[b] for b in mulaw_bytes]
    n = len(decoded)
    for idx, s0 in enumerate(decoded):
        s1 = decoded[idx + 1] if idx + 1 < n else s0
        out.append(s0)
        out.append((2 * s0 + s1) // 3)
        out.append((s0 + 2 * s1) // 3)
    return out.tobytes()


# ----------------------------------------------------------------------------
# Twilio Security Signature Validation & Outbound Call Initiation
# ----------------------------------------------------------------------------


@dataclass(frozen=True)
class OutboundCallResult:
    initiated: bool
    status: str
    call_sid: str | None = None
    outcome: str = ""
    detail: str = ""


def compute_twilio_signature(auth_token: str, url: str, params: Mapping[str, str]) -> str:
    data = url + "".join(f"{k}{params[k]}" for k in sorted(params.keys()))
    digest = hmac.new(auth_token.encode("utf-8"), data.encode("utf-8"), hashlib.sha1).digest()
    return base64.b64encode(digest).decode("ascii")


def verify_twilio_signature(
    signature_header: str | None,
    request_url: str,
    params: Mapping[str, str],
) -> bool:
    auth_token = settings.twilio_auth_token.strip()
    if not auth_token:
        return False
    if not signature_header:
        return False
    expected = compute_twilio_signature(auth_token, request_url, params)
    return hmac.compare_digest(signature_header.strip(), expected)


def build_manager_intro_text(
    *,
    customer_name: str | None,
    customer_phone: str | None,
    order_number: str | None,
    issue_summary: str,
    escalation_reason: str,
) -> str:
    parts = [
        "Hello, this is Aura Skincare's AI assistant Sam. "
        "I'm connecting you with a customer who needs manual assistance."
    ]
    if customer_name:
        parts.append(f"Customer name: {customer_name}.")
    if customer_phone:
        # Speak masked or full phone safely
        parts.append(f"Customer contact ending in {customer_phone[-4:] if len(customer_phone) >= 4 else customer_phone}.")
    if order_number:
        parts.append(f"Related order number: {order_number}.")
    parts.append(f"Issue summary: {issue_summary}.")
    parts.append(f"Reason for escalation: {escalation_reason}.")
    return " ".join(parts)


def build_twiml_manager_answer(
    *,
    escalation_id: str,
    intro_text: str,
    base_url: str,
) -> str:
    accept_url = escape(f"{base_url}/api/v1/telephony/twilio/accept?escalation_id={escalation_id}")
    safe_intro = escape(intro_text)
    return (
        '<?xml version="1.0" encoding="UTF-8"?>'
        "<Response>"
        f'<Gather numDigits="1" timeout="12" action="{accept_url}" method="POST">'
        f'<Say voice="alice">{safe_intro} Press 1 to accept and connect with the customer, or hang up to decline.</Say>'
        "</Gather>"
        '<Say voice="alice">No confirmation was received. Goodbye.</Say>'
        "<Hangup/>"
        "</Response>"
    )


def build_twiml_bridge_stream(*, stream_ws_url: str) -> str:
    safe_ws = escape(stream_ws_url)
    return (
        '<?xml version="1.0" encoding="UTF-8"?>'
        "<Response>"
        '<Say voice="alice">Connecting you to the customer now.</Say>'
        "<Connect>"
        f'<Stream url="{safe_ws}" />'
        "</Connect>"
        "</Response>"
    )


def build_twiml_hangup(message: str) -> str:
    safe_msg = escape(message)
    return (
        '<?xml version="1.0" encoding="UTF-8"?>'
        "<Response>"
        f'<Say voice="alice">{safe_msg}</Say>'
        "<Hangup/>"
        "</Response>"
    )


def initiate_manager_outbound_call_sync(
    *,
    escalation_id: str,
    manager_phone: str,
) -> OutboundCallResult:
    """Initiate a genuine outbound call via Twilio Programmable Voice REST API."""
    if not settings.twilio_configured:
        return OutboundCallResult(
            initiated=False,
            status="Failed",
            outcome="telephony_not_configured",
            detail=(
                "Live outbound telephony (TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, "
                "TWILIO_FROM_NUMBER, PUBLIC_WEBHOOK_BASE_URL) is not configured."
            ),
        )

    try:
        to_e164 = settings_service.to_e164_phone(manager_phone)
    except ValueError as exc:
        return OutboundCallResult(
            initiated=False,
            status="Failed",
            outcome="invalid_manager_phone",
            detail=str(exc),
        )

    sid = settings.twilio_account_sid.strip()
    token = settings.twilio_auth_token.strip()
    from_num = settings.twilio_from_number.strip()
    base_url = settings.resolved_public_webhook_base_url

    answer_url = f"{base_url}/api/v1/telephony/twilio/answer?escalation_id={escalation_id}"
    status_url = f"{base_url}/api/v1/telephony/twilio/status?escalation_id={escalation_id}"
    api_url = f"https://api.twilio.com/2010-04-01/Accounts/{sid}/Calls.json"

    form_data = [
        ("To", to_e164),
        ("From", from_num),
        ("Url", answer_url),
        ("Method", "POST"),
        ("StatusCallback", status_url),
        ("StatusCallbackMethod", "POST"),
        ("Timeout", str(max(10, settings.manager_call_timeout_seconds))),
        ("StatusCallbackEvent", "initiated"),
        ("StatusCallbackEvent", "ringing"),
        ("StatusCallbackEvent", "answered"),
        ("StatusCallbackEvent", "completed"),
    ]

    try:
        with httpx.Client(timeout=12.0) as client:
            resp = client.post(api_url, data=form_data, auth=(sid, token))
        if resp.status_code not in (200, 201):
            logger.error(
                "Twilio call creation rejected status=%s escalation=%s",
                resp.status_code,
                escalation_id,
            )
            return OutboundCallResult(
                initiated=False,
                status="Failed",
                outcome=f"twilio_http_{resp.status_code}",
                detail=f"Twilio API error {resp.status_code}",
            )
        body = resp.json()
        call_sid = str(body.get("sid") or "")
        logger.info("Twilio outbound manager call initiated sid=%s escalation=%s", call_sid, escalation_id)
        return OutboundCallResult(
            initiated=True,
            status="Calling",
            call_sid=call_sid,
            outcome="ringing_initiated",
            detail="Outbound manager call placed via Twilio Voice.",
        )
    except Exception as exc:
        logger.error("Twilio outbound call request error escalation=%s: %s", escalation_id, exc)
        return OutboundCallResult(
            initiated=False,
            status="Failed",
            outcome="twilio_network_error",
            detail=str(exc),
        )
