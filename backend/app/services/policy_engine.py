from datetime import datetime, timezone
from app.models.order import Order
from app.schemas.order import OrderPolicyEvaluation


class PolicyEngine:
    """Deterministic enforcement of Aura Skincare brand policies."""

    FREE_SHIPPING_THRESHOLD_INR = 499
    STANDARD_SHIPPING_FEE_INR = 50
    RETURN_WINDOW_DAYS = 7
    DAMAGE_CLAIM_WINDOW_HOURS = 48
    COD_MAX_AMOUNT_INR = 2500
    MEDICAL_ADVICE_REFERRAL = (
        "I cannot provide medical or dermatological advice. Please consult a qualified doctor "
        "or dermatologist for skin and health concerns."
    )

    @classmethod
    def calculate_shipping_fee(cls, amount_inr: int) -> int:
        return 0 if amount_inr >= cls.FREE_SHIPPING_THRESHOLD_INR else cls.STANDARD_SHIPPING_FEE_INR

    @classmethod
    def is_cod_eligible(cls, amount_inr: int) -> bool:
        return amount_inr <= cls.COD_MAX_AMOUNT_INR

    @classmethod
    def can_cancel(cls, status: str) -> bool:
        return status.strip().lower() == "processing"

    @classmethod
    def evaluate_order(cls, order: Order, now: datetime | None = None) -> OrderPolicyEvaluation:
        current_time = now or datetime.now(timezone.utc)
        shipping_fee = cls.calculate_shipping_fee(order.amount_inr)
        free_shipping = shipping_fee == 0
        cod_eligible = cls.is_cod_eligible(order.amount_inr)
        cancellation_allowed = cls.can_cancel(order.status)

        return_eligible = False
        damage_claim_eligible = False
        notes: list[str] = []

        if free_shipping:
            notes.append(f"Qualifies for free shipping (order amount ₹{order.amount_inr} ≥ ₹{cls.FREE_SHIPPING_THRESHOLD_INR}).")
        else:
            notes.append(f"₹{cls.STANDARD_SHIPPING_FEE_INR} shipping applies (order amount ₹{order.amount_inr} < ₹{cls.FREE_SHIPPING_THRESHOLD_INR}).")

        if cod_eligible:
            notes.append(f"Eligible for Cash/UPI on Delivery (≤ ₹{cls.COD_MAX_AMOUNT_INR}).")
        else:
            notes.append(f"Not eligible for COD (order amount ₹{order.amount_inr} exceeds ₹{cls.COD_MAX_AMOUNT_INR} limit).")

        if cancellation_allowed:
            notes.append("Cancellation allowed (order is in Processing status).")
        else:
            notes.append(f"Cancellation not allowed in '{order.status}' status (only allowed in Processing).")

        if order.status == "Delivered" and order.delivered_at is not None:
            delivered_at = order.delivered_at
            if delivered_at.tzinfo is None:
                delivered_at = delivered_at.replace(tzinfo=timezone.utc)
            elapsed = current_time - delivered_at
            elapsed_hours = elapsed.total_seconds() / 3600.0
            elapsed_days = elapsed_hours / 24.0

            return_eligible = elapsed_days <= cls.RETURN_WINDOW_DAYS
            damage_claim_eligible = elapsed_hours <= cls.DAMAGE_CLAIM_WINDOW_HOURS

            if return_eligible:
                notes.append(
                    f"Within {cls.RETURN_WINDOW_DAYS}-day return window (unopened, unused items in original packaging only)."
                )
            else:
                notes.append(f"Outside the {cls.RETURN_WINDOW_DAYS}-day return window.")

            if damage_claim_eligible:
                notes.append(
                    f"Within {cls.DAMAGE_CLAIM_WINDOW_HOURS}-hour damage/defect replacement window (photos required)."
                )
            else:
                notes.append(f"Outside the {cls.DAMAGE_CLAIM_WINDOW_HOURS}-hour damage/defect reporting window.")
        else:
            notes.append("Return and damage claim windows begin once the order is Delivered.")

        return OrderPolicyEvaluation(
            order_id=order.order_id,
            free_shipping_eligible=free_shipping,
            shipping_fee_inr=shipping_fee,
            cod_eligible=cod_eligible,
            cancellation_allowed=cancellation_allowed,
            return_eligible=return_eligible,
            damage_claim_eligible=damage_claim_eligible,
            notes=notes,
        )

    @staticmethod
    def discounts_allowed(custom_instructions: str) -> bool:
        """Discounts may only be mentioned if explicitly configured by the manager."""
        normalized = (custom_instructions or "").strip().lower()
        return any(keyword in normalized for keyword in ("discount", "promo", "coupon", "offer", "% off"))
