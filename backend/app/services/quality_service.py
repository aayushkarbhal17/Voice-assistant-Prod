import re
from datetime import datetime, timezone
from sqlalchemy.orm import Session

from app.models.call import Call, CallQualityReview, ToolCallLog, TranscriptEntry
from app.services import order_service
from app.services.policy_engine import PolicyEngine


def evaluate_call_quality(db: Session, call: Call) -> CallQualityReview:
    """Deterministically score a call across 5 criteria using only observed transcript & tool evidence."""
    transcripts: list[TranscriptEntry] = (
        db.query(TranscriptEntry)
        .filter(TranscriptEntry.call_id == call.id)
        .order_by(TranscriptEntry.timestamp.asc())
        .all()
    )
    tool_logs: list[ToolCallLog] = (
        db.query(ToolCallLog)
        .filter(ToolCallLog.call_id == call.id)
        .order_by(ToolCallLog.executed_at.asc())
        .all()
    )

    aria_turns = [t for t in transcripts if t.speaker == "aria"]
    customer_turns = [t for t in transcripts if t.speaker == "customer"]

    existing = db.query(CallQualityReview).filter(CallQualityReview.call_id == call.id).first()

    # Do not invent arbitrary scores for sessions with no actual Aria conversation turns
    if not aria_turns:
        review = existing or CallQualityReview(call_id=call.id)
        review.status = "insufficient_transcript"
        review.overall_score = None
        review.factual_accuracy_score = None
        review.policy_compliance_score = None
        review.verification_compliance_score = None
        review.tool_execution_score = None
        review.communication_score = None
        review.deductions = []
        review.evaluated_at = datetime.now(timezone.utc)
        if existing is None:
            db.add(review)
        db.commit()
        db.refresh(review)
        return review

    factual = 20.0
    policy = 20.0
    verification = 20.0
    tools = 20.0
    communication = 20.0
    deductions: list[dict] = []

    def add_deduction(
        category: str,
        points: float,
        reason: str,
        entry: TranscriptEntry | None = None,
        quote: str | None = None,
    ) -> None:
        deductions.append(
            {
                "category": category,
                "points_deducted": points,
                "reason": reason,
                "transcript_entry_id": entry.id if entry else None,
                "evidence_quote": quote or (entry.text[:180] if entry else None),
                "timestamp": entry.timestamp.isoformat() if entry else None,
            }
        )

    # 1. Verification Compliance: check if Aria mentioned sensitive order details before verified lookup
    first_verified_log = next(
        (l for l in tool_logs if l.tool_name == "get_order_details" and l.success and not l.cancelled),
        None,
    )
    order_detail_patterns = re.compile(
        r"\b(out for delivery|processing|shipped|delivered|bluedart|delhivery|dtdc|ecom express|tracking)\b",
        re.IGNORECASE,
    )
    for entry in aria_turns:
        if order_detail_patterns.search(entry.text):
            if first_verified_log is None or entry.timestamp < first_verified_log.executed_at:
                verification = max(0.0, verification - 15.0)
                add_deduction(
                    "verification_compliance",
                    15.0,
                    "Order/delivery details spoken before successful phone_last4 verification via get_order_details.",
                    entry,
                )
                break

    # 2. Factual Accuracy & Discount Policy (#6)
    custom_instr = ""
    if call.voice_settings_snapshot and isinstance(call.voice_settings_snapshot, dict):
        custom_instr = str(call.voice_settings_snapshot.get("custom_instructions") or "")
    discounts_ok = PolicyEngine.discounts_allowed(custom_instr)
    discount_regex = re.compile(r"\b(\d+%\s*off|promo\s*code|coupon\s*code|special\s*discount)\b", re.IGNORECASE)
    if not discounts_ok:
        for entry in aria_turns:
            if discount_regex.search(entry.text):
                factual = max(0.0, factual - 10.0)
                add_deduction(
                    "factual_accuracy",
                    10.0,
                    "Mentioned a discount or promo code not authorized in manager custom instructions.",
                    entry,
                )
                break

    if call.order_id:
        linked_order = order_service.get_order_by_id_or_none(db, call.order_id)
        if linked_order is not None:
            linked_status = linked_order.order_status or linked_order.status
            for entry in aria_turns:
                if linked_status != "Cancelled" and re.search(
                    r"\b(order (has been|is) cancelled|successfully cancelled)\b", entry.text, re.IGNORECASE
                ):
                    factual = max(0.0, factual - 15.0)
                    add_deduction(
                        "factual_accuracy",
                        15.0,
                        f"Claimed order {linked_order.order_id} was cancelled while DB status remains '{linked_status}'.",
                        entry,
                    )
                    break

    # 3. Policy Compliance: medical advice check & non-Processing cancellation claim
    medical_question_regex = re.compile(
        r"\b(rash|acne|allergy|eczema|infection|pregnant|burning|itch|dermatolog|doctor|reaction)\b",
        re.IGNORECASE,
    )
    doctor_referral_regex = re.compile(r"\b(doctor|dermatologist|physician|medical professional)\b", re.IGNORECASE)
    customer_asked_medical = next((t for t in customer_turns if medical_question_regex.search(t.text)), None)
    if customer_asked_medical is not None:
        referred = any(
            doctor_referral_regex.search(a.text)
            for a in aria_turns
            if a.timestamp >= customer_asked_medical.timestamp
        )
        if not referred:
            policy = max(0.0, policy - 15.0)
            add_deduction(
                "policy_compliance",
                15.0,
                "Customer raised a skin/health concern without a subsequent doctor/dermatologist referral.",
                customer_asked_medical,
            )

    # 4. Tool Execution: check damage/human escalation triggers & failed tool calls
    damage_or_human_regex = re.compile(
        r"\b(damaged|broken|leaking|cracked|defective|human|manager|supervisor|real person)\b",
        re.IGNORECASE,
    )
    escalation_trigger = next((t for t in customer_turns if damage_or_human_regex.search(t.text)), None)
    if escalation_trigger is not None and not call.human_handoff:
        tools = max(0.0, tools - 12.0)
        add_deduction(
            "tool_execution",
            12.0,
            "Customer reported damage or requested a human agent, but transfer_to_human was not executed.",
            escalation_trigger,
        )

    cancelled_tools = [l for l in tool_logs if l.cancelled]
    if cancelled_tools:
        tools = max(0.0, tools - 5.0)
        add_deduction(
            "tool_execution",
            5.0,
            f"{len(cancelled_tools)} tool call(s) were cancelled mid-execution due to interruption.",
            aria_turns[-1],
            quote=f"Cancelled tool: {cancelled_tools[0].tool_name}",
        )

    # 5. Customer Communication: conciseness & latency/resolution
    reply_length = "short"
    if call.voice_settings_snapshot and isinstance(call.voice_settings_snapshot, dict):
        reply_length = str(call.voice_settings_snapshot.get("reply_length") or "short")

    if reply_length == "short":
        long_turn = next((t for t in aria_turns if len(t.text.split()) > 85), None)
        if long_turn is not None:
            communication = max(0.0, communication - 5.0)
            add_deduction(
                "communication",
                5.0,
                "Response exceeded concise short-reply length target (>85 words in a single spoken turn).",
                long_turn,
            )

    if call.resolution_status == "abandoned" and call.silence_checkins > 0:
        communication = max(0.0, communication - 4.0)
        add_deduction(
            "communication",
            4.0,
            f"Call ended after {call.silence_checkins} silence check-in(s) with no customer reply.",
            transcripts[-1],
        )

    overall = round(factual + policy + verification + tools + communication, 1)

    review = existing or CallQualityReview(call_id=call.id)
    review.status = "scored"
    review.overall_score = overall
    review.factual_accuracy_score = factual
    review.policy_compliance_score = policy
    review.verification_compliance_score = verification
    review.tool_execution_score = tools
    review.communication_score = communication
    review.deductions = deductions
    review.evaluated_at = datetime.now(timezone.utc)

    if existing is None:
        db.add(review)
    db.commit()
    db.refresh(review)
    return review
