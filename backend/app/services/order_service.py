from __future__ import annotations

from datetime import datetime, timezone
import random
import re
from typing import Any
import uuid
from sqlalchemy import or_
from sqlalchemy.orm import Session

from app.models.order import Order, OrderAuditLog, OrderItem
from app.schemas.order import (
    OrderAuditLogOut,
    OrderCreateRequest,
    OrderStatsOut,
    OrderUpdateRequest,
    OrderOut,
)
from app.services import supabase_service
from app.services.policy_engine import PolicyEngine


class OrderNotFoundError(Exception):
    """Raised when an order cannot be located."""


class OrderVerificationError(Exception):
    """Raised when order verification (phone / last 4 digits) fails."""


class OrderValidationError(Exception):
    """Raised when an order operation violates business rules or input validation."""


_WORD_TO_DIGIT: dict[str, str] = {
    "ZERO": "0",
    "OH": "0",
    "ONE": "1",
    "TWO": "2",
    "THREE": "3",
    "FOUR": "4",
    "FIVE": "5",
    "SIX": "6",
    "SEVEN": "7",
    "EIGHT": "8",
    "NINE": "9",
}


def _tokens_to_digits(tokens: list[str], map_letter_o: bool = True) -> str:
    """Convert spoken digit words, 'double/triple', and numeric tokens into raw digit characters."""
    out: list[str] = []
    multiplier = 1

    for tok in tokens:
        clean = re.sub(r"[^A-Z0-9]", "", tok.upper())
        if not clean:
            continue
        if clean == "DOUBLE":
            multiplier = 2
            continue
        if clean == "TRIPLE":
            multiplier = 3
            continue

        if clean in _WORD_TO_DIGIT:
            out.append(_WORD_TO_DIGIT[clean] * multiplier)
            multiplier = 1
            continue

        if map_letter_o and clean == "O":
            out.append("0" * multiplier)
            multiplier = 1
            continue

        replaced = clean.replace("O", "0") if map_letter_o else clean
        digits_only = re.sub(r"\D", "", replaced)
        if digits_only:
            out.append(digits_only * multiplier if len(digits_only) == 1 else digits_only)
            multiplier = 1

    return "".join(out)


def normalize_order_id(order_id: str) -> str:
    """Normalize typed or spoken Order IDs (e.g. 'ORD-101', 'AURA1025', 'O R D one zero one')."""
    raw = (order_id or "").strip().upper()
    if not raw:
        return ""

    spaced = re.sub(r"[-_]+", " ", raw)
    tokens = [t for t in spaced.split() if t]

    # Collapse spoken "A U R A ..." or "AURA ..."
    if len(tokens) >= 4 and tokens[0] == "A" and tokens[1] == "U" and tokens[2] == "R" and tokens[3] == "A":
        digits = _tokens_to_digits(tokens[4:], map_letter_o=True)
        return f"AURA-{digits}" if digits else "AURA"
    if tokens and tokens[0] == "AURA":
        digits = _tokens_to_digits(tokens[1:], map_letter_o=True)
        if digits:
            return f"AURA-{digits}"

    # Collapse spoken prefix letters: "O R D ..." or "0 R D ..." or "ORDER ..."
    if len(tokens) >= 3 and tokens[0] in ("O", "0") and tokens[1] == "R" and tokens[2] == "D":
        rest_tokens = tokens[3:]
        prefix = "ORD"
    elif tokens and tokens[0] in ("ORD", "ORDER", "0RD"):
        rest_tokens = tokens[1:]
        prefix = "ORD"
    else:
        compact = re.sub(r"[\s\-_]+", "", raw)
        m_aura = re.match(r"^AURA(.+)$", compact)
        if m_aura:
            digits = _tokens_to_digits([m_aura.group(1)], map_letter_o=True)
            if digits:
                return f"AURA-{digits}"
            return f"AURA-{re.sub(r'[^A-Z0-9]', '', m_aura.group(1))}"

        m_ord = re.match(r"^(?:ORD|ORDER|0RD)(.+)$", compact)
        if m_ord:
            rest_tokens = [m_ord.group(1)]
            prefix = "ORD"
        else:
            rest_tokens = tokens
            prefix = None

    if prefix == "ORD":
        digits = _tokens_to_digits(rest_tokens, map_letter_o=True)
        if digits:
            return f"ORD-{digits}"
        compact_rest = re.sub(r"[^A-Z0-9]", "", "".join(rest_tokens))
        return f"ORD-{compact_rest}" if compact_rest else "ORD"

    digits = _tokens_to_digits(rest_tokens, map_letter_o=False)
    if digits and len(digits) == 3 and all(
        t.isdigit() or t.upper() in _WORD_TO_DIGIT or t.upper() in ("DOUBLE", "TRIPLE")
        for t in rest_tokens
    ):
        return f"ORD-{digits}"

    return re.sub(r"[\s_]+", "-", raw)


