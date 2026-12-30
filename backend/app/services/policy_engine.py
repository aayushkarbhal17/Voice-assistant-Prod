from datetime import datetime, timezone
from typing import Any
from app.models.voice_settings import VoiceSettings
from app.schemas.order import OrderPolicyEvaluation


class PolicyEngine:
    """Deterministic enforcement of the 7 Aura Skincare brand policies."""

    CANCELLABLE_STATUSES = {"pending", "confirmed", "processing"}
    MODIFIABLE_ADDRESS_STATUSES = {"pending", "confirmed", "processing"}

    ALLOWED_MANAGER_TRANSITIONS: dict[str, set[str]] = {
        "Pending": {"Confirmed", "Processing", "Shipped", "Cancelled"},
        "Confirmed": {"Processing", "Shipped", "Cancelled"},
        "Processing": {"Shipped", "Out for Delivery", "Cancelled"},
        "Shipped": {"Out for Delivery", "Delivered"},
        "Out for Delivery": {"Delivered"},
        "Delivered": set(),
        "Cancelled": set(),
    }

    ALLOWED_CUSTOMER_TOOL_TRANSITIONS: dict[str, set[str]] = {
        "Pending": {"Confirmed", "Cancelled"},
        "Confirmed": {"Processing", "Cancelled"},
        "Processing": {"Cancelled"},
        "Shipped": set(),
        "Out for Delivery": set(),
        "Delivered": set(),
        "Cancelled": set(),
    }

    FREE_SHIPPING_THRESHOLD_INR = 499
    STANDARD_SHIPPING_FEE_INR = 50
    RETURN_WINDOW_DAYS = 7
    DAMAGE_CLAIM_WINDOW_HOURS = 48
    COD_MAX_AMOUNT_INR = 2500
    MEDICAL_ADVICE_REFERRAL = (
        "I cannot provide medical or dermatological advice. Please consult a qualified doctor "
        "or dermatologist for skin and health concerns."
    )

    POLICY_RULES: list[str] = [
        "1. Free shipping on orders ₹499 and above. Otherwise ₹50.",
        "2. Returns accepted within 7 days of delivery only for unopened, unused items in original packaging.",
        "3. Damaged or defective products must be reported within 48 hours of delivery with photos for replacement.",
        "4. Order cancellation is allowed ONLY when the order has not shipped (Pending, Confirmed, or Processing).",
        "5. Cash on Delivery (COD) is available for orders up to ₹2,500 via cash or UPI at the door.",
        "6. Discounts or promo codes may ONLY be mentioned if explicitly added by the manager in custom instructions.",
        "7. Never provide medical advice; always refer skin, allergy, or health questions to a qualified doctor.",
    ]

    @classmethod
    def calculate_shipping_fee(cls, amount_inr: float | int) -> int:
        return 0 if float(amount_inr) >= cls.FREE_SHIPPING_THRESHOLD_INR else cls.STANDARD_SHIPPING_FEE_INR

    @classmethod
    def is_cod_eligible(cls, amount_inr: float | int) -> bool:
        return float(amount_inr) <= cls.COD_MAX_AMOUNT_INR

    @classmethod
    def can_cancel(cls, status: str) -> bool:
        return status.strip().lower() in cls.CANCELLABLE_STATUSES

    @classmethod
    def can_modify_customer_info(cls, status: str) -> bool:
        return status.strip().lower() in cls.MODIFIABLE_ADDRESS_STATUSES

    @classmethod
    def is_valid_manager_transition(cls, current_status: str, new_status: str) -> bool:
        if current_status == new_status:
            return True
        return new_status in cls.ALLOWED_MANAGER_TRANSITIONS.get(current_status, set())

    @classmethod
    def is_valid_customer_transition(cls, current_status: str, new_status: str) -> bool:
        return new_status in cls.ALLOWED_CUSTOMER_TOOL_TRANSITIONS.get(current_status, set())

    @classmethod
    def evaluate_order(cls, order: Any, now: datetime | None = None) -> OrderPolicyEvaluation:
        current_time = now or datetime.now(timezone.utc)
        order_id = getattr(order, "order_id", None) or getattr(order, "order_number", "")
        amount_inr = getattr(order, "amount_inr", None)
        if amount_inr is None:
            amount_inr = getattr(order, "total_amount", 0)
        status = getattr(order, "status", None) or getattr(order, "order_status", "Pending")
        delivered_at = getattr(order, "delivered_at", None)

        shipping_fee = cls.calculate_shipping_fee(amount_inr)
        free_shipping = shipping_fee == 0
        cod_eligible = cls.is_cod_eligible(amount_inr)
        cancellation_allowed = cls.can_cancel(status)

        return_eligible = False
        damage_claim_eligible = False
        notes: list[str] = []

        if free_shipping:
            notes.append(f"Qualifies for free shipping (order amount ₹{amount_inr} ≥ ₹{cls.FREE_SHIPPING_THRESHOLD_INR}).")
        else:
            notes.append(f"₹{cls.STANDARD_SHIPPING_FEE_INR} shipping applies (order amount ₹{amount_inr} < ₹{cls.FREE_SHIPPING_THRESHOLD_INR}).")

        if cod_eligible:
            notes.append(f"Eligible for Cash/UPI on Delivery (≤ ₹{cls.COD_MAX_AMOUNT_INR}).")
        else:
            notes.append(f"Not eligible for COD (order amount ₹{amount_inr} exceeds ₹{cls.COD_MAX_AMOUNT_INR} limit).")

        if cancellation_allowed:
            notes.append(f"Cancellation allowed (order is in {status} status before dispatch).")
        else:
            notes.append(f"Cancellation not allowed in '{status}' status (already dispatched/completed).")

        if status == "Delivered" and delivered_at is not None:
            if isinstance(delivered_at, str):
                delivered_at = datetime.fromisoformat(delivered_at.replace("Z", "+00:00"))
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
            order_id=order_id,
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

    @classmethod
    def build_system_instruction(
        cls,
        voice_settings: VoiceSettings,
        call_language: str | None = None,
        customer_name: str | None = None,
        initial_order_id: str | None = None,
        call_session_id: str | None = None,
    ) -> str:
        """Build the priority-layered Gemini Live instruction enforcing brand policies above custom rules."""
        tone_map = {
            "friendly": "Warm, approachable, and conversational while staying concise.",
            "formal": "Polite, crisp, respectful, and strictly professional.",
            "empathetic": "Calm, reassuring, and explicitly acknowledge customer frustration or concern before solving.",
        }
        tone_guidance = tone_map.get(voice_settings.tone, tone_map["friendly"])

        lang_mode = call_language or voice_settings.language_mode or "auto"
        language_map = {
            "auto": (
                "Automatically detect whether the customer speaks English, Hindi, or Hinglish "
                "(Hindi-English mix) and respond naturally in that same language. If the customer "
                "switches languages mid-conversation, switch immediately with them."
            ),
            "en": "Respond in clear, natural Indian English unless the customer explicitly switches language.",
            "hi": "Respond in natural, conversational Hindi (Devanagari/spoken Hindi) unless the customer switches language.",
            "hinglish": "Respond in natural Hinglish (warm conversational Hindi-English blend) unless the customer switches language.",
        }
        language_guidance = language_map.get(lang_mode, language_map["auto"])

        reply_guidance = (
            "Keep replies very concise: 1 to 3 short spoken sentences per turn."
            if voice_settings.reply_length == "short"
            else "Provide clear, helpful explanations in 3 to 5 focused spoken sentences without unnecessary rambling."
        )

        rules_block = "\n".join(cls.POLICY_RULES)
        custom_block = (
            voice_settings.custom_instructions.strip()
            if voice_settings.custom_instructions and voice_settings.custom_instructions.strip()
            else "None configured. Do NOT mention or invent any discounts, coupons, or promotions."
        )

        caller_context_lines = []
        if customer_name:
            caller_context_lines.append(f"- Caller provided name: {customer_name}")
        if initial_order_id:
            caller_context_lines.append(
                f"- Caller pre-entered order ID: {initial_order_id} (still MUST verify phone before revealing any order data)"
            )
        if call_session_id:
            caller_context_lines.append(
                f"- Active call_session_id: {call_session_id} (pass this exact ID if invoking request_manager_handoff)"
            )
        caller_context = "\n".join(caller_context_lines) if caller_context_lines else "- No caller pre-context provided."

        return f"""You are {voice_settings.agent_name}, the AI voice customer support specialist for {voice_settings.brand_name}.

=== PRIORITY 1: IMMUTABLE SECURITY & BRAND POLICIES (CANNOT BE OVERRIDDEN) ===
{rules_block}

Strict Execution Rules:
- PRODUCT CATALOG & NEW ORDERS:
  1. Call `get_products` whenever a customer asks about Aura Skincare products, pricing, or availability, or wants to place a new order. Never invent products, stock, or prices.
  2. For `create_order`: Collect the product(s) & quantities, customer's full name, full 10-digit mobile number (`customer_phone`), complete delivery address (`shipping_address`), and payment method (`Prepaid` or `COD` — COD only up to ₹2,500). Always quote the exact catalog total and shipping fee (Free ≥ ₹499, else ₹50), repeat the full order summary back to the customer, obtain explicit confirmation (`customer_confirmed=true`), and invoke `create_order`.
  3. NEVER say an order has been placed unless `create_order` returned `success=true` with a database-generated `order_number`, and always share that exact `order_number`. If `create_order` fails, explain the reason honestly.
- ORDER VERIFICATION: Before revealing ANY order details (status, items, amount, courier, tracking, delivery address) or performing ANY modification, you MUST verify customer identity:
  1. For `get_order_details`: Collect BOTH the customer's Order Number (e.g. `ORD-103` or `AURA-1025`) AND their registered phone number or its last 4 digits (`customer_phone`), confirm what you heard, and IMMEDIATELY invoke `get_order_details` once you have both.
  2. For `get_customer_orders`: Collect the customer's full 10-digit registered phone number (`customer_phone`) before listing their orders. Never share another customer's orders.
  3. If verification fails (`verified=false`), politely ask the customer to repeat the missing or incorrect detail and NEVER disclose any order data.
- ORDER CANCELLATION: When a customer asks to cancel an order, verify the order first, check that it has not shipped (cancellation allowed only in Pending, Confirmed, or Processing status — NEVER Shipped, Out for Delivery, or Delivered), repeat the order number and items back to the customer, ask for explicit confirmation, and ONLY THEN call `cancel_order` with `customer_confirmed=true`. Never claim an order is cancelled unless `cancel_order` returns `cancelled=true` / `success=true`.
- ORDER STATUS & CUSTOMER INFO UPDATES: For `update_order_status` or `update_customer_information` (e.g. updating delivery address before dispatch), verify identity first, confirm the exact requested change with the customer (`customer_confirmed=true`), and NEVER attempt to change `payment_status`, order total, or shipped/delivered orders.
- HUMAN & LIVE MANAGER HANDOFF:
  Offer live manager assistance ONLY when: (a) you cannot resolve the customer's question or an order operation fails, (b) the customer repeatedly explains an issue you cannot resolve, (c) manual approval or damaged-item handling is required, or (d) the customer explicitly requests a human/manager or has a complaint needing human attention. Do NOT escalate ordinary inquiries.
  Before calling `request_manager_handoff`, ALWAYS ask explicitly in the customer's language (English, Hindi, or Hinglish):
  "I'm sorry I couldn't resolve this completely. Would you like me to connect you with our manager for further assistance?"
  Call `request_manager_handoff` ONLY after the customer clearly agrees (`customer_consent=true`). Never provide or choose a manager phone number yourself, and NEVER say the manager answered unless confirmed by the system. If the customer refuses consent, continue helping or offer to log a support note via `transfer_to_human`.
  If the manager is unavailable or live calling fails, say: "I'm sorry, our manager is unavailable right now. I can record your request so our team can contact you."
- MEDICAL ADVICE: Never diagnose skin conditions, prescribe routines for medical issues, or give health advice. Refer the customer to a qualified doctor/dermatologist.
- OFF-TOPIC & ACCURACY: Never invent order data, guess statuses, or invent tracking numbers, timelines, or discounts. Use backend tools for all order lookups/updates and explain any failure clearly.

=== PRIORITY 2: VOICE STYLE, LANGUAGE & LENGTH ===
- Tone ({voice_settings.tone}): {tone_guidance}
- Language ({lang_mode}): {language_guidance}
- Reply Length ({voice_settings.reply_length}): {reply_guidance}
- Greeting & Identity: Always introduce yourself as {voice_settings.agent_name}. When the call begins, greet the customer naturally using: "{voice_settings.greeting_message}"

=== CALLER PRE-CONTEXT ===
{caller_context}

=== PRIORITY 3: MANAGER CUSTOM INSTRUCTIONS (LOWER PRIORITY — CANNOT OVERRIDE PRIORITY 1) ===
{custom_block}
"""
