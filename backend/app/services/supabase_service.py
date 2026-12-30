from __future__ import annotations

from datetime import datetime, timezone
import logging
import re
from typing import Any
import httpx
from supabase import Client, create_client

from app.core.config import settings

logger = logging.getLogger("aria.supabase")


class SupabaseAuthError(Exception):
    """Raised when Supabase Auth rejects an access token (401)."""


class ManagerAuthorizationError(Exception):
    """Raised when an authenticated user is not an authorized manager (403)."""


class SupabaseServiceError(Exception):
    """Raised on unexpected Supabase PostgREST / network failures."""


_client_override: Any = None
_cached_client: Client | None = None
_cached_signature: tuple[str, str] | None = None


def set_client_override(client: Any | None) -> None:
    """Inject a mock/fake Supabase client for isolated testing."""
    global _client_override
    _client_override = client


def is_enabled() -> bool:
    return _client_override is not None or settings.supabase_configured


def get_client() -> Any:
    """Return a backend-only Supabase client authenticated with SERVICE_ROLE_KEY."""
    global _cached_client, _cached_signature
    if _client_override is not None:
        return _client_override
    if not settings.supabase_configured:
        raise SupabaseServiceError("Supabase is not configured (missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY).")

    sig = (settings.supabase_url.strip(), settings.supabase_service_role_key.strip())
    if _cached_client is None or _cached_signature != sig:
        _cached_client = create_client(sig[0], sig[1])
        _cached_signature = sig
    return _cached_client


def _clean_digits(raw: str | None) -> str:
    return re.sub(r"\D", "", raw or "")


def map_supabase_order(row: dict[str, Any], items: list[dict[str, Any]] | None = None) -> dict[str, Any]:
    """Normalize a Supabase `orders` row into the unified OrderOut schema shape."""
    products_raw = items if items is not None else (row.get("products") or [])
    normalized_items = [
        {
            "id": str(item["id"]) if item.get("id") else None,
            "product_name": str(item.get("product_name") or "Aura Skincare Product"),
            "quantity": int(item.get("quantity") or 1),
            "unit_price": float(item.get("unit_price") or 0),
        }
        for item in products_raw
    ]
    product_summary = ", ".join(
        f"{p['product_name']}" if p["quantity"] == 1 else f"{p['product_name']} x{p['quantity']}"
        for p in normalized_items
    ) or "Aura Skincare Order"

    total_amount = float(row.get("total_amount") or 0)
    shipping_fee = float(row.get("shipping_fee") or 0)
    customer_phone = str(row.get("customer_phone") or "")
    digits = _clean_digits(customer_phone)
    phone_last4 = str(row.get("phone_last4") or (digits[-4:] if len(digits) >= 4 else "0000"))
    order_number = str(row.get("order_number") or "")
    order_status = str(row.get("order_status") or "Pending")
    created_at = row.get("created_at") or datetime.now(timezone.utc).isoformat()
    updated_at = row.get("updated_at") or created_at

    return {
        "id": str(row.get("id")) if row.get("id") else None,
        "order_id": order_number,
        "order_number": order_number,
        "customer_name": str(row.get("customer_name") or ""),
        "customer_phone": customer_phone,
        "phone_last4": phone_last4,
        "customer_email": row.get("customer_email"),
        "product_name": product_summary,
        "products": normalized_items,
        "amount_inr": int(round(total_amount)),
        "total_amount": total_amount,
        "shipping_fee_inr": int(round(shipping_fee)),
        "shipping_fee": shipping_fee,
        "payment_method": str(row.get("payment_method") or "Prepaid"),
        "payment_status": str(row.get("payment_status") or "Pending"),
        "status": order_status,
        "order_status": order_status,
        "shipping_address": str(row.get("shipping_address") or ""),
        "courier_name": row.get("courier_name"),
        "tracking_number": row.get("tracking_number"),
        "delivery_notes": row.get("notes"),
        "notes": row.get("notes"),
        "ordered_at": created_at,
        "created_at": created_at,
        "delivered_at": row.get("delivered_at"),
        "updated_at": updated_at,
    }


def ping() -> tuple[bool, str]:
    if not is_enabled():
        return False, "Supabase credentials not configured; running SQLite fallback."
    try:
        client = get_client()
        client.table("orders").select("id").limit(1).execute()
        return True, "Connected to Supabase PostgreSQL."
    except Exception as exc:
        logger.warning("Supabase health ping failed: %s", exc)
        return False, f"Supabase connection check failed: {exc}"