def normalize_phone_digits(phone_input: str) -> str | None:
    """Normalize spoken or numeric phone input into raw digits without guessing missing digits."""
    raw = (phone_input or "").strip()
    if not raw:
        return None
    tokens = re.split(r"[\s\-_.,/]+", raw)
    digits = _tokens_to_digits(tokens, map_letter_o=True)
    return digits or None


def normalize_phone_last_four(phone_input: str) -> str | None:
    """Normalize spoken or numeric phone input and extract the final 4 digits without guessing."""
    digits = normalize_phone_digits(phone_input)
    if not digits or len(digits) < 4:
        return None
    return digits[-4:]


def phone_matches_order(order: OrderOut, phone_input: str) -> bool:
    """Verify phone match strictly: trailing 10 digits when full phone is provided, or last 4 digits."""
    provided = normalize_phone_digits(phone_input)
    if not provided or len(provided) < 4:
        return False

    stored = re.sub(r"\D", "", order.customer_phone or "")
    if len(provided) >= 7 and len(stored) >= 7:
        return provided[-10:] == stored[-10:]
    return provided[-4:] == order.phone_last4


def _sqlite_order_to_out(db: Session, order: Order) -> OrderOut:
    items = (
        db.query(OrderItem)
        .filter(OrderItem.order_id == order.order_id)
        .order_by(OrderItem.created_at.asc())
        .all()
    )
    if items:
        products = [
            {"id": it.id, "product_name": it.product_name, "quantity": it.quantity, "unit_price": it.unit_price}
            for it in items
        ]
    elif order.products_json:
        products = [
            {
                "id": None,
                "product_name": str(p.get("product_name") or order.product_name),
                "quantity": int(p.get("quantity") or 1),
                "unit_price": float(p.get("unit_price") or order.amount_inr),
            }
            for p in order.products_json
        ]
    else:
        products = [
            {
                "id": None,
                "product_name": order.product_name,
                "quantity": 1,
                "unit_price": float(order.amount_inr),
            }
        ]

    total = float(order.total_amount if order.total_amount else order.amount_inr)
    return OrderOut(
        id=order.id or order.order_id,
        order_id=order.order_id,
        order_number=order.order_id,
        customer_name=order.customer_name,
        customer_phone=order.customer_phone or f"****{order.phone_last4}",
        phone_last4=order.phone_last4,
        customer_email=order.customer_email,
        product_name=order.product_name,
        products=products,
        amount_inr=order.amount_inr,
        total_amount=total,
        shipping_fee_inr=order.shipping_fee_inr,
        shipping_fee=float(order.shipping_fee_inr),
        payment_method=order.payment_method,
        payment_status=order.payment_status or "Pending",
        status=order.status,
        order_status=order.status,
        shipping_address=order.shipping_address or "",
        courier_name=order.courier_name,
        tracking_number=order.tracking_number,
        delivery_notes=order.delivery_notes,
        notes=order.delivery_notes,
        ordered_at=order.ordered_at,
        created_at=order.ordered_at,
        delivered_at=order.delivered_at,
        cancelled_at=order.cancelled_at,
        cancellation_reason=order.cancellation_reason,
        idempotency_key=order.idempotency_key,
        updated_at=order.updated_at,
    )


