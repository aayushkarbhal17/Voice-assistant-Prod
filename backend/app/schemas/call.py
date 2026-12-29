from datetime import datetime
from typing import Any, Literal
from pydantic import BaseModel, ConfigDict, Field


class TranscriptEntryOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    call_id: str
    speaker: str
    text: str
    language: str | None = None
    latency_ms: float | None = None
    interrupted: bool = False
    timestamp: datetime


class ToolCallLogOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    call_id: str
    tool_call_id: str
    tool_name: str
    arguments: dict[str, Any]
    result: dict[str, Any]
    success: bool
    cancelled: bool
    executed_at: datetime


class QualityDeductionOut(BaseModel):
    category: str
    points_deducted: float
    reason: str
    transcript_entry_id: int | None = None
    evidence_quote: str | None = None
    timestamp: str | None = None


class CallQualityReviewOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    call_id: str
    status: str
    overall_score: float | None = None
    factual_accuracy_score: float | None = None
    policy_compliance_score: float | None = None
    verification_compliance_score: float | None = None
    tool_execution_score: float | None = None
    communication_score: float | None = None
    deductions: list[QualityDeductionOut] = Field(default_factory=list)
    evaluated_at: datetime


class CallCreateRequest(BaseModel):
    customer_name: str | None = Field(default=None, max_length=120)
    language: str = Field(default="auto", min_length=2, max_length=24)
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

    customer_intent: str | None = None
    verification_status: str = "unverified"
    resolution_status: str = "pending"
    tools_used: list[str] = Field(default_factory=list)
    human_handoff: bool = False
    handoff_details: dict[str, Any] | None = None
    customer_sentiment: str = "neutral"
    voice_settings_snapshot: dict[str, Any] | None = None
    avg_response_latency_ms: float | None = None
    max_response_latency_ms: float | None = None
    silence_checkins: int = 0
    interruption_count: int = 0


class CallDetailOut(CallOut):
    transcripts: list[TranscriptEntryOut] = Field(default_factory=list)
    tool_logs: list[ToolCallLogOut] = Field(default_factory=list)
    quality_review: CallQualityReviewOut | None = None


class IntentCountOut(BaseModel):
    intent: str
    count: int


class DashboardMetricsOut(BaseModel):
    total_calls: int
    active_calls: int
    resolved_calls: int
    pending_handoffs: int
    has_real_calls: bool
    voice_provider_name: str
    voice_provider_configured: bool
    voice_model: str
    agent_active: bool
    avg_response_latency_ms: float | None = None
    common_intents: list[IntentCountOut] = Field(default_factory=list)
    followup_calls: list[CallOut] = Field(default_factory=list)
    recent_calls: list[CallOut] = Field(default_factory=list)
