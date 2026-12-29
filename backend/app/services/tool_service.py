import logging
import re
from typing import Any
from google.genai import types
from sqlalchemy.orm import Session

from app.models.call import Call, ToolCallLog
from app.services import order_service
from app.services.order_service import OrderNotFoundError, OrderVerificationError
from app.services.policy_engine import PolicyEngine

logger = logging.getLogger("aria.tools")


class ToolCallingService:
    """Server-side validated tool execution for Aria's Gemini Live conversations."""

    @staticmethod
    def get_gemini_tools() -> list[types.Tool]:
        declarations = [
            types.FunctionDeclaration(
                name="get_order_details",
                description=(
                    "Verify a customer's order ID and last 4 phone digits against the database. "
                    "MUST be called before revealing any order status, product, amount, or courier details."
                ),
                parameters_json_schema={
                    "type": "object",
                    "properties": {
                        "order_id": {
                            "type": "string",
                            "description": "The Aura Skincare order ID, e.g. ORD-101.",
                        },
                        "phone_last4": {
                            "type": "string",
                            "description": "Exact 4-digit phone verification suffix provided by the customer.",
                        },
                    },
                    "required": ["order_id", "phone_last4"],
                },
            ),
            types.FunctionDeclaration(
                name="cancel_order",
                description=(
                    "Cancel an Aura Skincare order. Only allowed for Processing orders after repeating "
                    "order details and receiving explicit customer confirmation."
                ),
                parameters_json_schema={
                    "type": "object",
                    "properties": {
                        "order_id": {
                            "type": "string",
                            "description": "Verified order ID, e.g. ORD-103.",
                        },
                        "phone_last4": {
                            "type": "string",
                            "description": "Verified 4-digit phone suffix.",
                        },
                        "customer_confirmed": {
                            "type": "boolean",
                            "description": "True ONLY after the customer explicitly confirmed cancelling after hearing order details.",
                        },
                    },
                    "required": ["order_id", "phone_last4", "customer_confirmed"],
                },
            ),
            types.FunctionDeclaration(
                name="transfer_to_human",
                description=(
                    "Escalate the conversation to a human support specialist for damaged/defective items, "
                    "explicit human requests, or unsupported policy questions."
                ),
                parameters_json_schema={
                    "type": "object",
                    "properties": {
                        "reason": {
                            "type": "string",
                            "description": "Clear reason for human escalation.",
                        },
                        "conversation_summary": {
                            "type": "string",
                            "description": "Brief factual summary of what the customer asked and what was checked.",
                        },
                        "customer_name": {
                            "type": "string",
                            "description": "Customer name if known.",
                        },
                        "order_id": {
                            "type": "string",
                            "description": "Verified order ID if applicable.",
                        },
                    },
                    "required": ["reason", "conversation_summary"],
                },
            ),
        ]
        return [types.Tool(function_declarations=declarations)]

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
            arguments=args,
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

    @staticmethod
    def _validate_last4(phone_last4: str) -> str | None:
        cleaned = re.sub(r"\D", "", (phone_last4 or "").strip())
        return cleaned if len(cleaned) == 4 else None

    @classmethod
    def _handle_get_order_details(
        cls, db: Session, call: Call, args: dict[str, Any]
    ) -> dict[str, Any]:
        raw_order_id = str(args.get("order_id") or "").strip()
        raw_last4 = str(args.get("phone_last4") or "").strip()
        valid_last4 = cls._validate_last4(raw_last4)

        if not raw_order_id or not valid_last4:
            if call.verification_status != "verified":
                call.verification_status = "failed"
            return {
                "verified": False,
                "success": False,
                "error_code": "MISSING_VERIFICATION_INPUT",
                "message": "Both a valid Order ID and the 4-digit phone suffix are required before disclosing any order details.",
            }

        try:
            order = order_service.verify_and_get_order(db, order_id=raw_order_id, phone_last4=valid_last4)
        except OrderNotFoundError:
            if call.verification_status != "verified":
                call.verification_status = "failed"
            return {
                "verified": False,
                "success": False,
                "error_code": "ORDER_NOT_FOUND",
                "message": f"No order matching '{raw_order_id.upper()}' was found. Ask the customer to recheck the Order ID.",
            }
        except OrderVerificationError:
            if call.verification_status != "verified":
                call.verification_status = "failed"
            return {
                "verified": False,
                "success": False,
                "error_code": "VERIFICATION_FAILED",
                "message": "The 4-digit phone verification did not match. Ask the customer again without revealing any order details.",
            }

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
        raw_last4 = str(args.get("phone_last4") or "").strip()
        customer_confirmed = bool(args.get("customer_confirmed", False))
        valid_last4 = cls._validate_last4(raw_last4)

        call.customer_intent = "cancellation"

        if not raw_order_id or not valid_last4:
            return {
                "success": False,
                "cancelled": False,
                "error_code": "VERIFICATION_REQUIRED",
                "message": "Order ID and 4-digit phone verification are required to cancel an order.",
            }

        try:
            order = order_service.verify_and_get_order(db, order_id=raw_order_id, phone_last4=valid_last4)
        except (OrderNotFoundError, OrderVerificationError) as exc:
            return {
                "success": False,
                "cancelled": False,
                "error_code": "VERIFICATION_FAILED",
                "message": str(exc),
            }

        call.verification_status = "verified"
        call.order_id = order.order_id

        if not PolicyEngine.can_cancel(order.status):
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
        arg_order = str(args.get("order_id") or "").strip().upper() or None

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