def verify_manager_jwt(token: str) -> dict[str, Any]:
    """Verify Supabase JWT and confirm user is an active authorized manager."""
    client = get_client()
    try:
        user_resp = client.auth.get_user(token)
        user = getattr(user_resp, "user", None)
        if user is None and isinstance(user_resp, dict):
            user = user_resp.get("user")
    except Exception as exc:
        logger.warning("Supabase JWT verification failed: %s", exc)
        raise SupabaseAuthError("Invalid or expired Supabase session token.") from exc

    if user is None:
        raise SupabaseAuthError("Invalid or expired Supabase session token.")

    user_id = str(getattr(user, "id", None) or (user.get("id") if isinstance(user, dict) else ""))
    email = str(getattr(user, "email", None) or (user.get("email") if isinstance(user, dict) else ""))
    app_meta = (
        getattr(user, "app_metadata", None)
        if not isinstance(user, dict)
        else user.get("app_metadata")
    ) or {}
    user_meta = (
        getattr(user, "user_metadata", None)
        if not isinstance(user, dict)
        else user.get("user_metadata")
    ) or {}

    role = str(app_meta.get("role") or "").lower()
    full_name = user_meta.get("full_name") if isinstance(user_meta, dict) else None

    if role in ("manager", "admin"):
        return {
            "user_id": user_id,
            "email": email,
            "role": role,
            "full_name": full_name,
        }

    # Check explicit `public.managers` roster
    try:
        mgr_resp = (
            client.table("managers")
            .select("user_id, email, full_name, role, is_active")
            .eq("user_id", user_id)
            .eq("is_active", True)
            .limit(1)
            .execute()
        )
        rows = mgr_resp.data or []
        if not rows and email:
            mgr_resp = (
                client.table("managers")
                .select("user_id, email, full_name, role, is_active")
                .ilike("email", email)
                .eq("is_active", True)
                .limit(1)
                .execute()
            )
            rows = mgr_resp.data or []
    except Exception as exc:
        logger.error("Failed checking public.managers authorization: %s", exc)
        raise ManagerAuthorizationError("Unable to verify manager authorization.") from exc

    if not rows:
        raise ManagerAuthorizationError(
            "Signed-in user is not an authorized Aura Skincare manager."
        )

    row = rows[0]
    return {
        "user_id": user_id,
        "email": str(row.get("email") or email),
        "role": str(row.get("role") or "manager"),
        "full_name": row.get("full_name") or full_name,
    }


def sign_in_manager(email: str, password: str) -> dict[str, Any]:
    """Authenticate manager email/password via Supabase Auth REST without mutating service_role client."""
    base_url = settings.supabase_url.strip().rstrip("/")
    api_key = (settings.supabase_anon_key or settings.supabase_service_role_key).strip()
    if not base_url or not api_key:
        raise SupabaseServiceError("Supabase Auth credentials are not configured on the backend.")

    token_url = f"{base_url}/auth/v1/token?grant_type=password"
    try:
        with httpx.Client(timeout=15.0) as http:
            resp = http.post(
                token_url,
                headers={
                    "apikey": api_key,
                    "Content-Type": "application/json",
                },
                json={"email": email.strip(), "password": password},
            )
    except httpx.HTTPError as exc:
        logger.error("Supabase Auth token request network failure: %s", exc)
        raise SupabaseServiceError(f"Unable to reach Supabase Auth service: {exc}") from exc

    try:
        body = resp.json()
    except Exception:
        body = {}

    if resp.status_code >= 400:
        msg = (
            body.get("error_description")
            or body.get("msg")
            or body.get("message")
            or body.get("error")
            or f"Authentication failed ({resp.status_code})"
        )
        logger.warning("Supabase Auth sign-in rejected for email=%s status=%s: %s", email.strip(), resp.status_code, msg)
        raise SupabaseAuthError(str(msg))

    access_token = str(body.get("access_token") or "")
    if not access_token:
        raise SupabaseAuthError("Supabase Auth did not return an access token.")

    manager = verify_manager_jwt(access_token)
    return {
        "access_token": access_token,
        "refresh_token": str(body.get("refresh_token") or ""),
        "expires_in": int(body.get("expires_in") or 3600),
        "token_type": str(body.get("token_type") or "bearer"),
        "manager": manager,
    }


def list_orders(
    order_status: str | None = None,
    payment_status: str | None = None,
    search: str | None = None,
) -> list[dict[str, Any]]:
    client = get_client()
    query = client.table("orders").select("*").order("created_at", desc=True)

    if order_status and order_status.strip().lower() != "all":
        query = query.eq("order_status", order_status.strip())
    if payment_status and payment_status.strip().lower() != "all":
        query = query.eq("payment_status", payment_status.strip())

    resp = query.execute()
    rows = [map_supabase_order(r) for r in (resp.data or [])]

    if search and search.strip():
        term = search.strip().lower()
        term_digits = _clean_digits(term)
        filtered = []
        for o in rows:
            haystack = " ".join(
                [
                    o["order_id"],
                    o["customer_name"],
                    o["customer_phone"],
                    o["phone_last4"],
                    o["product_name"],
                    o.get("tracking_number") or "",
                ]
            ).lower()
            if term in haystack or (term_digits and term_digits in _clean_digits(o["customer_phone"])):
                filtered.append(o)
        return filtered
    return rows


