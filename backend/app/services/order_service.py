import re
from sqlalchemy import or_
from sqlalchemy.orm import Session

from app.models.order import Order


class OrderNotFoundError(Exception):
    """Raised when an order cannot be located."""


class OrderVerificationError(Exception):
    """Raised when order verification (last 4 digits) fails."""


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

        # Replace O->0 inside mixed alphanumeric chunks like "1O1"
        replaced = clean.replace("O", "0") if map_letter_o else clean
        digits_only = re.sub(r"\D", "", replaced)
        if digits_only:
            out.append(digits_only * multiplier if len(digits_only) == 1 else digits_only)
            multiplier = 1

    return "".join(out)


def normalize_order_id(order_id: str) -> str:
    """Normalize typed or spoken Order IDs (e.g. 'O R D one zero one', 'ord 101', '101') to 'ORD-101'."""
    raw = (order_id or "").strip().upper()
    if not raw:
        return ""

    # Separate digits and letters at boundaries (e.g. "ORD101", "O R D-1O1")
    spaced = re.sub(r"[-_]+", " ", raw)
    tokens = [t for t in spaced.split() if t]

    # Collapse spoken prefix letters: "O R D ..." or "0 R D ..." or "ORDER ..."
    if len(tokens) >= 3 and tokens[0] in ("O", "0") and tokens[1] == "R" and tokens[2] == "D":
        rest_tokens = tokens[3:]
        has_ord_prefix = True
    elif tokens and tokens[0] in ("ORD", "ORDER", "0RD"):
        rest_tokens = tokens[1:]
        has_ord_prefix = True
    else:
        # Handle contiguous prefix like "ORD101" or "ORD1O1"
        compact = re.sub(r"[\s\-_]+", "", raw)
        m = re.match(r"^(?:ORD|ORDER|0RD)(.+)$", compact)
        if m:
            rest_tokens = [m.group(1)]
            has_ord_prefix = True
        else:
            rest_tokens = tokens
            has_ord_prefix = False

    if has_ord_prefix:
        digits = _tokens_to_digits(rest_tokens, map_letter_o=True)
        if digits:
            return f"ORD-{digits}"
        compact_rest = re.sub(r"[^A-Z0-9]", "", "".join(rest_tokens))
        return f"ORD-{compact_rest}" if compact_rest else "ORD"

    # Bare numeric or spoken number like "101" or "one zero three"
    digits = _tokens_to_digits(rest_tokens, map_letter_o=False)
    if digits and len(digits) == 3 and all(t.isdigit() or t.upper() in _WORD_TO_DIGIT or t.upper() in ("DOUBLE", "TRIPLE") for t in rest_tokens):
        return f"ORD-{digits}"

    compact = re.sub(r"[\s_]+", "-", raw)
    return compact


def normalize_phone_last_four(phone_input: str) -> str | None:
    """Normalize spoken or numeric phone input and extract the final 4 digits without guessing."""
    raw = (phone_input or "").strip()
    if not raw:
        return None

    # Split on whitespace/punctuation so spoken words like "four three two one" or "98765 04321" parse cleanly
    tokens = re.split(r"[\s\-_.,/]+", raw)
    digits = _tokens_to_digits(tokens, map_letter_o=True)
    if len(digits) < 4:
        return None
    return digits[-4:]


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
    if not normalized:
        raise OrderNotFoundError("Order ID is missing.")
    order = db.query(Order).filter(Order.order_id == normalized).first()
    if order is None:
        raise OrderNotFoundError(f"Order '{normalized}' was not found.")
    return order


def verify_and_get_order(db: Session, order_id: str, phone_last4: str) -> Order:
    order = get_order_by_id(db, order_id)
    normalized_last4 = normalize_phone_last_four(phone_last4)
    if not normalized_last4 or order.phone_last4 != normalized_last4:
        raise OrderVerificationError("Phone verification digits do not match this order.")
    return order
