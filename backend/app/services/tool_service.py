import logging
from typing import Any
from google.genai import types
from sqlalchemy.orm import Session

from app.models.call import Call, ToolCallLog
from app.services import order_service
from app.services.order_service import OrderNotFoundError, OrderVerificationError
from app.services.policy_engine import PolicyEngine

logger = logging.getLogger("aria.tools")

_PHONE_ARG_ALIASES = (
    "phone_last_four",
    "phone_last4",
    "last_4_phone_digits",
    "last_4_phone",
    "phone_last_4",
    "phone_number",
    "phone",
)


class ToolCallingService:
    """Server-side validated tool execution for Aria's Gemini Live conversations."""

    @staticmethod
    def get_gemini_tools() -> list[types.Tool]:
        declarations = [
            types.FunctionDeclaration(
                name="get_order_details",
                description=(
                    "Verify a customer's Order ID and last four phone digits against the Aura Skincare database. "
                    "Call this ONLY after collecting BOTH order_id and phone_last_four from the customer. "
                    "Never disclose order information before this returns verified=true."
                ),
                parameters=types.Schema(
                    type=types.Type.OBJECT,
                    properties={
                        "order_id": types.Schema(
                            type=types.Type.STRING,
                            description="The Aura Skincare Order ID, e.g. ORD-103.",
                        ),
                        "phone_last_four": types.Schema(
                            type=types.Type.STRING,
                            description="The last four digits of the customer's phone number, e.g. 1177.",
                        ),
                    },
                    required=["order_id", "phone_last_four"],
                ),
            ),
            types.FunctionDeclaration(
                name="cancel_order",
                description=(
                    "Cancel an Aura Skincare order. Only allowed for Processing orders after repeating "
                    "order details and receiving explicit customer confirmation."
                ),
                parameters=types.Schema(
                    type=types.Type.OBJECT,
                    properties={
                        "order_id": types.Schema(
                            type=types.Type.STRING,
                            description="Verified Order ID, e.g. ORD-103.",
                        ),
                        "phone_last_four": types.Schema(
                            type=types.Type.STRING,
                            description="Verified last four phone digits, e.g. 1177.",
                        ),
                        "customer_confirmed": types.Schema(
                            type=types.Type.BOOLEAN,
                            description="True ONLY after the customer explicitly confirmed cancelling after hearing order details.",
                        ),
                    },
                    required=["order_id", "phone_last_four", "customer_confirmed"],
                ),
            ),
            types.FunctionDeclaration(
                name="transfer_to_human",
                description=(
                    "Escalate the conversation to a human support specialist for damaged/defective items, "
                    "explicit human requests, or unsupported policy questions."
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
                        "order_id": types.Schema(
                            type=types.Type.STRING,
                            description="Verified Order ID if applicable.",
                        ),
                    },
                    required=["reason", "conversation_summary"],
                ),
            ),
        ]
        return [types.Tool(function_declarations=declarations)]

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
        for k, v in args.items():
            if k in _PHONE_ARG_ALIASES:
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

        if tool_name == "get_order_details":
            result = cls._handle_get_order_details(db, call, args)
        elif tool_name == "cancel_order":
            result = cls._handle_cancel_order(db, call, args)
        elif tool_name == "transfer_to_human":
            result = cls._handle_transfer_to_human(db, call, args)
        else:
            result = {"success": False, "error": f"Unknown tool '{tool_name}'."}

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
    def _handle_get_order_details(
        cls, db: Session, call: Call, args: dict[str, Any]
    ) -> dict[str, Any]:
        raw_order_id = str(args.get("order_id") or "").strip()
        normalized_order_id = order_service.normalize_order_id(raw_order_id)
        raw_phone = cls._extract_raw_phone(args)
        valid_last4 = order_service.normalize_phone_last_four(raw_phone)

        if not normalized_order_id or not valid_last4:
            if call.verification_status != "verified":
                call.verification_status = "failed"
            reason = (
                "missing_order_id"
                if not normalized_order_id
                else "missing_or_incomplete_phone_last_four"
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
                    "Both a valid Order ID (e.g. ORD-103) and all 4 final digits of the phone number "
                    "are required. Ask the customer to repeat the missing or unclear information."
                ),
            }

        try:
            order = order_service.get_order_by_id(db, normalized_order_id)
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
                    "Ask the customer to repeat or double-check their Order ID without disclosing any data."
                ),
            }

        try:
            order = order_service.verify_and_get_order(db, order_id=normalized_order_id, phone_last4=valid_last4)
        except OrderVerificationError:
            if call.verification_status != "verified":
                call.verification_status = "failed"
            logger.info(
                "[call=%s] get_order_details normalized_order_id=%r order_exists=True verified=False reason=phone_last_four_mismatch",
                call.id,
                normalized_order_id,
            )
            return {
                "verified": False,
                "success": False,
                "error_code": "VERIFICATION_FAILED",
                "message": (
                    "The last four phone digits did not match our record for this Order ID. "
                    "Ask the customer to repeat the last four digits without revealing any order details."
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
            "customer_name": order.customer_name,
            "product_name": order.product_name,
            "amount_inr": order.amount_inr,
            "shipping_fee_inr": order.shipping_fee_inr,
            "payment_method": order.payment_method,
            "status": order.status,
            "courier_name": order.courier_name,
            "tracking_number": order.tracking_number,
            "delivery_notes": order.delivery_notes,
            "delivered_at": order.delivered_at.isoformat() if order.delivered_at else None,
            "policy_summary": policy.model_dump(),
        }

    @classmethod
    def _handle_cancel_order(
        cls, db: Session, call: Call, args: dict[str, Any]
    ) -> dict[str, Any]:
        raw_order_id = str(args.get("order_id") or "").strip()
        normalized_order_id = order_service.normalize_order_id(raw_order_id)
        raw_phone = cls._extract_raw_phone(args)
        valid_last4 = order_service.normalize_phone_last_four(raw_phone)
        customer_confirmed = bool(args.get("customer_confirmed", False))

        call.customer_intent = "cancellation"

        if not normalized_order_id or not valid_last4:
            logger.info(
                "[call=%s] cancel_order normalized_order_id=%r verified=False reason=missing_verification_input",
                call.id,
                normalized_order_id,
            )
            return {
                "success": False,
                "cancelled": False,
                "error_code": "VERIFICATION_REQUIRED",
                "message": "Both Order ID and all 4 final phone digits are required to cancel an order.",
            }

        try:
            order = order_service.verify_and_get_order(db, order_id=normalized_order_id, phone_last4=valid_last4)
        except OrderNotFoundError:
            logger.info(
                "[call=%s] cancel_order normalized_order_id=%r order_exists=False verified=False reason=order_not_found",
                call.id,
                normalized_order_id,
            )
            return {
                "success": False,
                "cancelled": False,
                "error_code": "ORDER_NOT_FOUND",
                "message": f"Order '{normalized_order_id}' was not found.",
            }
        except OrderVerificationError:
            logger.info(
                "[call=%s] cancel_order normalized_order_id=%r order_exists=True verified=False reason=phone_last_four_mismatch",
                call.id,
                normalized_order_id,
            )
            return {
                "success": False,
                "cancelled": False,
                "error_code": "VERIFICATION_FAILED",
                "message": "Phone verification digits do not match this order.",
            }

        call.verification_status = "verified"
        call.order_id = order.order_id

        if not PolicyEngine.can_cancel(order.status):
            logger.info(
                "[call=%s] cancel_order normalized_order_id=%r verified=True cancelled=False reason=status_%s",
                call.id,
                order.order_id,
                order.status,
            )
            return {
                "success": False,
                "cancelled": False,
                "order_id": order.order_id,
                "current_status": order.status,
                "error_code": "CANCELLATION_NOT_ALLOWED",
                "message": (
                    f"Order {order.order_id} is currently '{order.status}'. "
                    "Aura Skincare policy allows cancellation ONLY when the order status is Processing."
                ),
            }

        if not customer_confirmed:
            return {
                "success": False,
                "cancelled": False,
                "order_id": order.order_id,
                "product_name": order.product_name,
                "amount_inr": order.amount_inr,
                "current_status": order.status,
                "error_code": "CONFIRMATION_REQUIRED",
                "message": (
                    f"Repeat the order details ({order.order_id}: {order.product_name}, ₹{order.amount_inr}) "
                    "and obtain explicit customer confirmation before calling cancel_order with customer_confirmed=true."
                ),
            }

        previous_status = order.status
        order.status = "Cancelled"
        call.resolution_status = "resolved"
        db.commit()
        db.refresh(order)

        logger.info(
            "[call=%s] cancel_order normalized_order_id=%r verified=True cancelled=True",
            call.id,
            order.order_id,
        )
        return {
            "success": True,
            "cancelled": True,
            "order_id": order.order_id,
            "product_name": order.product_name,
            "previous_status": previous_status,
            "new_status": order.status,
            "message": f"Order {order.order_id} ({order.product_name}) has been cancelled.",
        }

    @classmethod
    def _handle_transfer_to_human(
        cls, db: Session, call: Call, args: dict[str, Any]
    ) -> dict[str, Any]:
        reason = str(args.get("reason") or "Customer escalation requested").strip()
        summary = str(args.get("conversation_summary") or "").strip()
        arg_name = str(args.get("customer_name") or "").strip() or None
        raw_order = str(args.get("order_id") or "").strip()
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
