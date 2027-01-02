from collections import Counter
from datetime import datetime, timezone
import re
from sqlalchemy.orm import Session, joinedload

from app.models.call import Call, TranscriptEntry
from app.schemas.call import (
    CallCreateRequest,
    CallEndRequest,
    DashboardMetricsOut,
    IntentCountOut,
)
from app.services import order_service, quality_service, settings_service
from app.services.voice_provider import get_voice_provider


class CallNotFoundError(Exception):
    """Raised when a call ID does not exist."""


def derive_intent_and_sentiment(call: Call, transcripts: list[TranscriptEntry]) -> tuple[str, str]:
    customer_text = " ".join(t.text for t in transcripts if t.speaker == "customer").lower()

    intent = call.customer_intent
    if not intent:
        if "cancel_order" in (call.tools_used or []) or "cancel" in customer_text:
            intent = "cancellation"
        elif any(w in customer_text for w in ("damaged", "broken", "leaking", "cracked", "defective")):
            intent = "damaged_product"
        elif any(w in customer_text for w in ("return", "refund", "exchange")):
            intent = "return_refund"
        elif any(w in customer_text for w in ("rash", "acne", "allergy", "skin", "doctor", "safe")):
            intent = "medical_referral"
        elif any(w in customer_text for w in ("cod", "cash on delivery", "shipping", "delivery fee")):
            intent = "shipping_cod"
        elif "human" in customer_text or call.human_handoff:
            intent = "human_handoff"
        elif "get_order_details" in (call.tools_used or []) or any(
            w in customer_text for w in ("order", "track", "status", "ord-")
        ):
            intent = "order_status"
        else:
            intent = "general_inquiry"

    sentiment = call.customer_sentiment or "neutral"
    if any(
        w in customer_text
        for w in ("angry", "frustrated", "terrible", "worst", "broken", "damaged", "unacceptable", "annoyed")
    ):
        sentiment = "frustrated"
    elif any(w in customer_text for w in ("thank", "thanks", "great", "helpful", "awesome", "dhanyawad", "shukriya")):
        sentiment = "positive"

    return intent, sentiment


