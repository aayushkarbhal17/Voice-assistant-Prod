from typing import Any
from sqlalchemy.orm import Session

from app.services import order_service
from app.services.policy_engine import PolicyEngine


class ToolCallingService:
    """Backend execution layer for Aria's structured function/tool calls."""

    TOOL_DEFINITIONS: list[dict[str, Any]] = [
        {
            "name": "lookup_order",
            "description": "Verify customer phone last 4 digits and return order status, courier, and policy eligibility.",
            "parameters": {
                "order_id": "string (e.g. ORD-101)",
                "phone_last4": "string (4 digits)",
            },
        },
        {
            "name": "evaluate_brand_policies",
            "description": "Evaluate Aura Skincare shipping, COD, cancellation, return, and damage claim rules for an order.",
            "parameters": {"order_id": "string"},
        },
    ]

    @staticmethod
    def execute_lookup_order(db: Session, order_id: str, phone_last4: str) -> dict[str, Any]:
        order = order_service.verify_and_get_order(db, order_id=order_id, phone_last4=phone_last4)
        policy = PolicyEngine.evaluate_order(order)
        return {
            "order_id": order.order_id,
            "customer_name": order.customer_name,
            "product_name": order.product_name,
            "amount_inr": order.amount_inr,
            "shipping_fee_inr": order.shipping_fee_inr,
            "payment_method": order.payment_method,
            "status": order.status,
            "courier_name": order.courier_name,
            "tracking_number": order.tracking_number,
            "delivery_notes": order.delivery_notes,
            "policy_summary": policy.model_dump(),
        }
