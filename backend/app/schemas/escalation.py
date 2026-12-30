from datetime import datetime
from typing import Literal
from pydantic import BaseModel, ConfigDict, Field

EscalationStatusLiteral = Literal["Pending", "Calling", "Connected", "Failed", "Resolved"]


class ManagerEscalationOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    customer_name: str | None = None
    customer_phone: str | None = None
    order_number: str | None = None
    issue_summary: str
    escalation_reason: str
    customer_consent: bool
    status: str
    manager_phone: str
    call_session_id: str
    telephony_call_sid: str | None = None
    call_outcome: str | None = None
    resolution_notes: str | None = None
    connected_at: datetime | None = None
    ended_at: datetime | None = None
    created_at: datetime
    updated_at: datetime


class EscalationResolveRequest(BaseModel):
    resolution_notes: str | None = Field(default=None, max_length=500)