def list_orders(
    db: Session,
    status: str | None = None,
    payment_status: str | None = None,
    search: str | None = None,
) -> list[OrderOut]:
    if supabase_service.is_enabled():
        rows = supabase_service.list_orders(
            order_status=status,
            payment_status=payment_status,
            search=search,
        )
        return [OrderOut.model_validate(r) for r in rows]

    query = db.query(Order)
    if status and status.strip().lower() != "all":
        query = query.filter(Order.status == status.strip())
    if payment_status and payment_status.strip().lower() != "all":
        query = query.filter(Order.payment_status == payment_status.strip())
    if search and search.strip():
        term = f"%{search.strip()}%"
        query = query.filter(
            or_(
                Order.order_id.ilike(term),
                Order.customer_name.ilike(term),
                Order.product_name.ilike(term),
                Order.phone_last4.ilike(term),
                Order.customer_phone.ilike(term),
                Order.tracking_number.ilike(term),
            )
        )
    orders = query.order_by(Order.ordered_at.desc(), Order.order_id.asc()).all()
    return [_sqlite_order_to_out(db, o) for o in orders]


def get_order_by_id(db: Session, order_id: str) -> OrderOut:
    normalized = normalize_order_id(order_id)
    if not normalized:
        raise OrderNotFoundError("Order ID is missing.")

    if supabase_service.is_enabled():
        row = supabase_service.get_order_by_number(normalized)
        if row is None:
            raise OrderNotFoundError(f"Order '{normalized}' was not found.")
        return OrderOut.model_validate(row)

    order = db.query(Order).filter(Order.order_id == normalized).first()
    if order is None:
        compact = normalized.replace("-", "")
        if compact != normalized:
            order = db.query(Order).filter(Order.order_id == compact).first()
    if order is None:
        raise OrderNotFoundError(f"Order '{normalized}' was not found.")
    return _sqlite_order_to_out(db, order)


def get_order_by_id_or_none(db: Session, order_id: str) -> OrderOut | None:
    try:
        return get_order_by_id(db, order_id)
    except OrderNotFoundError:
        return None


def get_orders_by_phone(db: Session, phone_input: str) -> list[OrderOut]:
    digits = normalize_phone_digits(phone_input)
    if not digits or len(digits) < 4:
        return []

    if supabase_service.is_enabled():
        rows = supabase_service.get_orders_by_phone(digits)
        return [OrderOut.model_validate(r) for r in rows]

    last4 = digits[-4:]
    candidates = db.query(Order).filter(Order.phone_last4 == last4).order_by(Order.ordered_at.desc()).all()
    outs = [_sqlite_order_to_out(db, o) for o in candidates]
    if len(digits) >= 7:
        return [o for o in outs if phone_matches_order(o, digits)]
    return outs


def verify_and_get_order(db: Session, order_id: str, phone_last4: str) -> OrderOut:
    order = get_order_by_id(db, order_id)
    if not phone_matches_order(order, phone_last4):
        raise OrderVerificationError("Phone verification digits do not match this order.")
    return order


def get_order_stats(db: Session) -> OrderStatsOut:
    orders = list_orders(db)
    counts = {
        "Pending": 0,
        "Confirmed": 0,
        "Processing": 0,
        "Shipped": 0,
        "Out for Delivery": 0,
        "Delivered": 0,
        "Cancelled": 0,
    }
    for o in orders:
        st = o.order_status or o.status
        if st in counts:
            counts[st] += 1
    return OrderStatsOut(
        total_orders=len(orders),
        pending_orders=counts["Pending"],
        confirmed_orders=counts["Confirmed"],
        processing_orders=counts["Processing"],
        shipped_orders=counts["Shipped"],
        out_for_delivery_orders=counts["Out for Delivery"],
        delivered_orders=counts["Delivered"],
        cancelled_orders=counts["Cancelled"],
    )


def list_audit_logs(db: Session, order_ref: str) -> list[OrderAuditLogOut]:
    normalized = normalize_order_id(order_ref)
    if supabase_service.is_enabled():
        rows = supabase_service.list_audit_logs(normalized)
        return [OrderAuditLogOut.model_validate(r) for r in rows]

    logs = (
        db.query(OrderAuditLog)
        .filter(OrderAuditLog.order_number == normalized)
        .order_by(OrderAuditLog.created_at.desc())
        .all()
    )
    return [OrderAuditLogOut.model_validate(l) for l in logs]


