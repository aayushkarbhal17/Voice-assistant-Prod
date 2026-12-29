from sqlalchemy import or_
from sqlalchemy.orm import Session

from app.models.order import Order


class OrderNotFoundError(Exception):
    """Raised when an order cannot be located."""


class OrderVerificationError(Exception):
    """Raised when order verification (last 4 digits) fails."""


def normalize_order_id(order_id: str) -> str:
    return order_id.strip().upper()


def list_orders(db: Session, status: str | None = None, search: str | None = None) -> list[Order]:
    query = db.query(Order)
    if status and status.strip().lower() != "all":
        query = query.filter(Order.status == status.strip())
    if search and search.strip():
        term = f"%{search.strip()}%"
        query = query.filter(
            or_(
                Order.order_id.ilike(term),
                Order.customer_name.ilike(term),
                Order.product_name.ilike(term),
                Order.phone_last4.ilike(term),
            )
        )
    return query.order_by(Order.order_id.asc()).all()


def get_order_by_id(db: Session, order_id: str) -> Order:
    normalized = normalize_order_id(order_id)
    order = db.query(Order).filter(Order.order_id == normalized).first()
    if order is None:
        raise OrderNotFoundError(f"Order '{normalized}' was not found.")
    return order


def verify_and_get_order(db: Session, order_id: str, phone_last4: str) -> Order:
    order = get_order_by_id(db, order_id)
    if order.phone_last4 != phone_last4.strip():
        raise OrderVerificationError("Phone verification digits do not match this order.")
    return order