def create_call(db: Session, payload: CallCreateRequest) -> Call:
    if payload.order_id:
        order_service.get_order_by_id(db, payload.order_id)

    voice_settings = settings_service.get_voice_settings(db)
    provider = get_voice_provider()
    provider_status = provider.get_status()

    if not voice_settings.is_active:
        initial_status = "rejected"
        initial_outcome = "agent_paused"
        resolution_status = "abandoned"
    elif provider_status.is_configured:
        initial_status = "active"
        initial_outcome = None
        resolution_status = "pending"
    else:
        initial_status = "awaiting_provider"
        initial_outcome = "unconfigured"
        resolution_status = "pending"

    snapshot = {
        "voice_name": voice_settings.voice_name,
        "speaking_rate": voice_settings.speaking_rate,
        "tone": voice_settings.tone,
        "language_mode": voice_settings.language_mode,
        "reply_length": voice_settings.reply_length,
        "custom_instructions": voice_settings.custom_instructions,
    }

    call = Call(
        customer_name=payload.customer_name.strip() if payload.customer_name else None,
        language=payload.language.strip(),
        status=initial_status,
        outcome=initial_outcome,
        resolution_status=resolution_status,
        order_id=order_service.normalize_order_id(payload.order_id) if payload.order_id else None,
        provider_name=provider_status.provider_name,
        voice_settings_snapshot=snapshot,
    )
    db.add(call)
    db.flush()

    system_note = (
        f"Call session initialized ({provider_status.model})."
        if voice_settings.is_active and provider_status.is_configured
        else (
            f"Call session initialized. {provider_status.detail}"
            if voice_settings.is_active
            else "Your Ai Assistant is currently paused by the support manager."
        )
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
    call = (
        db.query(Call)
        .options(joinedload(Call.transcripts))
        .filter(Call.id == call_id)
        .first()
    )
    if call is None:
        raise CallNotFoundError(f"Call '{call_id}' was not found.")

    if call.ended_at is None:
        now = datetime.now(timezone.utc)
        started_at = call.started_at
        if started_at.tzinfo is None:
            started_at = started_at.replace(tzinfo=timezone.utc)
        call.ended_at = now
        call.duration_seconds = max(0, int((now - started_at).total_seconds()))

    if payload.outcome == "resolved" and not call.human_handoff:
        call.status = "resolved"
        call.resolution_status = "resolved"
    elif payload.outcome == "handoff_required" or call.human_handoff:
        call.status = "pending_handoff"
        call.resolution_status = "escalated"
        call.human_handoff = True
    else:
        call.status = "ended"
        if call.resolution_status == "pending":
            call.resolution_status = "abandoned" if payload.outcome == "unconfigured" else "resolved"

    call.outcome = payload.outcome
    if payload.handoff_reason is not None:
        call.handoff_reason = payload.handoff_reason.strip() or call.handoff_reason
    if payload.summary is not None and payload.summary.strip():
        call.summary = payload.summary.strip()

    latencies = [t.latency_ms for t in call.transcripts if t.latency_ms is not None]
    if latencies:
        call.avg_response_latency_ms = round(sum(latencies) / len(latencies), 1)
        call.max_response_latency_ms = round(max(latencies), 1)

    intent, sentiment = derive_intent_and_sentiment(call, call.transcripts)
    call.customer_intent = intent
    call.customer_sentiment = sentiment

    if not call.summary:
        aria_turns = [t for t in call.transcripts if t.speaker == "aria"]
        if aria_turns:
            call.summary = f"Intent: {intent.replace('_', ' ')}. {len(aria_turns)} Your Ai Assistant turn(s) recorded."
        else:
            call.summary = f"Session closed ({payload.outcome})."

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
    quality_service.evaluate_call_quality(db, call)
    return get_call_detail(db, call_id)


def list_calls(db: Session, limit: int = 50) -> list[Call]:
    return db.query(Call).order_by(Call.started_at.desc()).limit(limit).all()


def list_active_calls(db: Session) -> list[Call]:
    return (
        db.query(Call)
        .filter(Call.ended_at.is_(None), Call.status.in_(["active", "awaiting_provider"]))
        .order_by(Call.started_at.desc())
        .all()
    )


def get_call_detail(db: Session, call_id: str) -> Call:
    call = (
        db.query(Call)
        .options(
            joinedload(Call.transcripts),
            joinedload(Call.tool_logs),
            joinedload(Call.quality_review),
        )
        .filter(Call.id == call_id)
        .first()
    )
    if call is None:
        raise CallNotFoundError(f"Call '{call_id}' was not found.")
    return call


def get_dashboard_metrics(db: Session) -> DashboardMetricsOut:
    all_calls = db.query(Call).order_by(Call.started_at.desc()).all()
    total_calls = len(all_calls)
    active_calls = sum(1 for c in all_calls if c.status in ("active", "awaiting_provider") and c.ended_at is None)
    resolved_calls = sum(1 for c in all_calls if c.status == "resolved")
    pending_handoffs = sum(1 for c in all_calls if c.status == "pending_handoff" or c.human_handoff)

    latencies = [c.avg_response_latency_ms for c in all_calls if c.avg_response_latency_ms is not None]
    avg_latency = round(sum(latencies) / len(latencies), 1) if latencies else None

    intent_counts = Counter(c.customer_intent for c in all_calls if c.customer_intent)
    common_intents = [
        IntentCountOut(intent=intent, count=count)
        for intent, count in intent_counts.most_common(5)
    ]

    followup_calls = [
        c for c in all_calls if c.human_handoff or c.status == "pending_handoff"
    ][:5]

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
        voice_model=provider_status.model,
        agent_active=voice_settings.is_active,
        avg_response_latency_ms=avg_latency,
        common_intents=common_intents,
        followup_calls=followup_calls,
        recent_calls=all_calls[:5],
    )