def find_order_by_idempotency_key(db: Session, idempotency_key: str) -> OrderOut | None:
    if not idempotency_key:
        return None
    if supabase_service.is_enabled():
        row = supabase_service.find_order_by_idempotency_key(idempotency_key)
        return OrderOut.model_validate(row) if row is not None else None
    order = db.query(Order).filter(Order.idempotency_key == idempotency_key).first()
    return _sqlite_order_to_out(db, order) if order is not None else None


def generate_unique_order_number(db: Session) -> str:
    existing = {o.order_id.upper() for o in list_orders(db)}
    max_num = 1000
    for code in existing:
        m = re.match(r"^AURA-(\d+)$", code)
        if m:
            max_num = max(max_num, int(m.group(1)))
    candidate = f"AURA-{max_num + 1}"
    while candidate in existing:
        max_num += 1
        candidate = f"AURA-{max_num + random.randint(1, 9)}"
    return candidate


def _summarize_products(items: list[dict[str, Any]]) -> str:
    return ", ".join(
        f"{p['product_name']}" if int(p["quantity"]) == 1 else f"{p['product_name']} x{int(p['quantity'])}"
        for p in items
    )


def create_order(
    db: Session,
    payload: OrderCreateRequest,
    actor: str,
    actor_role: str = "manager",
    idempotency_key: str | None = None,
) -> OrderOut:
    if idempotency_key:
        existing_dup = find_order_by_idempotency_key(db, idempotency_key)
        if existing_dup is not None:
            return existing_dup

    phone_digits = normalize_phone_digits(payload.customer_phone)
    if not phone_digits or len(phone_digits) < 10:
        raise OrderValidationError("Customer phone number must contain at least 10 digits.")
    phone_last4 = phone_digits[-4:]

    order_number = (
        normalize_order_id(payload.order_number)
        if payload.order_number and payload.order_number.strip()
        else generate_unique_order_number(db)
    )
    if get_order_by_id_or_none(db, order_number) is not None:
        raise OrderValidationError(f"Order number '{order_number}' already exists.")

    items = [
        {
            "product_name": item.product_name.strip(),
            "quantity": int(item.quantity),
            "unit_price": round(float(item.unit_price), 2),
        }
        for item in payload.products
    ]
    total_amount = round(sum(i["quantity"] * i["unit_price"] for i in items), 2)
    shipping_fee = PolicyEngine.calculate_shipping_fee(total_amount)
    if payload.payment_method == "COD" and not PolicyEngine.is_cod_eligible(total_amount):
        raise OrderValidationError(
            f"COD is not eligible for orders above ₹{PolicyEngine.COD_MAX_AMOUNT_INR} (total ₹{total_amount})."
        )

    now = datetime.now(timezone.utc)
    delivered_at = now if payload.order_status == "Delivered" else None

    if supabase_service.is_enabled():
        row = {
            "order_number": order_number,
            "customer_name": payload.customer_name.strip(),
            "customer_phone": payload.customer_phone.strip(),
            "phone_last4": phone_last4,
            "customer_email": payload.customer_email,
            "products": items,
            "total_amount": total_amount,
            "shipping_fee": shipping_fee,
            "payment_method": payload.payment_method,
            "payment_status": payload.payment_status,
            "order_status": payload.order_status,
            "shipping_address": payload.shipping_address.strip(),
            "courier_name": payload.courier_name.strip() if payload.courier_name else None,
            "tracking_number": payload.tracking_number.strip() if payload.tracking_number else None,
            "notes": payload.notes.strip() if payload.notes else None,
            "delivered_at": delivered_at.isoformat() if delivered_at else None,
            "idempotency_key": idempotency_key,
        }
        created = supabase_service.create_order(row, items=items, actor=actor, actor_role=actor_role)
        return OrderOut.model_validate(created)

    uuid_id = str(uuid.uuid4())
    order = Order(
        order_id=order_number,
        id=uuid_id,
        customer_name=payload.customer_name.strip(),
        customer_phone=payload.customer_phone.strip(),
        phone_last4=phone_last4,
        customer_email=payload.customer_email,
        product_name=_summarize_products(items),
        products_json=items,
        amount_inr=int(round(total_amount)),
        total_amount=total_amount,
        shipping_fee_inr=shipping_fee,
        payment_method=payload.payment_method,
        payment_status=payload.payment_status,
        status=payload.order_status,
        shipping_address=payload.shipping_address.strip(),
        courier_name=payload.courier_name.strip() if payload.courier_name else None,
        tracking_number=payload.tracking_number.strip() if payload.tracking_number else None,
        delivery_notes=payload.notes.strip() if payload.notes else None,
        ordered_at=now,
        delivered_at=delivered_at,
        idempotency_key=idempotency_key,
    )
    db.add(order)
    for item in items:
        db.add(
            OrderItem(
                order_id=order_number,
                product_name=item["product_name"],
                quantity=item["quantity"],
                unit_price=item["unit_price"],
            )
        )
    db.add(
        OrderAuditLog(
            order_id=uuid_id,
            order_number=order_number,
            action="order_created",
            previous_values=None,
            updated_values={
                "order_status": payload.order_status,
                "payment_status": payload.payment_status,
                "total_amount": total_amount,
                "products": items,
                "shipping_address": payload.shipping_address.strip(),
            },
            actor=actor,
            actor_role=actor_role,
        )
    )
    db.commit()
    db.refresh(order)
    return _sqlite_order_to_out(db, order)