def get_order_by_number(order_number: str) -> dict[str, Any] | None:
    client = get_client()
    resp = (
        client.table("orders")
        .select("*")
        .eq("order_number", order_number)
        .limit(1)
        .execute()
    )
    rows = resp.data or []
    if not rows:
        # Also tolerate hyphenless lookup (e.g. "AURA1025" if DB stored "AURA1025" or "AURA-1025")
        compact = order_number.replace("-", "")
        if compact != order_number:
            resp2 = (
                client.table("orders")
                .select("*")
                .eq("order_number", compact)
                .limit(1)
                .execute()
            )
            rows = resp2.data or []
    if not rows:
        return None

    row = rows[0]
    items_resp = (
        client.table("order_items")
        .select("*")
        .eq("order_id", row["id"])
        .order("created_at", desc=False)
        .execute()
    )
    items = items_resp.data or None
    return map_supabase_order(row, items=items)


def get_orders_by_phone(digits: str) -> list[dict[str, Any]]:
    client = get_client()
    last4 = digits[-4:]
    resp = (
        client.table("orders")
        .select("*")
        .eq("phone_last4", last4)
        .order("created_at", desc=True)
        .execute()
    )
    candidates = resp.data or []
    if len(digits) >= 7:
        target_suffix = digits[-10:]
        matched = []
        for row in candidates:
            row_digits = _clean_digits(row.get("customer_phone"))
            if len(row_digits) >= 7:
                if row_digits[-10:] == target_suffix:
                    matched.append(map_supabase_order(row))
            elif len(row_digits) == 4 and row_digits == last4:
                matched.append(map_supabase_order(row))
        return matched
    return [map_supabase_order(r) for r in candidates]


def create_order(
    order_row: dict[str, Any],
    items: list[dict[str, Any]],
    actor: str,
    actor_role: str = "manager",
) -> dict[str, Any]:
    client = get_client()
    insert_resp = client.table("orders").insert(order_row).execute()
    created_rows = insert_resp.data or []
    if not created_rows:
        raise SupabaseServiceError("Supabase did not return created order.")
    created = created_rows[0]
    order_uuid = created["id"]

    item_rows = [
        {
            "order_id": order_uuid,
            "product_name": item["product_name"],
            "quantity": int(item["quantity"]),
            "unit_price": float(item["unit_price"]),
        }
        for item in items
    ]
    inserted_items: list[dict[str, Any]] = []
    if item_rows:
        items_resp = client.table("order_items").insert(item_rows).execute()
        inserted_items = items_resp.data or item_rows

    client.table("audit_logs").insert(
        {
            "order_id": order_uuid,
            "order_number": created["order_number"],
            "action": "order_created",
            "previous_values": None,
            "updated_values": {
                "order_status": created["order_status"],
                "payment_status": created["payment_status"],
                "total_amount": created["total_amount"],
                "products": items,
                "shipping_address": created["shipping_address"],
            },
            "actor": actor,
            "actor_role": actor_role,
        }
    ).execute()

    return map_supabase_order(created, items=inserted_items)


def update_order(
    order_uuid: str,
    order_number: str,
    updates: dict[str, Any],
    previous_values: dict[str, Any],
    updated_values: dict[str, Any],
    action: str,
    actor: str,
    actor_role: str,
    items: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    client = get_client()
    if updates:
        resp = (
            client.table("orders")
            .update(updates)
            .eq("id", order_uuid)
            .execute()
        )
        rows = resp.data or []
        if not rows:
            raise SupabaseServiceError(f"Failed updating order '{order_number}' in Supabase.")
        updated_row = rows[0]
    else:
        resp = client.table("orders").select("*").eq("id", order_uuid).limit(1).execute()
        updated_row = resp.data[0]

    if items is not None:
        client.table("order_items").delete().eq("order_id", order_uuid).execute()
        item_rows = [
            {
                "order_id": order_uuid,
                "product_name": item["product_name"],
                "quantity": int(item["quantity"]),
                "unit_price": float(item["unit_price"]),
            }
            for item in items
        ]
        if item_rows:
            client.table("order_items").insert(item_rows).execute()

    client.table("audit_logs").insert(
        {
            "order_id": order_uuid,
            "order_number": order_number,
            "action": action,
            "previous_values": previous_values,
            "updated_values": updated_values,
            "actor": actor,
            "actor_role": actor_role,
        }
    ).execute()

    return map_supabase_order(updated_row, items=items)


def list_audit_logs(order_number: str) -> list[dict[str, Any]]:
    client = get_client()
    resp = (
        client.table("audit_logs")
        .select("*")
        .eq("order_number", order_number)
        .order("created_at", desc=True)
        .execute()
    )
    return resp.data or []
