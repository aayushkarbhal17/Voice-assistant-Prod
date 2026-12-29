from datetime import datetime, timezone
import uuid
from sqlalchemy import Boolean, DateTime, Float, ForeignKey, Integer, JSON, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


def generate_call_id() -> str:
    return f"CALL-{uuid.uuid4().hex[:8].upper()}"


class Call(Base):
    """Voice support session metadata, conversation telemetry, and outcome tracking."""

    __tablename__ = "calls"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=generate_call_id)
    customer_name: Mapped[str | None] = mapped_column(String(120), nullable=True)
    language: Mapped[str] = mapped_column(String(24), nullable=False, default="auto")
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="initiated", index=True)
    outcome: Mapped[str | None] = mapped_column(String(40), nullable=True)
    handoff_reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    order_id: Mapped[str | None] = mapped_column(
        String(32), ForeignKey("orders.order_id", ondelete="SET NULL"), nullable=True, index=True
    )
    provider_name: Mapped[str] = mapped_column(String(64), nullable=False, default="gemini_live")
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)
    ended_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    duration_seconds: Mapped[int | None] = mapped_column(Integer, nullable=True)
    summary: Mapped[str | None] = mapped_column(Text, nullable=True)

    # Phase 2 Conversation Management & Telemetry
    customer_intent: Mapped[str | None] = mapped_column(String(64), nullable=True)
    verification_status: Mapped[str] = mapped_column(String(24), nullable=False, default="unverified")
    resolution_status: Mapped[str] = mapped_column(String(32), nullable=False, default="pending")
    tools_used: Mapped[list[str]] = mapped_column(JSON, nullable=False, default=list)
    human_handoff: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    handoff_details: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    customer_sentiment: Mapped[str] = mapped_column(String(24), nullable=False, default="neutral")
    voice_settings_snapshot: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    avg_response_latency_ms: Mapped[float | None] = mapped_column(Float, nullable=True)
    max_response_latency_ms: Mapped[float | None] = mapped_column(Float, nullable=True)
    silence_checkins: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    interruption_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)

    transcripts: Mapped[list["TranscriptEntry"]] = relationship(
        back_populates="call",
        cascade="all, delete-orphan",
        order_by="TranscriptEntry.timestamp.asc()",
    )
    tool_logs: Mapped[list["ToolCallLog"]] = relationship(
        back_populates="call",
        cascade="all, delete-orphan",
        order_by="ToolCallLog.executed_at.asc()",
    )
    quality_review: Mapped["CallQualityReview | None"] = relationship(
        back_populates="call",
        cascade="all, delete-orphan",
        uselist=False,
    )


class TranscriptEntry(Base):
    """Individual utterance or system event within a call."""

    __tablename__ = "transcript_entries"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    call_id: Mapped[str] = mapped_column(
        String(32), ForeignKey("calls.id", ondelete="CASCADE"), nullable=False, index=True
    )
    speaker: Mapped[str] = mapped_column(String(24), nullable=False)  # customer | aria | system
    text: Mapped[str] = mapped_column(Text, nullable=False)
    language: Mapped[str | None] = mapped_column(String(24), nullable=True)
    latency_ms: Mapped[float | None] = mapped_column(Float, nullable=True)
    interrupted: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    timestamp: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)

    call: Mapped[Call] = relationship(back_populates="transcripts")


class ToolCallLog(Base):
    """Server-side audit log of backend tool calls executed during a call."""

    __tablename__ = "tool_call_logs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    call_id: Mapped[str] = mapped_column(
        String(32), ForeignKey("calls.id", ondelete="CASCADE"), nullable=False, index=True
    )
    tool_call_id: Mapped[str] = mapped_column(String(120), nullable=False, index=True)
    tool_name: Mapped[str] = mapped_column(String(64), nullable=False)
    arguments: Mapped[dict] = mapped_column(JSON, nullable=False, default=dict)
    result: Mapped[dict] = mapped_column(JSON, nullable=False, default=dict)
    success: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    cancelled: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    executed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)

    call: Mapped[Call] = relationship(back_populates="tool_logs")


class CallQualityReview(Base):
    """Evidence-backed Call Quality Score evaluation (Option C)."""

    __tablename__ = "call_quality_reviews"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    call_id: Mapped[str] = mapped_column(
        String(32), ForeignKey("calls.id", ondelete="CASCADE"), nullable=False, unique=True, index=True
    )
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="scored")
    overall_score: Mapped[float | None] = mapped_column(Float, nullable=True)
    factual_accuracy_score: Mapped[float | None] = mapped_column(Float, nullable=True)
    policy_compliance_score: Mapped[float | None] = mapped_column(Float, nullable=True)
    verification_compliance_score: Mapped[float | None] = mapped_column(Float, nullable=True)
    tool_execution_score: Mapped[float | None] = mapped_column(Float, nullable=True)
    communication_score: Mapped[float | None] = mapped_column(Float, nullable=True)
    deductions: Mapped[list[dict]] = mapped_column(JSON, nullable=False, default=list)
    evaluated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)

    call: Mapped[Call] = relationship(back_populates="quality_review")
