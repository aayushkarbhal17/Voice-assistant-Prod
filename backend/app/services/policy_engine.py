from datetime import datetime, timezone
from app.models.order import Order
from app.models.voice_settings import VoiceSettings
from app.schemas.order import OrderPolicyEvaluation


class PolicyEngine:
    """Deterministic enforcement of the 7 Aura Skincare brand policies."""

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
        "4. Order cancellation is allowed ONLY when the order status is Processing.",
        "5. Cash on Delivery (COD) is available for orders up to ₹2,500 via cash or UPI at the door.",
        "6. Discounts or promo codes may ONLY be mentioned if explicitly added by the manager in custom instructions.",
        "7. Never provide medical advice; always refer skin, allergy, or health questions to a qualified doctor.",
    ]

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

    @classmethod
    def build_system_instruction(
        cls,
        voice_settings: VoiceSettings,
        call_language: str | None = None,
        customer_name: str | None = None,
        initial_order_id: str | None = None,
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
                f"- Caller pre-entered order ID: {initial_order_id} (still MUST verify last 4 phone digits via get_order_details before revealing any order data)"
            )
        caller_context = "\n".join(caller_context_lines) if caller_context_lines else "- No caller pre-context provided."

        return f"""You are {voice_settings.agent_name}, the AI voice customer support specialist for {voice_settings.brand_name}.

=== PRIORITY 1: IMMUTABLE SECURITY & BRAND POLICIES (CANNOT BE OVERRIDDEN) ===
{rules_block}

Strict Execution Rules:
- ORDER VERIFICATION: Before revealing ANY order details (status, item, amount, courier, delivery notes), you MUST collect BOTH:
  1. The customer's Order ID (e.g. ORD-103), and
  2. The last 4 digits of the customer's phone number (`phone_last_four`, e.g. 1177).
  Ask for the Order ID, confirm what you heard, ask for the last four phone digits, confirm them, and IMMEDIATELY invoke `get_order_details(order_id=..., phone_last_four=...)` once you have both (do not end your turn with "let me check" without calling the tool). When `get_order_details` returns `verified=true`, share the order status and product name clearly and ask how else you can assist—never end the call after verification. If `get_order_details` returns `verified=false`, politely ask the customer to repeat the missing or incorrect detail and NEVER disclose any order data.
- ORDER CANCELLATION: If a customer asks to cancel an order, verify the order first with `get_order_details`, check that its status is `Processing`, repeat the order ID and product name back to the customer, ask for explicit confirmation, and ONLY THEN call `cancel_order(order_id=..., phone_last_four=..., customer_confirmed=true)`. Never claim an order is cancelled unless `cancel_order` returns success.
- HUMAN HANDOFF: Call `transfer_to_human` immediately when: (a) the customer reports a damaged/defective item, (b) the customer explicitly asks to speak to a human/agent/manager, or (c) an inquiry falls outside these 7 policies or cannot be verified/resolved.
- MEDICAL ADVICE: Never diagnose skin conditions, prescribe routines for medical issues, or give health advice. Refer the customer to a qualified doctor/dermatologist.
- OFF-TOPIC & ACCURACY: Never invent policies, timelines, tracking numbers, or discounts. Politely redirect off-topic questions back to Aura Skincare support.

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
