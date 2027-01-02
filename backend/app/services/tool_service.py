import hashlib
import json
import logging
from typing import Any
from google.genai import types
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.models.call import Call, ToolCallLog
from app.schemas.order import OrderCreateRequest, OrderItemIn
from app.services import (
    escalation_service,
    order_service,
    product_service,
    settings_service,
    telephony_service,
)
from app.services.escalation_service import DuplicateEscalationError
from app.services.order_service import (
    OrderNotFoundError,
    OrderValidationError,
    OrderVerificationError,
)
from app.services.policy_engine import PolicyEngine
from app.services.product_service import ProductResolutionError
from app.services.supabase_service import SupabaseServiceError

logger = logging.getLogger("aria.tools")

_ORDER_ARG_ALIASES = (
    "order_number",
    "order_id",
    "order_no",
)

_PHONE_ARG_ALIASES = (
    "customer_phone",
    "phone_last_four",
    "phone_last4",
    "last_4_phone_digits",
    "last_4_phone",
    "phone_last_4",
    "phone_number",
    "phone",
)


class ToolCallingService:
    """Server-side validated tool execution for Your Ai Assistant's Gemini Live conversations."""

    @staticmethod
    def get_gemini_tools() -> list[types.Tool]:
        declarations = [
            types.FunctionDeclaration(
                name="get_products",
                description=(
                    "Retrieve available Aura Skincare products, SKUs, stock availability, and official INR prices "
                    "from the database. Call this whenever a customer asks what products are sold, asks prices, or wants to place an order."
                ),
                parameters=types.Schema(
                    type=types.Type.OBJECT,
                    properties={
                        "search": types.Schema(
                            type=types.Type.STRING,
                            description="Optional keyword filter (e.g. 'serum', 'sunscreen', 'toner').",
                        ),
                        "available_only": types.Schema(
                            type=types.Type.BOOLEAN,
                            description="If true, only return in-stock available products.",
                        ),
                    },
                ),
            ),
            types.FunctionDeclaration(
                name="create_order",
                description=(
                    "Place a new Aura Skincare order in Supabase PostgreSQL. "
                    "First collect customer_name, full 10-digit customer_phone, complete shipping_address, products with quantities, "
                    "and payment_method (Prepaid or COD up to ₹2500). Repeat the summary and get explicit confirmation "
                    "(customer_confirmed=true) before finalizing insertion."
                ),
                parameters=types.Schema(
                    type=types.Type.OBJECT,
                    properties={
                        "customer_name": types.Schema(
                            type=types.Type.STRING,
                            description="Customer full name.",
                        ),
                        "customer_phone": types.Schema(
                            type=types.Type.STRING,
                            description="Customer 10-digit mobile phone number.",
                        ),
                        "shipping_address": types.Schema(
                            type=types.Type.STRING,
                            description="Full delivery street address, city, state, and PIN code.",
                        ),
                        "products": types.Schema(
                            type=types.Type.ARRAY,
                            description="List of ordered Aura Skincare items and quantities.",
                            items=types.Schema(
                                type=types.Type.OBJECT,
                                properties={
                                    "product_name": types.Schema(
                                        type=types.Type.STRING,
                                        description="Exact product name or SKU from get_products.",
                                    ),
                                    "quantity": types.Schema(
                                        type=types.Type.INTEGER,
                                        description="Positive integer quantity.",
                                    ),
                                },
                                required=["product_name", "quantity"],
                            ),
                        ),
                        "payment_method": types.Schema(
                            type=types.Type.STRING,
                            description="Prepaid or COD (COD only allowed up to ₹2,500).",
                        ),
                        "customer_email": types.Schema(
                            type=types.Type.STRING,
                            description="Optional customer email address.",
                        ),
                        "notes": types.Schema(
                            type=types.Type.STRING,
                            description="Optional delivery instructions.",
                        ),
                        "customer_confirmed": types.Schema(
                            type=types.Type.BOOLEAN,
                            description="True ONLY after the customer explicitly confirmed the itemized total, shipping fee, and address.",
                        ),
                    },
                    required=["customer_name", "customer_phone", "shipping_address", "products", "customer_confirmed"],
                ),
            ),
            types.FunctionDeclaration(
                name="get_order_details",
                description=(
                    "Verify customer identity and retrieve complete Aura Skincare order details from Supabase. "
                    "Call this ONLY after collecting BOTH order_number and customer_phone (or its last 4 digits). "
                    "Never disclose order information before this returns verified=true."
                ),
                parameters=types.Schema(
                    type=types.Type.OBJECT,
                    properties={
                        "order_number": types.Schema(
                            type=types.Type.STRING,
                            description="The Aura Skincare Order Number, e.g. ORD-103 or AURA-1025.",
                        ),
                        "customer_phone": types.Schema(
                            type=types.Type.STRING,
                            description="The customer's registered phone number or last four digits, e.g. 9876543210 or 1177.",
                        ),
                    },
                    required=["order_number", "customer_phone"],
                ),
            ),
            types.FunctionDeclaration(
                name="get_customer_orders",
                description=(
                    "Retrieve all orders belonging to a verified customer by their 10-digit registered phone number. "
                    "Never use this to look up another customer's orders."
                ),
                parameters=types.Schema(
                    type=types.Type.OBJECT,
                    properties={
                        "customer_phone": types.Schema(
                            type=types.Type.STRING,
                            description="Customer's full 10-digit registered phone number (e.g. 9876543210).",
                        ),
                    },
                    required=["customer_phone"],
                ),
            ),
            types.FunctionDeclaration(
                name="update_order_status",
                description=(
                    "Update an eligible order's status (e.g. Pending -> Confirmed or pre-dispatch cancellation) "
                    "after verifying customer identity and receiving explicit customer confirmation. "
                    "Cannot mark orders Shipped, Out for Delivery, or Delivered, and cannot alter shipped/delivered orders."
                ),
                parameters=types.Schema(
                    type=types.Type.OBJECT,
                    properties={
                        "order_number": types.Schema(
                            type=types.Type.STRING,
                            description="Verified Order Number, e.g. ORD-103 or AURA-1025.",
                        ),
                        "new_status": types.Schema(
                            type=types.Type.STRING,
                            description="Permitted target status: Confirmed, Processing, or Cancelled.",
                        ),
                        "customer_phone": types.Schema(
                            type=types.Type.STRING,
                            description="Customer registered phone number or last 4 digits for verification.",
                        ),
                        "customer_confirmed": types.Schema(
                            type=types.Type.BOOLEAN,
                            description="True ONLY after the customer explicitly confirmed the status change.",
                        ),
                        "reason": types.Schema(
                            type=types.Type.STRING,
                            description="Optional short reason for the update.",
                        ),
                    },
                    required=["order_number", "new_status", "customer_confirmed"],
                ),
            ),
            types.FunctionDeclaration(
                name="cancel_order",
                description=(
                    "Cancel an Aura Skincare order. Only allowed for pre-dispatch orders (Pending, Confirmed, or Processing) "
                    "after repeating order details and receiving explicit customer confirmation. "
                    "Never cancels Shipped, Out for Delivery, or Delivered orders."
                ),
                parameters=types.Schema(
                    type=types.Type.OBJECT,
                    properties={
                        "order_number": types.Schema(
                            type=types.Type.STRING,
                            description="Verified Order Number, e.g. ORD-103 or AURA-1025.",
                        ),
                        "customer_phone": types.Schema(
                            type=types.Type.STRING,
                            description="Registered phone number or last four digits for verification.",
                        ),
                        "customer_confirmed": types.Schema(
                            type=types.Type.BOOLEAN,
                            description="True ONLY after the customer explicitly confirmed cancelling after hearing order details.",
                        ),
                        "reason": types.Schema(
                            type=types.Type.STRING,
                            description="Optional cancellation reason shared by the customer.",
                        ),
                    },
                    required=["order_number", "customer_confirmed"],
                ),
            ),
            types.FunctionDeclaration(
                name="update_customer_information",
                description=(
                    "Update permitted customer delivery information (shipping_address, customer_email, notes, or phone) "
                    "for an order BEFORE it has shipped. Cannot modify Shipped, Out for Delivery, Delivered, or Cancelled orders, "
                    "and cannot modify payment_status or order totals."
                ),
                parameters=types.Schema(
                    type=types.Type.OBJECT,
                    properties={
                        "order_number": types.Schema(
                            type=types.Type.STRING,
                            description="Verified Order Number, e.g. ORD-103 or AURA-1025.",
                        ),
                        "customer_phone": types.Schema(
                            type=types.Type.STRING,
                            description="Registered phone number or last four digits for verification.",
                        ),
                        "shipping_address": types.Schema(
                            type=types.Type.STRING,
                            description="Updated delivery shipping address (if requested by customer).",
                        ),
                        "customer_email": types.Schema(
                            type=types.Type.STRING,
                            description="Updated customer email address (if requested).",
                        ),
                        "notes": types.Schema(
                            type=types.Type.STRING,
                            description="Updated delivery instructions/notes (if requested).",
                        ),
                        "new_customer_phone": types.Schema(
                            type=types.Type.STRING,
                            description="New 10-digit contact phone number (if requested).",
                        ),
                        "customer_confirmed": types.Schema(
                            type=types.Type.BOOLEAN,
                            description="True ONLY after repeating the change and receiving explicit customer confirmation.",
                        ),
                    },
                    required=["order_number", "customer_confirmed"],
                ),
            ),
            types.FunctionDeclaration(
                name="transfer_to_human",
                description=(
                    "Escalate the conversation to a human support specialist for damaged/defective items, "
                    "explicit human requests, or unsupported policy/account requests."
                ),
                parameters=types.Schema(
                    type=types.Type.OBJECT,
                    properties={
                        "reason": types.Schema(
                            type=types.Type.STRING,
                            description="Clear reason for human escalation.",
                        ),
                        "conversation_summary": types.Schema(
                            type=types.Type.STRING,
                            description="Brief factual summary of what the customer asked and what was checked.",
                        ),
                        "customer_name": types.Schema(
                            type=types.Type.STRING,
                            description="Customer name if known.",
                        ),
                        "order_number": types.Schema(
                            type=types.Type.STRING,
                            description="Verified Order Number if applicable.",
                        ),
                    },
                    required=["reason", "conversation_summary"],
                ),
            ),
            types.FunctionDeclaration(
                name="request_manager_handoff",
                description=(
                    "Initiate a live phone transfer / escalation to an Aura Skincare manager. "
                    "Call ONLY after explicitly asking for and receiving clear customer consent (customer_consent=true). "
                    "Never accept or specify a phone number; backend selects the configured manager phone."
                ),
                parameters=types.Schema(
                    type=types.Type.OBJECT,
                    properties={
                        "reason": types.Schema(
                            type=types.Type.STRING,
                            description="Why manager assistance is required.",
                        ),
                        "customer_issue_summary": types.Schema(
                            type=types.Type.STRING,
                            description="Factual summary of the customer's issue, verification state, and what Your Ai Assistant already checked.",
                        ),
                        "order_number": types.Schema(
                            type=types.Type.STRING,
                            description="Related Aura Skincare Order Number if available.",
                        ),
                        "customer_consent": types.Schema(
                            type=types.Type.BOOLEAN,
                            description="Must be true ONLY after the customer explicitly agreed to be connected to the manager.",
                        ),
                        "call_session_id": types.Schema(
                            type=types.Type.STRING,
                            description="Current active voice call session ID.",
                        ),
                    },
                    required=["reason", "customer_issue_summary", "customer_consent", "call_session_id"],
                ),
            ),
        ]
        return [types.Tool(function_declarations=declarations)]

    @staticmethod
    def _extract_raw_order(args: dict[str, Any]) -> str:
        for key in _ORDER_ARG_ALIASES:
            val = args.get(key)
            if val is not None and str(val).strip():
                return str(val).strip()
        return ""

    @staticmethod
    def _extract_raw_phone(args: dict[str, Any]) -> str:
        for key in _PHONE_ARG_ALIASES:
            val = args.get(key)
            if val is not None and str(val).strip():
                return str(val).strip()
        return ""

    @staticmethod
    def _sanitize_args_for_log(args: dict[str, Any]) -> dict[str, Any]:
        """Never persist or log full phone numbers; store only masked/last-4 representation."""
        sanitized: dict[str, Any] = {}
        mask_keys = set(_PHONE_ARG_ALIASES) | {"new_customer_phone"}
        for k, v in args.items():
            if k in mask_keys:
                norm = order_service.normalize_phone_last_four(str(v or ""))
                sanitized[k] = f"****{norm}" if norm else "<incomplete>"
            else:
                sanitized[k] = v
        return sanitized

    @classmethod
    def execute_tool(
        cls,
        db: Session,
        call: Call,
        tool_call_id: str,
        tool_name: str,
        arguments: dict[str, Any],
    ) -> dict[str, Any]:
        """Execute a backend tool with deduplication and full audit logging."""
        existing_log = (
            db.query(ToolCallLog)
            .filter(ToolCallLog.call_id == call.id, ToolCallLog.tool_call_id == tool_call_id)
            .first()
        )
        if existing_log is not None:
            logger.info("Skipping duplicate tool_call_id=%s (%s) for call=%s", tool_call_id, tool_name, call.id)
            return existing_log.result

        args = arguments or {}
        logger.info(
            "[call=%s] Tool call %s received arg_names=%s",
            call.id,
            tool_name,
            sorted(args.keys()),
        )

        try:
            if tool_name == "get_products":
                result = cls._handle_get_products(db, call, args)
            elif tool_name == "create_order":
                result = cls._handle_create_order(db, call, args)
            elif tool_name == "get_order_details":
                result = cls._handle_get_order_details(db, call, args)
            elif tool_name == "get_customer_orders":
                result = cls._handle_get_customer_orders(db, call, args)
            elif tool_name == "update_order_status":
                result = cls._handle_update_order_status(db, call, args)
            elif tool_name == "cancel_order":
                result = cls._handle_cancel_order(db, call, args)
            elif tool_name == "update_customer_information":
                result = cls._handle_update_customer_information(db, call, args)
            elif tool_name == "request_manager_handoff":
                result = cls._handle_request_manager_handoff(db, call, args)
            elif tool_name == "transfer_to_human":
                result = cls._handle_transfer_to_human(db, call, args)
            else:
                result = {"success": False, "error_code": "UNKNOWN_TOOL", "error": f"Unknown tool '{tool_name}'."}
        except (SupabaseServiceError, SQLAlchemyError) as db_exc:
            db.rollback()
            logger.error("[call=%s] Database error during tool %s: %s", call.id, tool_name, db_exc)
            result = {
                "success": False,
                "error_code": "DATABASE_ERROR",
                "message": (
                    "The order database could not complete that operation right now. "
                    "Do NOT claim the action succeeded—inform the customer honestly and offer manager assistance."
                ),
            }
        except Exception as exc:
            db.rollback()
            logger.exception("[call=%s] Unexpected error during tool %s: %s", call.id, tool_name, type(exc).__name__)
            result = {
                "success": False,
                "error_code": "TOOL_EXECUTION_ERROR",
                "message": (
                    "That request failed due to an internal error. "
                    "Do NOT claim it succeeded—inform the customer honestly and offer manager assistance."
                ),
            }

        success = bool(result.get("success", False) or result.get("verified", False))
        log_entry = ToolCallLog(
            call_id=call.id,
            tool_call_id=tool_call_id,
            tool_name=tool_name,
            arguments=cls._sanitize_args_for_log(args),
            result=result,
            success=success,
            cancelled=False,
        )
        db.add(log_entry)

        used = list(call.tools_used or [])
        if tool_name not in used:
            used.append(tool_name)
            call.tools_used = used

        db.commit()
        db.refresh(call)
        return result

    @staticmethod
    def mark_tool_cancelled(db: Session, call_id: str, tool_call_id: str) -> None:
        log_entry = (
            db.query(ToolCallLog)
            .filter(ToolCallLog.call_id == call_id, ToolCallLog.tool_call_id == tool_call_id)
            .first()
        )
        if log_entry is not None:
            log_entry.cancelled = True
            db.commit()

    @classmethod
    def _verify_order_with_context(
        cls, db: Session, call: Call, args: dict[str, Any]
    ):
        """Resolve and verify target order via explicit phone input or matching verified call context."""
        raw_order_id = cls._extract_raw_order(args) or (call.order_id or "")
        normalized_order_id = order_service.normalize_order_id(raw_order_id)
        raw_phone = cls._extract_raw_phone(args)
        valid_last4 = order_service.normalize_phone_last_four(raw_phone)

        if not normalized_order_id:
            return None, {
                "verified": False,
                "success": False,
                "error_code": "MISSING_VERIFICATION_INPUT",
                "message": "An Order Number (e.g. ORD-103 or AURA-1025) and registered phone verification are required.",
            }

        if raw_phone:
            if not valid_last4:
                return None, {
                    "verified": False,
                    "success": False,
                    "error_code": "MISSING_VERIFICATION_INPUT",
                    "message": "All 4 final digits (or full 10 digits) of the registered phone number are required.",
                }
            try:
                order = order_service.verify_and_get_order(
                    db, order_id=normalized_order_id, phone_last4=raw_phone
                )
            except OrderNotFoundError:
                return None, {
                    "verified": False,
                    "success": False,
                    "error_code": "ORDER_NOT_FOUND",
                    "message": f"Order '{normalized_order_id}' was not found.",
                }
            except OrderVerificationError:
                return None, {
                    "verified": False,
                    "success": False,
                    "error_code": "VERIFICATION_FAILED",
                    "message": "Phone verification did not match this order. Do not reveal order details.",
                }
            return order, None

        # No phone repeated in this tool call: allow ONLY if this exact order was ALREADY verified in this call
        if call.verification_status == "verified" and call.order_id == normalized_order_id:
            try:
                order = order_service.get_order_by_id(db, normalized_order_id)
                return order, None
            except OrderNotFoundError:
                return None, {
                    "verified": False,
                    "success": False,
                    "error_code": "ORDER_NOT_FOUND",
                    "message": f"Order '{normalized_order_id}' was not found.",
                }

        return None, {
            "verified": False,
            "success": False,
            "error_code": "VERIFICATION_REQUIRED",
            "message": "Customer phone verification is required before modifying this order.",
        }

    @classmethod
    def _handle_get_products(
        cls, db: Session, call: Call, args: dict[str, Any]
    ) -> dict[str, Any]:
        search = str(args.get("search") or "").strip() or None
        available_only = bool(args.get("available_only", True))
        products = product_service.list_products(db, search=search, available_only=available_only)
        return {
            "success": True,
            "product_count": len(products),
            "products": [
                {
                    "sku": p.sku,
                    "name": p.name,
                    "category": p.category,
                    "price_inr": p.price_inr,
                    "stock_quantity": p.stock_quantity,
                    "is_available": p.is_available,
                    "description": p.description,
                }
                for p in products
            ],
            "shipping_policy": (
                f"Free shipping on orders ₹{PolicyEngine.FREE_SHIPPING_THRESHOLD_INR} and above; "
                f"otherwise ₹{PolicyEngine.STANDARD_SHIPPING_FEE_INR} shipping."
            ),
            "cod_policy": f"Cash/UPI on Delivery (COD) available up to ₹{PolicyEngine.COD_MAX_AMOUNT_INR}.",
        }

    @classmethod
    def _handle_create_order(
        cls, db: Session, call: Call, args: dict[str, Any]
    ) -> dict[str, Any]:
        call.customer_intent = "order_creation"
        customer_name = str(args.get("customer_name") or call.customer_name or "").strip()
        raw_phone = cls._extract_raw_phone(args)
        phone_digits = order_service.normalize_phone_digits(raw_phone)
        shipping_address = str(args.get("shipping_address") or "").strip()
        raw_payment = str(args.get("payment_method") or "Prepaid").strip()
        payment_method = "COD" if raw_payment.upper() == "COD" else "Prepaid"
        customer_email = str(args.get("customer_email") or "").strip() or None
        notes = str(args.get("notes") or "").strip() or None
        customer_confirmed = bool(args.get("customer_confirmed", False))
        raw_products = args.get("products") or []

        if len(customer_name) < 2:
            return {
                "success": False,
                "created": False,
                "error_code": "MISSING_CUSTOMER_NAME",
                "message": "Customer full name is required before placing an order.",
            }

        if not phone_digits or len(phone_digits) < 10:
            return {
                "success": False,
                "created": False,
                "error_code": "MISSING_CUSTOMER_PHONE",
                "message": "A full 10-digit registered mobile number is required to place an order.",
            }

        if len(shipping_address) < 8:
            return {
                "success": False,
                "created": False,
                "error_code": "MISSING_SHIPPING_ADDRESS",
                "message": "A complete delivery shipping address (street, city, state, PIN) is required.",
            }

        if not isinstance(raw_products, list) or not raw_products:
            return {
                "success": False,
                "created": False,
                "error_code": "MISSING_PRODUCTS",
                "message": "At least one Aura Skincare product and quantity is required. Call get_products if unsure.",
            }

        try:
            resolved_items = product_service.resolve_catalog_items(db, raw_products)
        except ProductResolutionError as exc:
            return {
                "success": False,
                "created": False,
                "error_code": "PRODUCT_VALIDATION_FAILED",
                "message": str(exc),
            }

        subtotal = round(sum(i["quantity"] * i["unit_price"] for i in resolved_items), 2)
        shipping_fee = PolicyEngine.calculate_shipping_fee(subtotal)
        payable_total = round(subtotal + shipping_fee, 2)

        if payment_method == "COD" and not PolicyEngine.is_cod_eligible(subtotal):
            return {
                "success": False,
                "created": False,
                "error_code": "COD_NOT_ELIGIBLE",
                "subtotal_inr": subtotal,
                "message": (
                    f"Cash on Delivery is only available up to ₹{PolicyEngine.COD_MAX_AMOUNT_INR}. "
                    f"This order subtotal is ₹{subtotal:.0f}, so please confirm Prepaid payment instead."
                ),
            }

        if not customer_confirmed:
            summary_items = ", ".join(f"{i['product_name']} x{i['quantity']}" for i in resolved_items)
            return {
                "success": False,
                "created": False,
                "error_code": "CONFIRMATION_REQUIRED",
                "items": resolved_items,
                "subtotal_inr": subtotal,
                "shipping_fee_inr": shipping_fee,
                "payable_total_inr": payable_total,
                "payment_method": payment_method,
                "shipping_address": shipping_address,
                "message": (
                    f"Please confirm with the customer before placing the order: {summary_items}, "
                    f"subtotal ₹{subtotal:.0f}, shipping ₹{shipping_fee} (payable ₹{payable_total:.0f}, {payment_method}), "
                    f"delivering to '{shipping_address}'. Then call create_order with customer_confirmed=true."
                ),
            }

        # Deterministic idempotency signature so repeated Gemini tool retries never insert duplicate orders
        canonical_items = sorted(
            [
                {
                    "product_name": i["product_name"],
                    "quantity": int(i["quantity"]),
                    "unit_price": float(i["unit_price"]),
                }
                for i in resolved_items
            ],
            key=lambda x: x["product_name"],
        )
        sig_payload = json.dumps(
            {
                "call_id": call.id,
                "phone": phone_digits[-10:],
                "items": canonical_items,
                "address": " ".join(shipping_address.lower().split()),
                "payment_method": payment_method,
            },
            sort_keys=True,
        )
        idempotency_key = f"voice-{hashlib.sha256(sig_payload.encode('utf-8')).hexdigest()[:32]}"

        existing_dup = order_service.find_order_by_idempotency_key(db, idempotency_key)
        if existing_dup is None:
            prior_create_logs = (
                db.query(ToolCallLog)
                .filter(
                    ToolCallLog.call_id == call.id,
                    ToolCallLog.tool_name == "create_order",
                    ToolCallLog.success.is_(True),
                    ToolCallLog.cancelled.is_(False),
                )
                .order_by(ToolCallLog.executed_at.desc())
                .all()
            )
            for prev_log in prior_create_logs:
                prev_res = prev_log.result or {}
                if prev_res.get("_idempotency_key") == idempotency_key and prev_res.get("order_number"):
                    existing_dup = order_service.get_order_by_id_or_none(db, str(prev_res["order_number"]))
                    if existing_dup is not None:
                        break
        if existing_dup is not None:
            logger.info(
                "[call=%s] create_order idempotent hit order=%s",
                call.id,
                existing_dup.order_id,
            )
            call.verification_status = "verified"
            call.order_id = existing_dup.order_id
            call.customer_name = existing_dup.customer_name
            call.resolution_status = "resolved"
            return {
                "success": True,
                "created": False,
                "already_created": True,
                "order_id": existing_dup.order_id,
                "order_number": existing_dup.order_id,
                "id": existing_dup.id,
                "customer_name": existing_dup.customer_name,
                "products": [p.model_dump(exclude={"id"}) for p in existing_dup.products],
                "total_amount": existing_dup.total_amount or existing_dup.amount_inr,
                "shipping_fee_inr": existing_dup.shipping_fee_inr,
                "payable_total_inr": (existing_dup.total_amount or existing_dup.amount_inr)
                + existing_dup.shipping_fee_inr,
                "payment_method": existing_dup.payment_method,
                "payment_status": existing_dup.payment_status,
                "order_status": existing_dup.order_status or existing_dup.status,
                "shipping_address": existing_dup.shipping_address,
                "created_at": (existing_dup.created_at or existing_dup.ordered_at).isoformat(),
                "_idempotency_key": idempotency_key,
                "message": f"Order {existing_dup.order_id} was already recorded in the database.",
            }

        try:
            payload = OrderCreateRequest(
                customer_name=customer_name,
                customer_phone=phone_digits[-10:] if len(phone_digits) == 10 else raw_phone,
                customer_email=customer_email,
                products=[
                    OrderItemIn(
                        product_name=i["product_name"],
                        quantity=i["quantity"],
                        unit_price=i["unit_price"],
                    )
                    for i in resolved_items
                ],
                payment_method=payment_method,
                payment_status="Pending",
                order_status="Pending",
                shipping_address=shipping_address,
                notes=notes,
            )
            created = order_service.create_order(
                db=db,
                payload=payload,
                actor="Your Ai Assistant",
                actor_role="aria",
                idempotency_key=idempotency_key,
            )
        except OrderValidationError as exc:
            return {
                "success": False,
                "created": False,
                "error_code": "ORDER_VALIDATION_FAILED",
                "message": str(exc),
            }

        call.verification_status = "verified"
        call.order_id = created.order_id
        call.customer_name = created.customer_name
        call.resolution_status = "resolved"

        logger.info(
            "[call=%s] create_order persisted order_number=%s total=%.2f",
            call.id,
            created.order_id,
            created.total_amount or created.amount_inr,
        )
        return {
            "success": True,
            "created": True,
            "already_created": False,
            "order_id": created.order_id,
            "order_number": created.order_id,
            "id": created.id,
            "customer_name": created.customer_name,
            "products": [p.model_dump(exclude={"id"}) for p in created.products],
            "total_amount": created.total_amount or created.amount_inr,
            "shipping_fee_inr": created.shipping_fee_inr,
            "payable_total_inr": (created.total_amount or created.amount_inr) + created.shipping_fee_inr,
            "payment_method": created.payment_method,
            "payment_status": created.payment_status,
            "order_status": created.order_status or created.status,
            "shipping_address": created.shipping_address,
            "created_at": (created.created_at or created.ordered_at).isoformat(),
            "_idempotency_key": idempotency_key,
            "message": (
                f"Order {created.order_id} has been placed and saved in the database "
                f"(status: {created.order_status or created.status}, total ₹{created.total_amount:.0f})."
            ),
        }

    @classmethod
    def _handle_get_order_details(
        cls, db: Session, call: Call, args: dict[str, Any]
    ) -> dict[str, Any]:
        raw_order_id = cls._extract_raw_order(args)
        normalized_order_id = order_service.normalize_order_id(raw_order_id)
        raw_phone = cls._extract_raw_phone(args)
        valid_last4 = order_service.normalize_phone_last_four(raw_phone)

        if not normalized_order_id or not valid_last4:
            if call.verification_status != "verified":
                call.verification_status = "failed"
            reason = (
                "missing_order_id"
                if not normalized_order_id
                else "missing_or_incomplete_phone"
            )
            logger.info(
                "[call=%s] get_order_details normalized_order_id=%r order_exists=unknown verified=False reason=%s",
                call.id,
                normalized_order_id,
                reason,
            )
            return {
                "verified": False,
                "success": False,
                "error_code": "MISSING_VERIFICATION_INPUT",
                "message": (
                    "Both a valid Order Number (e.g. ORD-103 or AURA-1025) and registered phone "
                    "(full 10 digits or last 4 digits) are required. Ask the customer to repeat what is missing."
                ),
            }

        try:
            order = order_service.verify_and_get_order(
                db, order_id=normalized_order_id, phone_last4=raw_phone
            )
        except OrderNotFoundError:
            if call.verification_status != "verified":
                call.verification_status = "failed"
            logger.info(
                "[call=%s] get_order_details normalized_order_id=%r order_exists=False verified=False reason=order_not_found",
                call.id,
                normalized_order_id,
            )
            return {
                "verified": False,
                "success": False,
                "error_code": "ORDER_NOT_FOUND",
                "message": (
                    f"No order matching '{normalized_order_id}' exists. "
                    "Ask the customer to repeat or double-check their Order Number without disclosing any data."
                ),
            }
        except OrderVerificationError:
            if call.verification_status != "verified":
                call.verification_status = "failed"
            logger.info(
                "[call=%s] get_order_details normalized_order_id=%r order_exists=True verified=False reason=phone_mismatch",
                call.id,
                normalized_order_id,
            )
            return {
                "verified": False,
                "success": False,
                "error_code": "VERIFICATION_FAILED",
                "message": (
                    "The phone digits did not match our record for this Order Number. "
                    "Ask the customer to repeat their registered phone number or last 4 digits without revealing any order details."
                ),
            }

        logger.info(
            "[call=%s] get_order_details normalized_order_id=%r order_exists=True verified=True",
            call.id,
            order.order_id,
        )

        call.verification_status = "verified"
        call.order_id = order.order_id
        if not call.customer_name:
            call.customer_name = order.customer_name
        if not call.customer_intent:
            call.customer_intent = "order_status"

        policy = PolicyEngine.evaluate_order(order)
        return {
            "verified": True,
            "success": True,
            "order_id": order.order_id,
            "order_number": order.order_id,
            "customer_name": order.customer_name,
            "product_name": order.product_name,
            "products": [p.model_dump(exclude={"id"}) for p in order.products],
            "amount_inr": order.amount_inr,
            "total_amount": order.total_amount or order.amount_inr,
            "shipping_fee_inr": order.shipping_fee_inr,
            "payment_method": order.payment_method,
            "payment_status": order.payment_status,
            "status": order.status,
            "order_status": order.order_status or order.status,
            "shipping_address": order.shipping_address,
            "courier_name": order.courier_name,
            "tracking_number": order.tracking_number,
            "delivery_notes": order.delivery_notes,
            "notes": order.notes,
            "delivered_at": order.delivered_at.isoformat() if order.delivered_at else None,
            "policy_summary": policy.model_dump(),
        }

    @classmethod
    def _handle_get_customer_orders(
        cls, db: Session, call: Call, args: dict[str, Any]
    ) -> dict[str, Any]:
        raw_phone = cls._extract_raw_phone(args)
        digits = order_service.normalize_phone_digits(raw_phone)
        if not digits or len(digits) < 10:
            if call.verification_status != "verified":
                call.verification_status = "failed"
            return {
                "verified": False,
                "success": False,
                "error_code": "FULL_PHONE_REQUIRED",
                "message": (
                    "For account privacy, please ask the customer for their full 10-digit registered phone number "
                    "to look up all of their orders."
                ),
            }

        matches = order_service.get_orders_by_phone(db, digits)
        if not matches:
            return {
                "verified": False,
                "success": False,
                "error_code": "NO_ORDERS_FOUND",
                "orders": [],
                "message": "No Aura Skincare orders were found for that phone number.",
            }

        call.verification_status = "verified"
        if not call.customer_name:
            call.customer_name = matches[0].customer_name
        if not call.order_id:
            call.order_id = matches[0].order_id
        if not call.customer_intent:
            call.customer_intent = "order_status"

        summaries = [
            {
                "order_number": o.order_id,
                "order_status": o.order_status or o.status,
                "payment_status": o.payment_status,
                "total_amount": o.total_amount or o.amount_inr,
                "product_name": o.product_name,
                "products": [p.model_dump(exclude={"id"}) for p in o.products],
                "tracking_number": o.tracking_number,
                "created_at": (o.created_at or o.ordered_at).isoformat(),
            }
            for o in matches
        ]
        return {
            "verified": True,
            "success": True,
            "customer_name": matches[0].customer_name,
            "order_count": len(summaries),
            "orders": summaries,
        }

    @classmethod
    def _handle_update_order_status(
        cls, db: Session, call: Call, args: dict[str, Any]
    ) -> dict[str, Any]:
        order, err = cls._verify_order_with_context(db, call, args)
        if err is not None or order is None:
            return err or {"success": False, "error_code": "VERIFICATION_FAILED"}

        call.verification_status = "verified"
        call.order_id = order.order_id

        new_status = str(args.get("new_status") or "").strip()
        customer_confirmed = bool(args.get("customer_confirmed", False))
        reason = str(args.get("reason") or "").strip() or None
        current_status = order.order_status or order.status

        if not PolicyEngine.is_valid_customer_transition(current_status, new_status):
            return {
                "success": False,
                "updated": False,
                "order_number": order.order_id,
                "current_status": current_status,
                "error_code": "STATUS_TRANSITION_NOT_ALLOWED",
                "message": (
                    f"Order {order.order_id} is currently '{current_status}' and cannot be moved to '{new_status}' "
                    "by voice self-service. Offer to transfer to a human manager if needed."
                ),
            }

        if not customer_confirmed:
            return {
                "success": False,
                "updated": False,
                "order_number": order.order_id,
                "current_status": current_status,
                "requested_status": new_status,
                "error_code": "CONFIRMATION_REQUIRED",
                "message": (
                    f"Confirm with the customer before changing order {order.order_id} from '{current_status}' "
                    f"to '{new_status}', then call update_order_status with customer_confirmed=true."
                ),
            }

        try:
            updated = order_service.update_order_status(
                db=db,
                order_ref=order.order_id,
                new_status=new_status,
                actor="Your Ai Assistant",
                actor_role="aria",
                notes=f"Updated by Your Ai Assistant: {reason}" if reason else None,
            )
        except OrderValidationError as exc:
            return {
                "success": False,
                "updated": False,
                "error_code": "STATUS_TRANSITION_NOT_ALLOWED",
                "message": str(exc),
            }

        call.resolution_status = "resolved"
        return {
            "success": True,
            "updated": True,
            "order_number": updated.order_id,
            "previous_status": current_status,
            "new_status": updated.order_status or updated.status,
            "message": f"Order {updated.order_id} status updated to '{updated.order_status or updated.status}'.",
        }

    @classmethod
    def _handle_cancel_order(
        cls, db: Session, call: Call, args: dict[str, Any]
    ) -> dict[str, Any]:
        call.customer_intent = "cancellation"

        order, err = cls._verify_order_with_context(db, call, args)
        if err is not None or order is None:
            if err and err.get("error_code") == "MISSING_VERIFICATION_INPUT":
                err["cancelled"] = False
                err["error_code"] = "VERIFICATION_REQUIRED"
            elif err:
                err["cancelled"] = False
            return err or {"success": False, "cancelled": False, "error_code": "VERIFICATION_FAILED"}

        call.verification_status = "verified"
        call.order_id = order.order_id
        current_status = order.order_status or order.status
        customer_confirmed = bool(args.get("customer_confirmed", False))
        reason = str(args.get("reason") or "").strip() or None

        if not PolicyEngine.can_cancel(current_status):
            logger.info(
                "[call=%s] cancel_order normalized_order_id=%r verified=True cancelled=False reason=status_%s",
                call.id,
                order.order_id,
                current_status,
            )
            return {
                "success": False,
                "cancelled": False,
                "order_id": order.order_id,
                "order_number": order.order_id,
                "current_status": current_status,
                "error_code": "CANCELLATION_NOT_ALLOWED",
                "message": (
                    f"Order {order.order_id} is currently '{current_status}'. "
                    "Aura Skincare policy allows cancellation ONLY before dispatch (Pending, Confirmed, or Processing)."
                ),
            }

        if not customer_confirmed:
            return {
                "success": False,
                "cancelled": False,
                "order_id": order.order_id,
                "order_number": order.order_id,
                "product_name": order.product_name,
                "amount_inr": order.amount_inr,
                "current_status": current_status,
                "error_code": "CONFIRMATION_REQUIRED",
                "message": (
                    f"Repeat the order details ({order.order_id}: {order.product_name}, ₹{order.amount_inr}) "
                    "and obtain explicit customer confirmation before calling cancel_order with customer_confirmed=true."
                ),
            }

        try:
            updated, previous_status = order_service.cancel_order(
                db=db,
                order_ref=order.order_id,
                actor="Your Ai Assistant",
                actor_role="aria",
                reason=reason,
            )
        except OrderValidationError as exc:
            return {
                "success": False,
                "cancelled": False,
                "error_code": "CANCELLATION_NOT_ALLOWED",
                "message": str(exc),
            }

        call.resolution_status = "resolved"
        db.commit()

        logger.info(
            "[call=%s] cancel_order normalized_order_id=%r verified=True cancelled=True",
            call.id,
            updated.order_id,
        )
        return {
            "success": True,
            "cancelled": True,
            "order_id": updated.order_id,
            "order_number": updated.order_id,
            "product_name": updated.product_name,
            "previous_status": previous_status,
            "new_status": updated.order_status or updated.status,
            "order_status": updated.order_status or updated.status,
            "cancelled_at": updated.cancelled_at.isoformat() if updated.cancelled_at else None,
            "cancellation_reason": updated.cancellation_reason or reason,
            "message": f"Order {updated.order_id} ({updated.product_name}) has been cancelled in the database.",
        }

    @classmethod
    def _handle_update_customer_information(
        cls, db: Session, call: Call, args: dict[str, Any]
    ) -> dict[str, Any]:
        # Guard against forbidden payment/price modification attempts
        forbidden_fields = {"payment_status", "total_amount", "amount_inr", "products"}
        attempted_forbidden = sorted(k for k in args if k in forbidden_fields and args[k] is not None)
        if attempted_forbidden:
            return {
                "success": False,
                "updated": False,
                "error_code": "FORBIDDEN_FIELD_MODIFICATION",
                "message": (
                    f"Cannot modify {', '.join(attempted_forbidden)} through customer support. "
                    "Payment status and order totals require an authorized payment-system event or manager review."
                ),
            }

        order, err = cls._verify_order_with_context(db, call, args)
        if err is not None or order is None:
            return err or {"success": False, "updated": False, "error_code": "VERIFICATION_FAILED"}

        call.verification_status = "verified"
        call.order_id = order.order_id
        current_status = order.order_status or order.status

        if not PolicyEngine.can_modify_customer_info(current_status):
            return {
                "success": False,
                "updated": False,
                "order_number": order.order_id,
                "current_status": current_status,
                "error_code": "MODIFICATION_NOT_ALLOWED_AFTER_DISPATCH",
                "message": (
                    f"Order {order.order_id} is '{current_status}'. Delivery and customer information cannot be "
                    "changed after the order has shipped. Offer human manager assistance if urgent."
                ),
            }

        if not bool(args.get("customer_confirmed", False)):
            return {
                "success": False,
                "updated": False,
                "order_number": order.order_id,
                "error_code": "CONFIRMATION_REQUIRED",
                "message": (
                    f"Repeat the requested update for order {order.order_id} and get explicit customer confirmation "
                    "before calling update_customer_information with customer_confirmed=true."
                ),
            }

        try:
            updated = order_service.update_customer_information(
                db=db,
                order_ref=order.order_id,
                actor="Your Ai Assistant",
                actor_role="aria",
                shipping_address=args.get("shipping_address"),
                customer_email=args.get("customer_email"),
                notes=args.get("notes"),
                new_customer_phone=args.get("new_customer_phone"),
            )
        except OrderValidationError as exc:
            return {
                "success": False,
                "updated": False,
                "error_code": "INVALID_UPDATE_INPUT",
                "message": str(exc),
            }

        call.resolution_status = "resolved"
        return {
            "success": True,
            "updated": True,
            "order_number": updated.order_id,
            "shipping_address": updated.shipping_address,
            "customer_email": updated.customer_email,
            "notes": updated.notes,
            "message": f"Customer information for order {updated.order_id} has been updated.",
        }

    @classmethod
    def _handle_transfer_to_human(
        cls, db: Session, call: Call, args: dict[str, Any]
    ) -> dict[str, Any]:
        reason = str(args.get("reason") or "Customer escalation requested").strip()
        summary = str(args.get("conversation_summary") or "").strip()
        arg_name = str(args.get("customer_name") or "").strip() or None
        raw_order = cls._extract_raw_order(args)
        arg_order = order_service.normalize_order_id(raw_order) if raw_order else None

        verified_order = call.order_id if call.verification_status == "verified" else None
        customer_name = call.customer_name or arg_name

        handoff_payload = {
            "customer_name": customer_name or "Unverified / Not provided",
            "verified_order": verified_order or (f"{arg_order} (unverified)" if arg_order else "None"),
            "reason": reason,
            "conversation_summary": summary or "Customer requested specialist assistance.",
        }

        call.human_handoff = True
        call.status = "pending_handoff"
        call.outcome = "handoff_required"
        call.resolution_status = "escalated"
        call.handoff_reason = reason
        call.handoff_details = handoff_payload
        if summary:
            call.summary = summary
        if not call.customer_intent:
            call.customer_intent = "human_handoff"

        return {
            "success": True,
            "transferred": True,
            "handoff": handoff_payload,
            "message": "The call has been queued for a human Aura Skincare support specialist.",
        }

    @classmethod
    def _handle_request_manager_handoff(
        cls, db: Session, call: Call, args: dict[str, Any]
    ) -> dict[str, Any]:
        reason = str(args.get("reason") or "").strip()
        issue_summary = str(args.get("customer_issue_summary") or "").strip()
        raw_order = str(args.get("order_number") or "").strip()
        order_number = (
            order_service.normalize_order_id(raw_order)
            if raw_order
            else (call.order_id if call.verification_status == "verified" else None)
        )
        customer_consent = bool(args.get("customer_consent", False))
        passed_session_id = str(args.get("call_session_id") or "").strip()

        logger.info(
            "[handoff call=%s] stage=handoff_tool_invoked passed_session=%s order_number=%s consent=%s",
            call.id,
            passed_session_id or "-",
            order_number or "-",
            customer_consent,
        )

        # 1. Explicit customer consent check
        if not customer_consent:
            logger.info("[handoff call=%s] stage=consent_rejected", call.id)
            return {
                "success": False,
                "escalated": False,
                "call_initiated": False,
                "error_code": "CONSENT_REQUIRED",
                "message": (
                    "Explicit customer consent is required before calling a manager. Ask: "
                    "\"I'm sorry I couldn't resolve this completely. Would you like me to connect you with our manager for further assistance?\""
                ),
            }

        logger.info("[handoff call=%s] stage=consent_received customer_consent=True", call.id)

        # 2. Validate active call session & reject arbitrary/inactive session IDs
        if call.ended_at is not None or call.status not in ("active", "pending_handoff"):
            return {
                "success": False,
                "escalated": False,
                "call_initiated": False,
                "error_code": "INVALID_CALL_SESSION",
                "message": "Handoff rejected: call session is no longer active.",
            }
        if passed_session_id and passed_session_id != call.id:
            return {
                "success": False,
                "escalated": False,
                "call_initiated": False,
                "error_code": "INVALID_CALL_SESSION",
                "message": "Handoff rejected: call_session_id does not match the active session.",
            }

        if not reason or not issue_summary:
            return {
                "success": False,
                "escalated": False,
                "call_initiated": False,
                "error_code": "MISSING_ESCALATION_DETAILS",
                "message": "Both escalation reason and customer issue summary are required.",
            }

        # 3. Manager phone comes strictly from backend settings (never from LLM args)
        voice_settings = settings_service.get_voice_settings(db)
        if not voice_settings.handoff_enabled:
            return {
                "success": False,
                "escalated": False,
                "call_initiated": False,
                "error_code": "HANDOFF_DISABLED",
                "message": "Human manager handoff is currently disabled by operations.",
            }
        manager_phone = voice_settings.manager_phone
        logger.info(
            "[handoff call=%s] stage=manager_phone_resolved masked=****%s",
            call.id,
            manager_phone[-4:] if len(manager_phone) >= 4 else "****",
        )

        # 4. Fetch verified customer phone if linked to a verified order
        customer_phone: str | None = None
        if call.verification_status == "verified" and (order_number or call.order_id):
            linked = order_service.get_order_by_id_or_none(db, order_number or call.order_id or "")
            if linked:
                customer_phone = linked.customer_phone
                order_number = linked.order_id
                if not call.customer_name:
                    call.customer_name = linked.customer_name

        # 5. Create escalation record with duplicate-session guard
        try:
            escalation = escalation_service.create_escalation(
                db,
                customer_name=call.customer_name,
                customer_phone=customer_phone,
                order_number=order_number,
                issue_summary=issue_summary,
                escalation_reason=reason,
                customer_consent=True,
                manager_phone=manager_phone,
                call_session_id=call.id,
                status="Pending",
            )
        except DuplicateEscalationError as dup_exc:
            return {
                "success": False,
                "escalated": True,
                "duplicate_prevented": True,
                "escalation_id": dup_exc.existing.id,
                "status": dup_exc.existing.status,
                "error_code": "DUPLICATE_HANDOFF_BLOCKED",
                "message": (
                    f"An escalation ({dup_exc.existing.id}, status={dup_exc.existing.status}) is already in progress "
                    "for this call session. Do not place another call."
                ),
            }

        handoff_payload = {
            "escalation_id": escalation.id,
            "customer_name": call.customer_name or "Unverified / Not provided",
            "verified_order": order_number or "None",
            "reason": reason,
            "conversation_summary": issue_summary,
        }
        call.human_handoff = True
        call.status = "pending_handoff"
        call.outcome = "handoff_required"
        call.resolution_status = "escalated"
        call.handoff_reason = reason
        call.handoff_details = handoff_payload
        call.customer_intent = call.customer_intent or "human_handoff"
        db.commit()

        # 6. Place real outbound telephony call via backend Twilio integration
        call_result = telephony_service.initiate_manager_outbound_call_sync(
            escalation_id=escalation.id,
            manager_phone=manager_phone,
        )

        if call_result.initiated:
            updated_esc = escalation_service.update_escalation(
                db,
                escalation.id,
                status="Calling",
                telephony_call_sid=call_result.call_sid,
                call_outcome=call_result.outcome,
            )
            logger.info(
                "[handoff call=%s escalation=%s] stage=final_handoff_status status=%s outcome=%s call_sid=%s",
                call.id,
                updated_esc.id,
                updated_esc.status,
                updated_esc.call_outcome,
                updated_esc.telephony_call_sid,
            )
            return {
                "success": True,
                "escalated": True,
                "call_initiated": True,
                "escalation_id": updated_esc.id,
                "status": updated_esc.status,
                "telephony_call_sid": updated_esc.telephony_call_sid,
                "handoff": handoff_payload,
                "message": (
                    "Outbound call to manager is now ringing. Keep the customer on the line and tell them "
                    "you are connecting them to our manager now—wait for the manager to answer."
                ),
            }

        # Honest fallback when Twilio isn't configured or call placement fails
        updated_esc = escalation_service.update_escalation(
            db,
            escalation.id,
            status="Failed",
            call_outcome=call_result.outcome,
        )
        logger.warning(
            "[handoff call=%s escalation=%s] stage=final_handoff_status status=%s outcome=%s twilio_code=%s",
            call.id,
            updated_esc.id,
            updated_esc.status,
            updated_esc.call_outcome,
            call_result.twilio_error_code or "-",
        )
        return {
            "success": False,
            "escalated": True,
            "call_initiated": False,
            "escalation_id": updated_esc.id,
            "status": updated_esc.status,
            "error_code": "MANAGER_UNAVAILABLE",
            "twilio_error_code": call_result.twilio_error_code,
            "call_outcome": call_result.outcome,
            "reason": call_result.detail,
            "handoff": handoff_payload,
            "message": (
                "The live manager call could not connect. Do NOT claim the manager answered. "
                'Say politely: "I\'m sorry, our manager is unavailable right now. '
                'I can record your request so our team can contact you."'
            ),
        }