def update_order(
    db: Session,
    order_ref: str,
    payload: OrderUpdateRequest,
    actor: str,
    actor_role: str = "manager",
) -> OrderOut:
    existing = get_order_by_id(db, order_ref)
    current_status = existing.order_status or existing.status

    if payload.order_status and not PolicyEngine.is_valid_manager_transition(current_status, payload.order_status):
        raise OrderValidationError(
            f"Cannot transition order {existing.order_id} from '{current_status}' to '{payload.order_status}'."
        )

    updates: dict[str, Any] = {}
    prev: dict[str, Any] = {}
    new_vals: dict[str, Any] = {}
    items_to_save: list[dict[str, Any]] | None = None

    if payload.customer_name is not None and payload.customer_name.strip() != existing.customer_name:
        prev["customer_name"] = existing.customer_name
        updates["customer_name"] = payload.customer_name.strip()
        new_vals["customer_name"] = updates["customer_name"]

    if payload.customer_phone is not None and payload.customer_phone.strip() != existing.customer_phone:
        digits = normalize_phone_digits(payload.customer_phone)
        if not digits or len(digits) < 10:
            raise OrderValidationError("Customer phone number must contain at least 10 digits.")
        prev["customer_phone"] = f"****{existing.phone_last4}"
        updates["customer_phone"] = payload.customer_phone.strip()
        updates["phone_last4"] = digits[-4:]
        new_vals["customer_phone"] = f"****{digits[-4:]}"

    if payload.customer_email is not None and payload.customer_email != existing.customer_email:
        prev["customer_email"] = existing.customer_email
        updates["customer_email"] = payload.customer_email.strip() or None
        new_vals["customer_email"] = updates["customer_email"]

    if payload.shipping_address is not None and payload.shipping_address.strip() != existing.shipping_address:
        prev["shipping_address"] = existing.shipping_address
        updates["shipping_address"] = payload.shipping_address.strip()
        new_vals["shipping_address"] = updates["shipping_address"]

    if payload.products is not None:
        items_to_save = [
            {
                "product_name": p.product_name.strip(),
                "quantity": int(p.quantity),
                "unit_price": round(float(p.unit_price), 2),
            }
            for p in payload.products
        ]
        new_total = round(sum(i["quantity"] * i["unit_price"] for i in items_to_save), 2)
        new_ship = PolicyEngine.calculate_shipping_fee(new_total)
        prev["products"] = [p.model_dump(exclude={"id"}) for p in existing.products]
        prev["total_amount"] = existing.total_amount
        updates["products"] = items_to_save
        updates["total_amount"] = new_total
        updates["shipping_fee"] = new_ship
        new_vals["products"] = items_to_save
        new_vals["total_amount"] = new_total

    if payload.payment_method is not None and payload.payment_method != existing.payment_method:
        effective_total = updates.get("total_amount", existing.total_amount or existing.amount_inr)
        if payload.payment_method == "COD" and not PolicyEngine.is_cod_eligible(effective_total):
            raise OrderValidationError(
                f"COD is not eligible for orders above ₹{PolicyEngine.COD_MAX_AMOUNT_INR}."
            )
        prev["payment_method"] = existing.payment_method
        updates["payment_method"] = payload.payment_method
        new_vals["payment_method"] = payload.payment_method

    if payload.payment_status is not None and payload.payment_status != existing.payment_status:
        prev["payment_status"] = existing.payment_status
        updates["payment_status"] = payload.payment_status
        new_vals["payment_status"] = payload.payment_status

    if payload.order_status is not None and payload.order_status != current_status:
        prev["order_status"] = current_status
        updates["order_status"] = payload.order_status
        new_vals["order_status"] = payload.order_status
        if payload.order_status == "Delivered" and not existing.delivered_at:
            updates["delivered_at"] = datetime.now(timezone.utc).isoformat()

    if payload.courier_name is not None and payload.courier_name != existing.courier_name:
        prev["courier_name"] = existing.courier_name
        updates["courier_name"] = payload.courier_name.strip() or None
        new_vals["courier_name"] = updates["courier_name"]

    if payload.tracking_number is not None and payload.tracking_number != existing.tracking_number:
        prev["tracking_number"] = existing.tracking_number
        updates["tracking_number"] = payload.tracking_number.strip() or None
        new_vals["tracking_number"] = updates["tracking_number"]

    if payload.notes is not None and payload.notes != existing.notes:
        prev["notes"] = existing.notes
        updates["notes"] = payload.notes.strip() or None
        new_vals["notes"] = updates["notes"]

    if not updates and items_to_save is None:
        return existing

    action = "status_updated" if list(new_vals.keys()) == ["order_status"] else "order_updated"
    if updates.get("order_status") == "Cancelled":
        action = "order_cancelled"

    if supabase_service.is_enabled():
        updated_dict = supabase_service.update_order(
            order_uuid=str(existing.id),
            order_number=existing.order_id,
            updates=updates,
            previous_values=prev,
            updated_values=new_vals,
            action=action,
            actor=actor,
            actor_role=actor_role,
            items=items_to_save,
        )
        return OrderOut.model_validate(updated_dict)

    return _apply_sqlite_update(
        db=db,
        order_number=existing.order_id,
        updates=updates,
        prev=prev,
        new_vals=new_vals,
        action=action,
        actor=actor,
        actor_role=actor_role,
        items=items_to_save,
    )


