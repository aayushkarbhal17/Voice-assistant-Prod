from datetime import datetime, timezone
from sqlalchemy import DateTime, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


class Order(Base):
    """Customer order record for Aura Skincare."""

    __tablename__ = "orders"

    order_id: Mapped[str] = mapped_column(String(32), primary_key=True, index=True)
    customer_name: Mapped[str] = mapped_column(String(120), nullable=False)
    phone_last4: Mapped[str] = mapped_column(String(4), nullable=False, index=True)
    product_name: Mapped[str] = mapped_column(String(200), nullable=False)
    amount_inr: Mapped[int] = mapped_column(Integer, nullable=False)
    shipping_fee_inr: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    payment_method: Mapped[str] = mapped_column(String(32), nullable=False, default="Prepaid")
    status: Mapped[str] = mapped_column(String(40), nullable=False, index=True)
    courier_name: Mapped[str | None] = mapped_column(String(80), nullable=True)
    tracking_number: Mapped[str | None] = mapped_column(String(80), nullable=True)
    delivery_notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    ordered_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)
    delivered_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utc_now, onupdate=utc_now
    )
