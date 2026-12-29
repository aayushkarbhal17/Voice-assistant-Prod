from datetime import datetime
from typing import Literal
from pydantic import BaseModel, ConfigDict, Field


class VoiceSettingsOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    agent_name: str
    brand_name: str
    is_active: bool
    default_language: str
    supported_languages: list[str]
    voice_name: str
    speaking_rate: float
    tone: str
    greeting_message: str
    custom_instructions: str
    handoff_enabled: bool
    max_call_duration_seconds: int
    updated_at: datetime


class VoiceSettingsUpdate(BaseModel):
    agent_name: str | None = Field(default=None, min_length=1, max_length=64)
    is_active: bool | None = None
    default_language: str | None = Field(default=None, min_length=2, max_length=24)
    supported_languages: list[str] | None = Field(default=None, min_length=1)
    voice_name: str | None = Field(default=None, min_length=1, max_length=64)
    speaking_rate: float | None = Field(default=None, ge=0.7, le=1.4)
    tone: Literal["warm_professional", "concise_efficient", "empathetic_support"] | None = None
    greeting_message: str | None = Field(default=None, min_length=5, max_length=500)
    custom_instructions: str | None = Field(default=None, max_length=4000)
    handoff_enabled: bool | None = None
    max_call_duration_seconds: int | None = Field(default=None, ge=60, le=3600)
