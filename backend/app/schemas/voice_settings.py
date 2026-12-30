from datetime import datetime
from typing import Literal
from pydantic import BaseModel, ConfigDict, Field


VoiceOption = Literal["Aoede", "Kore", "Puck", "Charon"]
ToneOption = Literal["friendly", "formal", "empathetic"]
LanguageModeOption = Literal["auto", "en", "hi", "hinglish"]
ReplyLengthOption = Literal["short", "detailed"]


class VoiceSettingsOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    agent_name: str
    brand_name: str
    is_active: bool
    default_language: str
    language_mode: str
    supported_languages: list[str]
    voice_name: str
    speaking_rate: float
    tone: str
    reply_length: str
    greeting_message: str
    custom_instructions: str
    handoff_enabled: bool
    max_call_duration_seconds: int
    updated_at: datetime


class VoiceSettingsUpdate(BaseModel):
    agent_name: str | None = Field(default=None, min_length=1, max_length=64)
    is_active: bool | None = None
    default_language: str | None = Field(default=None, min_length=2, max_length=24)
    language_mode: LanguageModeOption | None = None
    supported_languages: list[str] | None = Field(default=None, min_length=1)
    voice_name: VoiceOption | None = None
    speaking_rate: float | None = Field(default=None, ge=0.7, le=1.3)
    tone: ToneOption | None = None
    reply_length: ReplyLengthOption | None = None
    greeting_message: str | None = Field(default=None, min_length=5, max_length=500)
    custom_instructions: str | None = Field(default=None, max_length=4000)
    handoff_enabled: bool | None = None
    max_call_duration_seconds: int | None = Field(default=None, ge=60, le=3600)


class VoicePreviewRequest(BaseModel):
    voice_name: VoiceOption = "Aoede"
    speaking_rate: float = Field(default=1.0, ge=0.7, le=1.3)
    tone: ToneOption = "friendly"
    language_mode: LanguageModeOption = "en"


class ManagerPhoneUpdate(BaseModel):
    manager_phone: str = Field(min_length=10, max_length=24)


class VoiceCatalogItem(BaseModel):
    id: VoiceOption
    label: str
    description: str
    applies: Literal["next_call"] = "next_call"
