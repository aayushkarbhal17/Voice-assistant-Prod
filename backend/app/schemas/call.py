from datetime import datetime
from typing import Literal
from pydantic import BaseModel, ConfigDict, Field


class TranscriptEntryOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    call_id: str
    speaker: str
    text: str
    language: str | None = None
    timestamp: datetime


class CallCreateRequest(BaseModel):
    customer_name: str | None = Field(default=None, max_length=120)
    language: str = Field(default="en-IN", min_length=2, max_length=24)
    order_id: str | None = Field(default=None, max_length=32)


class CallEndRequest(BaseModel):
    outcome: Literal["resolved", "handoff_required", "disconnected", "unconfigured"] = "disconnected"
    handoff_reason: str | None = Field(default=None, max_length=500)
    summary: str | None = Field(default=None, max_length=1000)


class CallOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    customer_name: str | None = None
    language: str
    status: str
    outcome: str | None = None
    handoff_reason: str | None = None
    order_id: str | None = None
    provider_name: str
    started_at: datetime
    ended_at: datetime | None = None
    duration_seconds: int | None = None
    summary: str | None = None


class CallDetailOut(CallOut):
    transcripts: list[TranscriptEntryOut] = Field(default_factory=list)


class DashboardMetricsOut(BaseModel):
    total_calls: int
    active_calls: int
    resolved_calls: int
    pending_handoffs: int
    has_real_calls: bool
    voice_provider_name: str
    voice_provider_configured: bool
    agent_active: bool
    recent_calls: list[CallOut] = Field(default_factory=list)