def _apply_sqlite_update(
    db: Session,
    order_number: str,
    updates: dict[str, Any],
    prev: dict[str, Any],
    new_vals: dict[str, Any],
    action: str,
    actor: str,
    actor_role: str,
    items: list[dict[str, Any]] | None = None,
) -> OrderOut:
    order = db.query(Order).filter(Order.order_id == order_number).first()
    if order is None:
        raise OrderNotFoundError(f"Order '{order_number}' was not found.")

    if "customer_name" in updates:
        order.customer_name = updates["customer_name"]
    if "customer_phone" in updates:
        order.customer_phone = updates["customer_phone"]
    if "phone_last4" in updates:
        order.phone_last4 = updates["phone_last4"]
    if "customer_email" in updates:
        order.customer_email = updates["customer_email"]
    if "shipping_address" in updates:
        order.shipping_address = updates["shipping_address"]
    if "payment_method" in updates:
        order.payment_method = updates["payment_method"]
    if "payment_status" in updates:
        order.payment_status = updates["payment_status"]
    if "order_status" in updates:
        order.status = updates["order_status"]
    if "courier_name" in updates:
        order.courier_name = updates["courier_name"]
    if "tracking_number" in updates:
        order.tracking_number = updates["tracking_number"]
    if "notes" in updates:
        order.delivery_notes = updates["notes"]
    if "delivered_at" in updates:
        val = updates["delivered_at"]
        order.delivered_at = datetime.fromisoformat(val) if isinstance(val, str) else val
    if "cancelled_at" in updates:
        val = updates["cancelled_at"]
        order.cancelled_at = datetime.fromisoformat(val) if isinstance(val, str) else val
    if "cancellation_reason" in updates:
        order.cancellation_reason = updates["cancellation_reason"]
    if items is not None:
        order.product_name = _summarize_products(items)
        order.products_json = items
        order.total_amount = float(updates["total_amount"])
        order.amount_inr = int(round(order.total_amount))
        order.shipping_fee_inr = int(updates["shipping_fee"])
        db.query(OrderItem).filter(OrderItem.order_id == order.order_id).delete()
        for item in items:
            db.add(
                OrderItem(
                    order_id=order.order_id,
                    product_name=item["product_name"],
                    quantity=item["quantity"],
                    unit_price=item["unit_price"],
                )
            )

    order.updated_at = datetime.now(timezone.utc)
    db.add(
        OrderAuditLog(
            order_id=order.id or order.order_id,
            order_number=order.order_id,
            action=action,
            previous_values=prev,
            updated_values=new_vals,
            actor=actor,
            actor_role=actor_role,
        )
    )
    db.commit()
    db.refresh(order)
    return _sqlite_order_to_out(db, order)


