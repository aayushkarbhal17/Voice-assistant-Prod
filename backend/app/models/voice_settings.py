from datetime import datetime, timezone
from sqlalchemy import Boolean, DateTime, Float, Integer, JSON, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


class VoiceSettings(Base):
    """Central manager-controlled configuration for Your Ai Assistant's voice and behaviour."""

    __tablename__ = "voice_settings"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, default=1)
    agent_name: Mapped[str] = mapped_column(String(64), nullable=False, default="Your Ai Assistant")
    brand_name: Mapped[str] = mapped_column(String(120), nullable=False, default="Aura Skincare")
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    default_language: Mapped[str] = mapped_column(String(24), nullable=False, default="auto")
    language_mode: Mapped[str] = mapped_column(String(24), nullable=False, default="auto")
    supported_languages: Mapped[list[str]] = mapped_column(
        JSON, nullable=False, default=lambda: ["auto", "en", "hi", "hinglish"]
    )
    voice_name: Mapped[str] = mapped_column(String(64), nullable=False, default="Aoede")
    speaking_rate: Mapped[float] = mapped_column(Float, nullable=False, default=1.0)
    tone: Mapped[str] = mapped_column(String(48), nullable=False, default="friendly")
    reply_length: Mapped[str] = mapped_column(String(24), nullable=False, default="short")
    greeting_message: Mapped[str] = mapped_column(
        Text,
        nullable=False,
        default="Hi, I'm Your Ai Assistant from Aura Skincare. How can I help you today?",
    )
    custom_instructions: Mapped[str] = mapped_column(Text, nullable=False, default="")
    handoff_enabled: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    manager_phone: Mapped[str] = mapped_column(String(32), nullable=False, default="9892409460")
    max_call_duration_seconds: Mapped[int] = mapped_column(Integer, nullable=False, default=600)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utc_now, onupdate=utc_now
    )
