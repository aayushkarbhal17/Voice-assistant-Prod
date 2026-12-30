from datetime import datetime, timezone
import uuid
from sqlalchemy import Boolean, DateTime, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


def generate_uuid_str() -> str:
    return str(uuid.uuid4())


class ManagerEscalation(Base):
    """Escalation & live telephony handoff log (SQLite mirror/fallback aligned with Supabase manager_escalations)."""

    __tablename__ = "manager_escalations"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=generate_uuid_str)
    customer_name: Mapped[str | None] = mapped_column(String(120), nullable=True)
    customer_phone: Mapped[str | None] = mapped_column(String(32), nullable=True)
    order_number: Mapped[str | None] = mapped_column(String(32), nullable=True, index=True)
    issue_summary: Mapped[str] = mapped_column(Text, nullable=False)
    escalation_reason: Mapped[str] = mapped_column(Text, nullable=False)
    customer_consent: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    status: Mapped[str] = mapped_column(String(24), nullable=False, default="Pending", index=True)
    manager_phone: Mapped[str] = mapped_column(String(32), nullable=False)
    call_session_id: Mapped[str] = mapped_column(String(32), nullable=False, index=True)
    telephony_call_sid: Mapped[str | None] = mapped_column(String(64), nullable=True)
    call_outcome: Mapped[str | None] = mapped_column(Text, nullable=True)
    resolution_notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    connected_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    ended_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utc_now, onupdate=utc_now
    )