def update_order_status(
    db: Session,
    order_ref: str,
    new_status: str,
    actor: str,
    actor_role: str,
    tracking_number: str | None = None,
    courier_name: str | None = None,
    notes: str | None = None,
) -> OrderOut:
    existing = get_order_by_id(db, order_ref)
    current_status = existing.order_status or existing.status

    if actor_role in ("aria", "sam"):
        if not PolicyEngine.is_valid_customer_transition(current_status, new_status):
            raise OrderValidationError(
                f"Order {existing.order_id} is '{current_status}' and cannot be updated to '{new_status}' via self-service."
            )
    else:
        if not PolicyEngine.is_valid_manager_transition(current_status, new_status):
            raise OrderValidationError(
                f"Cannot transition order {existing.order_id} from '{current_status}' to '{new_status}'."
            )

    updates: dict[str, Any] = {}
    prev: dict[str, Any] = {}
    new_vals: dict[str, Any] = {}

    if new_status != current_status:
        prev["order_status"] = current_status
        updates["order_status"] = new_status
        new_vals["order_status"] = new_status
        if new_status == "Delivered" and not existing.delivered_at:
            updates["delivered_at"] = datetime.now(timezone.utc).isoformat()
    if tracking_number is not None and tracking_number.strip() != (existing.tracking_number or ""):
        prev["tracking_number"] = existing.tracking_number
        updates["tracking_number"] = tracking_number.strip() or None
        new_vals["tracking_number"] = updates["tracking_number"]
    if courier_name is not None and courier_name.strip() != (existing.courier_name or ""):
        prev["courier_name"] = existing.courier_name
        updates["courier_name"] = courier_name.strip() or None
        new_vals["courier_name"] = updates["courier_name"]
    if notes is not None and notes.strip() != (existing.notes or ""):
        prev["notes"] = existing.notes
        updates["notes"] = notes.strip() or None
        new_vals["notes"] = updates["notes"]

    if not updates:
        return existing

    action = "order_cancelled" if updates.get("order_status") == "Cancelled" else "status_updated"
    if supabase_service.is_enabled():
        updated = supabase_service.update_order(
            order_uuid=str(existing.id),
            order_number=existing.order_id,
            updates=updates,
            previous_values=prev,
            updated_values=new_vals,
            action=action,
            actor=actor,
            actor_role=actor_role,
        )
        return OrderOut.model_validate(updated)

    return _apply_sqlite_update(
        db=db,
        order_number=existing.order_id,
        updates=updates,
        prev=prev,
        new_vals=new_vals,
        action=action,
        actor=actor,
        actor_role=actor_role,
    )


