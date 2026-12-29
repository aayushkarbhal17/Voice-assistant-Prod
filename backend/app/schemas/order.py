from datetime import datetime
from pydantic import BaseModel, ConfigDict, Field


class OrderOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    order_id: str
    customer_name: str
    phone_last4: str
    product_name: str
    amount_inr: int
    shipping_fee_inr: int
    payment_method: str
    status: str
    courier_name: str | None = None
    tracking_number: str | None = None
    delivery_notes: str | None = None
    ordered_at: datetime
    delivered_at: datetime | None = None
    updated_at: datetime


class OrderPolicyEvaluation(BaseModel):
    order_id: str
    free_shipping_eligible: bool
    shipping_fee_inr: int
    cod_eligible: bool
    cancellation_allowed: bool
    return_eligible: bool
    damage_claim_eligible: bool
    notes: list[str] = Field(default_factory=list)


class OrderDetailResponse(BaseModel):
    order: OrderOut
    policy_summary: OrderPolicyEvaluation


class ResetDemoResponse(BaseModel):
    status: str
    orders_seeded: int
    calls_cleared: int
    voice_settings_reset: bool
