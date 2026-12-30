from datetime import datetime
from typing import Any, Literal
from pydantic import BaseModel, ConfigDict, Field, field_validator

ORDER_STATUSES = (
    "Pending",
    "Confirmed",
    "Processing",
    "Shipped",
    "Out for Delivery",
    "Delivered",
    "Cancelled",
)

PAYMENT_STATUSES = ("Pending", "Paid", "Failed", "Refunded")

OrderStatusLiteral = Literal[
    "Pending",
    "Confirmed",
    "Processing",
    "Shipped",
    "Out for Delivery",
    "Delivered",
    "Cancelled",
]
PaymentStatusLiteral = Literal["Pending", "Paid", "Failed", "Refunded"]
PaymentMethodLiteral = Literal["Prepaid", "COD"]


class ProductOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str | None = None
    sku: str
    name: str
    category: str = "Skincare"
    price_inr: float
    stock_quantity: int = 50
    is_available: bool = True
    description: str | None = None


class OrderItemIn(BaseModel):
    product_name: str = Field(min_length=1, max_length=200)
    quantity: int = Field(ge=1, le=500)
    unit_price: float = Field(ge=0, le=1_000_000)

    @field_validator("product_name")
    @classmethod
    def clean_name(cls, v: str) -> str:
        cleaned = v.strip()
        if not cleaned:
            raise ValueError("Product name is required.")
        return cleaned


class OrderItemOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str | None = None
    product_name: str
    quantity: int = 1
    unit_price: float = 0.0


class OrderAuditLogOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    order_id: str
    order_number: str
    action: str
    previous_values: dict[str, Any] | None = None
    updated_values: dict[str, Any] | None = None
    actor: str
    actor_role: str = "manager"
    created_at: datetime


class OrderOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str | None = None
    order_id: str
    order_number: str | None = None
    customer_name: str
    customer_phone: str = ""
    phone_last4: str
    customer_email: str | None = None
    product_name: str
    products: list[OrderItemOut] = Field(default_factory=list)
    amount_inr: int
    total_amount: float = 0.0
    shipping_fee_inr: int
    shipping_fee: float = 0.0
    payment_method: str
    payment_status: str = "Pending"
    status: str
    order_status: str | None = None
    shipping_address: str = ""
    courier_name: str | None = None
    tracking_number: str | None = None
    delivery_notes: str | None = None
    notes: str | None = None
    ordered_at: datetime
    created_at: datetime | None = None
    delivered_at: datetime | None = None
    cancelled_at: datetime | None = None
    cancellation_reason: str | None = None
    idempotency_key: str | None = None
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
    audit_logs: list[OrderAuditLogOut] = Field(default_factory=list)


class OrderCreateRequest(BaseModel):
    order_number: str | None = Field(default=None, max_length=32)
    customer_name: str = Field(min_length=2, max_length=120)
    customer_phone: str = Field(min_length=4, max_length=32)
    customer_email: str | None = Field(default=None, max_length=160)
    products: list[OrderItemIn] = Field(min_length=1, max_length=50)
    payment_method: PaymentMethodLiteral = "Prepaid"
    payment_status: PaymentStatusLiteral = "Pending"
    order_status: OrderStatusLiteral = "Pending"
    shipping_address: str = Field(min_length=5, max_length=500)
    courier_name: str | None = Field(default=None, max_length=80)
    tracking_number: str | None = Field(default=None, max_length=80)
    notes: str | None = Field(default=None, max_length=1000)

    @field_validator("customer_email")
    @classmethod
    def validate_email(cls, v: str | None) -> str | None:
        if v is None:
            return None
        cleaned = v.strip()
        if not cleaned:
            return None
        if "@" not in cleaned or "." not in cleaned.split("@")[-1]:
            raise ValueError("Invalid email address.")
        return cleaned


class OrderUpdateRequest(BaseModel):
    customer_name: str | None = Field(default=None, min_length=2, max_length=120)
    customer_phone: str | None = Field(default=None, min_length=4, max_length=32)
    customer_email: str | None = Field(default=None, max_length=160)
    products: list[OrderItemIn] | None = Field(default=None, min_length=1, max_length=50)
    payment_method: PaymentMethodLiteral | None = None
    payment_status: PaymentStatusLiteral | None = None
    order_status: OrderStatusLiteral | None = None
    shipping_address: str | None = Field(default=None, min_length=5, max_length=500)
    courier_name: str | None = Field(default=None, max_length=80)
    tracking_number: str | None = Field(default=None, max_length=80)
    notes: str | None = Field(default=None, max_length=1000)


class OrderStatusUpdateRequest(BaseModel):
    new_status: OrderStatusLiteral
    courier_name: str | None = Field(default=None, max_length=80)
    tracking_number: str | None = Field(default=None, max_length=80)
    notes: str | None = Field(default=None, max_length=1000)


class OrderCancelRequest(BaseModel):
    reason: str | None = Field(default=None, max_length=500)


class OrderStatsOut(BaseModel):
    total_orders: int
    pending_orders: int
    confirmed_orders: int
    processing_orders: int
    shipped_orders: int
    out_for_delivery_orders: int
    delivered_orders: int
    cancelled_orders: int


class ResetDemoResponse(BaseModel):
    status: str
    orders_seeded: int
    calls_cleared: int
    voice_settings_reset: bool