def cancel_order(
    db: Session,
    order_ref: str,
    actor: str,
    actor_role: str = "manager",
    reason: str | None = None,
) -> tuple[OrderOut, str]:
    existing = get_order_by_id(db, order_ref)
    current_status = existing.order_status or existing.status

    if not PolicyEngine.can_cancel(current_status):
        raise OrderValidationError(
            f"Order {existing.order_id} is currently '{current_status}'. "
            "Cancellation is only permitted before dispatch (Pending, Confirmed, or Processing)."
        )

    now = datetime.now(timezone.utc)
    cleaned_reason = reason.strip() if reason and reason.strip() else "Customer requested cancellation"
    updates: dict[str, Any] = {
        "order_status": "Cancelled",
        "cancelled_at": now.isoformat(),
        "cancellation_reason": cleaned_reason,
    }
    prev = {"order_status": current_status}
    new_vals: dict[str, Any] = {
        "order_status": "Cancelled",
        "cancelled_at": now.isoformat(),
        "cancellation_reason": cleaned_reason,
    }
    note_prefix = f"{existing.notes} | " if existing.notes else ""
    updates["notes"] = f"{note_prefix}Cancelled ({actor}): {cleaned_reason}"

    if supabase_service.is_enabled():
        updated = supabase_service.update_order(
            order_uuid=str(existing.id),
            order_number=existing.order_id,
            updates=updates,
            previous_values=prev,
            updated_values=new_vals,
            action="order_cancelled",
            actor=actor,
            actor_role=actor_role,
        )
        return OrderOut.model_validate(updated), current_status

    updated_out = _apply_sqlite_update(
        db=db,
        order_number=existing.order_id,
        updates=updates,
        prev=prev,
        new_vals=new_vals,
        action="order_cancelled",
        actor=actor,
        actor_role=actor_role,
    )
    return updated_out, current_status


def update_customer_information(
    db: Session,
    order_ref: str,
    actor: str,
    actor_role: str = "aria",
    shipping_address: str | None = None,
    customer_email: str | None = None,
    notes: str | None = None,
    new_customer_phone: str | None = None,
) -> OrderOut:
    existing = get_order_by_id(db, order_ref)
    current_status = existing.order_status or existing.status

    if not PolicyEngine.can_modify_customer_info(current_status):
        raise OrderValidationError(
            f"Order {existing.order_id} is '{current_status}'. Delivery and customer information cannot be modified after dispatch."
        )

    updates: dict[str, Any] = {}
    prev: dict[str, Any] = {}
    new_vals: dict[str, Any] = {}

    if shipping_address is not None and shipping_address.strip():
        cleaned_addr = shipping_address.strip()
        if len(cleaned_addr) < 8:
            raise OrderValidationError("Shipping address must be a complete delivery address (at least 8 characters).")
        if cleaned_addr != existing.shipping_address:
            prev["shipping_address"] = existing.shipping_address
            updates["shipping_address"] = cleaned_addr
            new_vals["shipping_address"] = cleaned_addr

    if customer_email is not None and customer_email.strip():
        cleaned_email = customer_email.strip()
        if "@" not in cleaned_email or "." not in cleaned_email.split("@")[-1]:
            raise OrderValidationError("Provided customer email address is not valid.")
        if cleaned_email != existing.customer_email:
            prev["customer_email"] = existing.customer_email
            updates["customer_email"] = cleaned_email
            new_vals["customer_email"] = cleaned_email

    if notes is not None and notes.strip():
        cleaned_note = notes.strip()
        if cleaned_note != existing.notes:
            prev["notes"] = existing.notes
            updates["notes"] = cleaned_note
            new_vals["notes"] = cleaned_note

    if new_customer_phone is not None and new_customer_phone.strip():
        digits = normalize_phone_digits(new_customer_phone)
        if not digits or len(digits) < 10:
            raise OrderValidationError("Updated phone number must contain at least 10 digits.")
        prev["customer_phone"] = f"****{existing.phone_last4}"
        updates["customer_phone"] = new_customer_phone.strip()
        updates["phone_last4"] = digits[-4:]
        new_vals["customer_phone"] = f"****{digits[-4:]}"

    if not updates:
        raise OrderValidationError("No valid customer information changes were provided.")

    if supabase_service.is_enabled():
        updated = supabase_service.update_order(
            order_uuid=str(existing.id),
            order_number=existing.order_id,
            updates=updates,
            previous_values=prev,
            updated_values=new_vals,
            action="customer_info_updated",
            actor=actor,
            actor_role=actor_role,
        )
        return OrderOut.model_validate(updated)

    return _apply_sqlite_update(
        db=db,
        order_number=existing.order_id,
        updates=updates,
        prev=prev,
        new_vals=new_vals,
        action="customer_info_updated",
        actor=actor,
        actor_role=actor_role,
    )
