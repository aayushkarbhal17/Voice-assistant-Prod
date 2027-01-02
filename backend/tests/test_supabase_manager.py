from __future__ import annotations

from datetime import datetime, timezone
from types import SimpleNamespace
import uuid
from fastapi.testclient import TestClient
import jwt
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.core.config import settings
from app.core.database import get_db, run_safe_migrations
from app.main import app
from app.models.call import Call
from app.services import order_service, seed_service, supabase_service
from app.services.policy_engine import PolicyEngine
from app.services.product_service import CANONICAL_PRODUCTS
from app.services.tool_service import ToolCallingService


class FakeSupabaseResponse:
    def __init__(self, data):
        self.data = data


class FakeSupabaseTableQuery:
    def __init__(self, db_store: dict[str, list[dict]], table_name: str):
        self.db_store = db_store
        self.table_name = table_name
        self._op = "select"
        self._payload = None
        self._filters: list[tuple[str, str, object]] = []
        self._order_by: tuple[str, bool] | None = None
        self._limit: int | None = None

    def select(self, *_cols):
        self._op = "select"
        return self

    def insert(self, payload):
        self._op = "insert"
        self._payload = payload
        return self

    def update(self, payload):
        self._op = "update"
        self._payload = payload
        return self

    def delete(self):
        self._op = "delete"
        return self

    def eq(self, col: str, val: object):
        self._filters.append(("eq", col, val))
        return self

    def ilike(self, col: str, val: str):
        self._filters.append(("ilike", col, val))
        return self

    def order(self, col: str, desc: bool = False):
        self._order_by = (col, desc)
        return self

    def limit(self, n: int):
        self._limit = n
        return self

    def _matches(self, row: dict) -> bool:
        for op, col, val in self._filters:
            rv = row.get(col)
            if op == "eq" and rv != val:
                return False
            if op == "ilike" and str(rv or "").lower() != str(val).lower():
                return False
        return True

    def execute(self) -> FakeSupabaseResponse:
        rows = self.db_store.setdefault(self.table_name, [])
        now_iso = datetime.now(timezone.utc).isoformat()

        if self._op == "insert":
            items = self._payload if isinstance(self._payload, list) else [self._payload]
            inserted = []
            for item in items:
                record = dict(item)
                record.setdefault("id", str(uuid.uuid4()))
                record.setdefault("created_at", now_iso)
                if self.table_name in ("orders", "manager_escalations"):
                    record.setdefault("updated_at", now_iso)
                rows.append(record)
                inserted.append(dict(record))
            return FakeSupabaseResponse(inserted)

        if self._op == "update":
            updated = []
            for row in rows:
                if self._matches(row):
                    row.update(dict(self._payload))
                    if self.table_name in ("orders", "manager_escalations"):
                        row["updated_at"] = now_iso
                    updated.append(dict(row))
            return FakeSupabaseResponse(updated)

        if self._op == "delete":
            kept = []
            deleted = []
            for row in rows:
                if self._matches(row):
                    deleted.append(dict(row))
                else:
                    kept.append(row)
            self.db_store[self.table_name] = kept
            return FakeSupabaseResponse(deleted)

        # select
        matched = [dict(r) for r in rows if self._matches(r)]
        if self._order_by:
            col, desc = self._order_by
            matched.sort(key=lambda r: str(r.get(col) or ""), reverse=desc)
        if self._limit is not None:
            matched = matched[: self._limit]
        return FakeSupabaseResponse(matched)


class FakeSupabaseAuth:
    def __init__(self, users_by_token: dict[str, dict]):
        self.users_by_token = users_by_token

    def get_user(self, token: str):
        user = self.users_by_token.get(token)
        if not user:
            raise ValueError("Invalid token")
        return SimpleNamespace(user=user)


class FakeSupabaseClient:
    def __init__(self, initial_orders: list[dict], managers: list[dict], users_by_token: dict[str, dict]):
        self.store = {
            "orders": [dict(o) for o in initial_orders],
            "order_items": [],
            "audit_logs": [],
            "products": [
                {**dict(p), "id": str(uuid.uuid4()), "created_at": datetime.now(timezone.utc).isoformat()}
                for p in CANONICAL_PRODUCTS
            ],
            "managers": [dict(m) for m in managers],
        }
        self.auth = FakeSupabaseAuth(users_by_token)

    def table(self, name: str) -> FakeSupabaseTableQuery:
        return FakeSupabaseTableQuery(self.store, name)


def _setup_test_app_with_supabase():
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
    run_safe_migrations(engine)
    with TestingSessionLocal() as db:
        seed_service.ensure_initial_data(db)

    def override_get_db():
        db = TestingSessionLocal()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = override_get_db

    now_iso = datetime.now(timezone.utc).isoformat()
    initial_orders = [
        {
            "id": "00000000-0000-0000-0000-000000000101",
            "order_number": "ORD-101",
            "customer_name": "Priya Sharma",
            "customer_phone": "+919820014321",
            "phone_last4": "4321",
            "customer_email": "priya@example.com",
            "products": [{"product_name": "Vitamin C Serum (30ml)", "quantity": 1, "unit_price": 699}],
            "total_amount": 699,
            "shipping_fee": 0,
            "payment_method": "Prepaid",
            "payment_status": "Paid",
            "order_status": "Out for Delivery",
            "shipping_address": "402 Linking Road, Mumbai",
            "courier_name": "BlueDart Express",
            "tracking_number": "BD-88421091",
            "notes": "Rider calling on arrival",
            "created_at": now_iso,
            "updated_at": now_iso,
        },
        {
            "id": "00000000-0000-0000-0000-000000000103",
            "order_number": "ORD-103",
            "customer_name": "Ananya Patel",
            "customer_phone": "+919820011177",
            "phone_last4": "1177",
            "customer_email": "ananya@example.com",
            "products": [{"product_name": "Green Tea Face Wash + Toner", "quantity": 1, "unit_price": 850}],
            "total_amount": 850,
            "shipping_fee": 0,
            "payment_method": "Prepaid",
            "payment_status": "Paid",
            "order_status": "Processing",
            "shipping_address": "12 CG Road, Ahmedabad",
            "courier_name": "Pending Assignment",
            "tracking_number": None,
            "notes": "Packing in progress",
            "created_at": now_iso,
            "updated_at": now_iso,
        },
    ]

    managers = [
        {
            "user_id": "mgr-uuid-1",
            "email": "manager@auraskincare.com",
            "full_name": "Aura Lead Manager",
            "role": "manager",
            "is_active": True,
        }
    ]
    users_by_token = {
        "valid-manager-token": {
            "id": "mgr-uuid-1",
            "email": "manager@auraskincare.com",
            "app_metadata": {"role": "manager"},
            "user_metadata": {"full_name": "Aura Lead Manager"},
        },
        "customer-token": {
            "id": "cust-uuid-99",
            "email": "random.customer@example.com",
            "app_metadata": {},
            "user_metadata": {"role": "manager"},  # Must NOT be trusted from user_metadata
        },
    }
    fake_sb = FakeSupabaseClient(initial_orders, managers, users_by_token)
    supabase_service.set_client_override(fake_sb)
    return TestClient(app), TestingSessionLocal, fake_sb


def test_manager_auth_and_authorization_boundaries():
    client, _, _ = _setup_test_app_with_supabase()
    try:
        # Unauthenticated manager & orders requests are rejected when Supabase is active
        assert client.get("/api/v1/manager/me").status_code == 401
        assert client.get("/api/v1/manager/orders").status_code == 401
        assert client.get("/api/v1/orders").status_code == 401

        # Authenticated non-manager customer token (even with user_metadata.role='manager') -> 403
        cust_resp = client.get(
            "/api/v1/manager/orders",
            headers={"Authorization": "Bearer customer-token"},
        )
        assert cust_resp.status_code == 403

        # Valid manager token succeeds
        mgr_me = client.get(
            "/api/v1/manager/me",
            headers={"Authorization": "Bearer valid-manager-token"},
        )
        assert mgr_me.status_code == 200
        assert mgr_me.json()["storage_mode"] == "supabase"
        assert mgr_me.json()["manager"]["email"] == "manager@auraskincare.com"

        # Invalid JWT token fails with 401
        bad = client.get(
            "/api/v1/manager/orders",
            headers={"Authorization": "Bearer bogus-token"},
        )
        assert bad.status_code == 401
    finally:
        supabase_service.set_client_override(None)


def test_manager_order_lifecycle_audit_and_sam_supabase_tools():
    client, SessionLocal, fake_sb = _setup_test_app_with_supabase()
    mgr_headers = {"Authorization": "Bearer valid-manager-token"}
    try:
        # 1. Health reports Supabase connection active
        health = client.get("/api/v1/health")
        assert health.status_code == 200
        assert health.json()["supabase"]["connected"] is True
        assert health.json()["supabase"]["mode"] == "supabase"

        # 2. Create order from Manager Panel
        create_resp = client.post(
            "/api/v1/manager/orders",
            headers=mgr_headers,
            json={
                "customer_name": "Meera Nair",
                "customer_phone": "+919876543210",
                "customer_email": "meera@example.com",
                "products": [
                    {"product_name": "Vitamin C Serum (30ml)", "quantity": 2, "unit_price": 699},
                    {"product_name": "Rose Toner (glass bottle)", "quantity": 1, "unit_price": 450},
                ],
                "payment_method": "Prepaid",
                "payment_status": "Paid",
                "order_status": "Pending",
                "shipping_address": "55 Marine Drive, Kochi, KL 682031",
                "notes": "Gift message included",
            },
        )
        assert create_resp.status_code == 201
        created = create_resp.json()["order"]
        new_order_num = created["order_id"]
        assert new_order_num.startswith("AURA-")
        assert created["total_amount"] == 1848.0
        assert created["shipping_fee_inr"] == 0
        assert created["phone_last4"] == "3210"
        assert len(create_resp.json()["audit_logs"]) == 1
        assert create_resp.json()["audit_logs"][0]["action"] == "order_created"

        # Verify stats + search + filters reflect new order
        stats = client.get("/api/v1/manager/orders/stats", headers=mgr_headers).json()
        assert stats["total_orders"] == 3
        assert stats["pending_orders"] == 1

        search_res = client.get(
            "/api/v1/manager/orders",
            headers=mgr_headers,
            params={"order_status": "Pending", "payment_status": "Paid", "search": "9876543210"},
        )
        assert search_res.status_code == 200
        assert len(search_res.json()) == 1
        assert search_res.json()[0]["order_id"] == new_order_num

        # 3. Verify all 9 Gemini tools are declared properly
        tools = ToolCallingService.get_gemini_tools()
        declared_names = {d.name for t in tools for d in (t.function_declarations or [])}
        assert declared_names == {
            "get_products",
            "create_order",
            "get_order_details",
            "get_customer_orders",
            "update_order_status",
            "cancel_order",
            "update_customer_information",
            "transfer_to_human",
            "request_manager_handoff",
        }

        # 4. End-to-End Sam Voice Tool Integration against the Manager-created Supabase order
        with SessionLocal() as db:
            call = Call(language="en", status="active")
            db.add(call)
            db.commit()
            db.refresh(call)

            # Wrong trailing digits even sharing last-4 must fail verification
            bad_full = ToolCallingService.execute_tool(
                db,
                call,
                "sam-1",
                "get_order_details",
                {"order_number": new_order_num, "customer_phone": "9999993210"},
            )
            assert bad_full["verified"] is False
            assert bad_full["error_code"] == "VERIFICATION_FAILED"
            assert "Meera" not in str(bad_full)

            # Spoken/compact order number normalization ("AURA1001" vs "AURA-1001") + valid phone
            compact_num = new_order_num.replace("-", "")
            good_lookup = ToolCallingService.execute_tool(
                db,
                call,
                "sam-2",
                "get_order_details",
                {"order_number": compact_num, "customer_phone": "9876543210"},
            )
            assert good_lookup["verified"] is True
            assert good_lookup["customer_name"] == "Meera Nair"
            assert good_lookup["total_amount"] == 1848.0

            # get_customer_orders blocks 4-digit guess & returns orders for full 10-digit phone
            short_phone_orders = ToolCallingService.execute_tool(
                db, call, "sam-3", "get_customer_orders", {"customer_phone": "3210"}
            )
            assert short_phone_orders["success"] is False
            assert short_phone_orders["error_code"] == "FULL_PHONE_REQUIRED"

            cust_orders = ToolCallingService.execute_tool(
                db, call, "sam-4", "get_customer_orders", {"customer_phone": "9876543210"}
            )
            assert cust_orders["success"] is True
            assert cust_orders["order_count"] == 1
            assert cust_orders["orders"][0]["order_number"] == new_order_num

            # Sam cannot mark an order as Shipped or Delivered
            forbidden_status = ToolCallingService.execute_tool(
                db,
                call,
                "sam-5",
                "update_order_status",
                {
                    "order_number": new_order_num,
                    "new_status": "Delivered",
                    "customer_confirmed": True,
                },
            )
            assert forbidden_status["success"] is False
            assert forbidden_status["error_code"] == "STATUS_TRANSITION_NOT_ALLOWED"

            # Sam can confirm a Pending order with confirmation
            confirm_status = ToolCallingService.execute_tool(
                db,
                call,
                "sam-6",
                "update_order_status",
                {
                    "order_number": new_order_num,
                    "new_status": "Confirmed",
                    "customer_confirmed": True,
                    "reason": "Customer confirmed over call",
                },
            )
            assert confirm_status["success"] is True
            assert confirm_status["new_status"] == "Confirmed"

            # Sam cannot change payment_status via update_customer_information
            forbidden_pay = ToolCallingService.execute_tool(
                db,
                call,
                "sam-7",
                "update_customer_information",
                {
                    "order_number": new_order_num,
                    "payment_status": "Refunded",
                    "customer_confirmed": True,
                },
            )
            assert forbidden_pay["success"] is False
            assert forbidden_pay["error_code"] == "FORBIDDEN_FIELD_MODIFICATION"

            # Sam updates delivery address before dispatch
            addr_update = ToolCallingService.execute_tool(
                db,
                call,
                "sam-8",
                "update_customer_information",
                {
                    "order_number": new_order_num,
                    "shipping_address": "88 MG Road, Ernakulam, Kochi 682016",
                    "customer_confirmed": True,
                },
            )
            assert addr_update["success"] is True
            assert "88 MG Road" in addr_update["shipping_address"]

        # 5. Dashboard sees Sam's address & status updates + Sam audit log entries!
        detail_after_sam = client.get(
            f"/api/v1/manager/orders/{new_order_num}",
            headers=mgr_headers,
        ).json()
        assert detail_after_sam["order"]["order_status"] == "Confirmed"
        assert "88 MG Road" in detail_after_sam["order"]["shipping_address"]
        actors = [log["actor"] for log in detail_after_sam["audit_logs"]]
        assert "Your Ai Assistant" in actors
        assert "manager:manager@auraskincare.com" in actors

        # 6. Manager transitions order to Shipped with tracking -> Sam can no longer modify or cancel!
        ship_resp = client.patch(
            f"/api/v1/manager/orders/{new_order_num}/status",
            headers=mgr_headers,
            json={"new_status": "Shipped", "tracking_number": "BD-778899", "courier_name": "BlueDart Air"},
        )
        assert ship_resp.status_code == 200
        assert ship_resp.json()["order"]["tracking_number"] == "BD-778899"

        # Invalid backward transition Shipped -> Pending rejected
        bad_transition = client.patch(
            f"/api/v1/manager/orders/{new_order_num}/status",
            headers=mgr_headers,
            json={"new_status": "Pending"},
        )
        assert bad_transition.status_code == 400

        # Sam cannot alter address or cancel once Shipped
        with SessionLocal() as db:
            call2 = db.query(Call).first()
            shipped_addr = ToolCallingService.execute_tool(
                db,
                call2,
                "sam-9",
                "update_customer_information",
                {
                    "order_number": new_order_num,
                    "customer_phone": "9876543210",
                    "shipping_address": "123 New Street, Delhi",
                    "customer_confirmed": True,
                },
            )
            assert shipped_addr["success"] is False
            assert shipped_addr["error_code"] == "MODIFICATION_NOT_ALLOWED_AFTER_DISPATCH"

            shipped_cancel = ToolCallingService.execute_tool(
                db,
                call2,
                "sam-10",
                "cancel_order",
                {
                    "order_number": new_order_num,
                    "customer_phone": "9876543210",
                    "customer_confirmed": True,
                },
            )
            assert shipped_cancel["cancelled"] is False
            assert shipped_cancel["error_code"] == "CANCELLATION_NOT_ALLOWED"

        assert len(fake_sb.store["audit_logs"]) >= 4
    finally:
        supabase_service.set_client_override(None)


def test_aria_voice_order_creation_cancellation_idempotency_and_db_failure(monkeypatch):
    """End-to-end integration test covering all 9 Aria <-> Supabase <-> Manager Dashboard scenarios."""
    client, SessionLocal, fake_sb = _setup_test_app_with_supabase()
    mgr_headers = {"Authorization": "Bearer valid-manager-token"}
    try:
        # 0. Catalog endpoint & get_products tool return real products
        prod_http = client.get("/api/v1/products")
        assert prod_http.status_code == 200
        assert len(prod_http.json()) == 6

        with SessionLocal() as db:
            call = Call(language="en", status="active")
            db.add(call)
            db.commit()
            db.refresh(call)

            catalog_res = ToolCallingService.execute_tool(
                db, call, "aria-prod-1", "get_products", {"search": "Serum", "available_only": True}
            )
            assert catalog_res["success"] is True
            assert any(p["name"] == "Vitamin C Serum (30ml)" for p in catalog_res["products"])

            # Unconfirmed order asks for explicit confirmation before touching DB
            precheck = ToolCallingService.execute_tool(
                db,
                call,
                "aria-ord-0",
                "create_order",
                {
                    "customer_name": "Rhea Kapoor",
                    "customer_phone": "9811122233",
                    "shipping_address": "14 Pali Hill, Bandra West, Mumbai 400050",
                    "products": [{"product_name": "Vitamin C Serum", "quantity": 2}],
                    "payment_method": "COD",
                    "customer_confirmed": False,
                },
            )
            assert precheck["success"] is False
            assert precheck["error_code"] == "CONFIRMATION_REQUIRED"
            assert precheck["subtotal_inr"] == 1398.0
            assert len(fake_sb.store["orders"]) == 2

            # Scenario 1: Customer places an order -> Supabase insert succeeds
            created_res = ToolCallingService.execute_tool(
                db,
                call,
                "aria-ord-1",
                "create_order",
                {
                    "customer_name": "Rhea Kapoor",
                    "customer_phone": "9811122233",
                    "shipping_address": "14 Pali Hill, Bandra West, Mumbai 400050",
                    "products": [{"product_name": "Vitamin C Serum (30ml)", "quantity": 2}],
                    "payment_method": "COD",
                    "customer_confirmed": True,
                },
            )
            assert created_res["success"] is True
            assert created_res["created"] is True
            created_num = created_res["order_number"]
            assert created_num.startswith("AURA-")
            assert created_res["total_amount"] == 1398.0
            assert created_res["shipping_fee_inr"] == 0
            assert len(fake_sb.store["orders"]) == 3
            assert len(fake_sb.store["order_items"]) >= 1

            # Scenario 9: Repeated create_order with DIFFERENT tool_call_id does NOT create duplicate order
            repeat_res = ToolCallingService.execute_tool(
                db,
                call,
                "aria-ord-2-retry",
                "create_order",
                {
                    "customer_name": "Rhea Kapoor",
                    "customer_phone": "9811122233",
                    "shipping_address": "14 Pali Hill, Bandra West, Mumbai 400050",
                    "products": [{"product_name": "Vitamin C Serum (30ml)", "quantity": 2}],
                    "payment_method": "COD",
                    "customer_confirmed": True,
                },
            )
            assert repeat_res["success"] is True
            assert repeat_res["already_created"] is True
            assert repeat_res["order_number"] == created_num
            assert len(fake_sb.store["orders"]) == 3

        # Scenario 2: Newly created order appears in Manager Dashboard list & stats
        mgr_list = client.get("/api/v1/manager/orders", headers=mgr_headers)
        assert mgr_list.status_code == 200
        assert any(o["order_id"] == created_num and o["customer_name"] == "Rhea Kapoor" for o in mgr_list.json())
        mgr_stats = client.get("/api/v1/manager/orders/stats", headers=mgr_headers).json()
        assert mgr_stats["total_orders"] == 3
        assert mgr_stats["pending_orders"] == 1

        with SessionLocal() as db:
            call = db.query(Call).first()
            # Scenario 3: Customer fetches their order details
            detail_res = ToolCallingService.execute_tool(
                db,
                call,
                "aria-get-1",
                "get_order_details",
                {"order_number": created_num, "customer_phone": "2233"},
            )
            assert detail_res["verified"] is True
            assert detail_res["customer_name"] == "Rhea Kapoor"
            assert detail_res["order_status"] == "Pending"

            # Scenario 6: Customer cannot cancel ANOTHER customer's order (ORD-101 / ORD-103)
            other_without_phone = ToolCallingService.execute_tool(
                db,
                call,
                "aria-cancel-other-1",
                "cancel_order",
                {"order_number": "ORD-103", "customer_confirmed": True},
            )
            assert other_without_phone["cancelled"] is False
            assert other_without_phone["error_code"] == "VERIFICATION_REQUIRED"

            other_wrong_phone = ToolCallingService.execute_tool(
                db,
                call,
                "aria-cancel-other-2",
                "cancel_order",
                {"order_number": "ORD-103", "customer_phone": "2233", "customer_confirmed": True},
            )
            assert other_wrong_phone["cancelled"] is False
            assert other_wrong_phone["error_code"] == "VERIFICATION_FAILED"

            # Scenario 7: Customer cannot cancel an ineligible order (ORD-101 is Out for Delivery)
            ineligible_cancel = ToolCallingService.execute_tool(
                db,
                call,
                "aria-cancel-ineligible",
                "cancel_order",
                {"order_number": "ORD-101", "customer_phone": "4321", "customer_confirmed": True},
            )
            assert ineligible_cancel["cancelled"] is False
            assert ineligible_cancel["error_code"] == "CANCELLATION_NOT_ALLOWED"

            # Scenario 4: Verified customer cancels their own Pending order -> Supabase status becomes Cancelled
            # Re-verify Rhea's order or pass Rhea's phone
            cancel_res = ToolCallingService.execute_tool(
                db,
                call,
                "aria-cancel-own",
                "cancel_order",
                {
                    "order_number": created_num,
                    "customer_phone": "9811122233",
                    "customer_confirmed": True,
                    "reason": "Ordered wrong shade",
                },
            )
            assert cancel_res["success"] is True
            assert cancel_res["cancelled"] is True
            assert cancel_res["new_status"] == "Cancelled"
            assert cancel_res["cancelled_at"] is not None
            assert cancel_res["cancellation_reason"] == "Ordered wrong shade"

        # Scenario 5: Manager Dashboard & detail view reflect the Cancelled status & audit log
        dash_detail = client.get(f"/api/v1/manager/orders/{created_num}", headers=mgr_headers).json()
        assert dash_detail["order"]["order_status"] == "Cancelled"
        assert dash_detail["order"]["cancellation_reason"] == "Ordered wrong shade"
        assert dash_detail["order"]["cancelled_at"] is not None
        assert any(a["action"] == "order_cancelled" and a["actor"] == "Your Ai Assistant" for a in dash_detail["audit_logs"])
        cancelled_stats = client.get("/api/v1/manager/orders/stats", headers=mgr_headers).json()
        assert cancelled_stats["cancelled_orders"] == 1
        assert cancelled_stats["pending_orders"] == 0

        # Scenario 8: Failed database operations are reported honestly to Aria
        def broken_create_order(*_args, **_kwargs):
            raise supabase_service.SupabaseServiceError("Simulated Postgres outage")

        monkeypatch.setattr(supabase_service, "create_order", broken_create_order)
        with SessionLocal() as db:
            call2 = Call(language="en", status="active")
            db.add(call2)
            db.commit()
            db.refresh(call2)

            failed_db = ToolCallingService.execute_tool(
                db,
                call2,
                "aria-db-fail",
                "create_order",
                {
                    "customer_name": "Kiran Rao",
                    "customer_phone": "9822233344",
                    "shipping_address": "10 MG Road, Pune 411001",
                    "products": [{"product_name": "Rose Toner (glass bottle)", "quantity": 1}],
                    "payment_method": "Prepaid",
                    "customer_confirmed": True,
                },
            )
            assert failed_db["success"] is False
            assert failed_db["error_code"] == "DATABASE_ERROR"
    finally:
        supabase_service.set_client_override(None)


def test_hs256_jwt_fallback_auth_checks():
    prev_secret = settings.supabase_jwt_secret
    prev_url, prev_key = settings.supabase_url, settings.supabase_service_role_key
    settings.supabase_jwt_secret = "unit-test-super-secret-jwt-key-32bytes"
    settings.supabase_url = ""
    settings.supabase_service_role_key = ""
    supabase_service.set_client_override(None)
    client, _, _ = _setup_test_app_with_supabase()
    # Force fallback SQLite + local HS256 JWT mode
    supabase_service.set_client_override(None)
    try:
        mgr_token = jwt.encode(
            {"sub": "u-1", "email": "ops@aura.com", "app_metadata": {"role": "manager"}},
            settings.supabase_jwt_secret,
            algorithm="HS256",
        )
        cust_token = jwt.encode(
            {"sub": "u-2", "email": "buyer@aura.com", "app_metadata": {"role": "customer"}},
            settings.supabase_jwt_secret,
            algorithm="HS256",
        )

        assert client.get("/api/v1/manager/me").status_code == 401
        assert (
            client.get("/api/v1/manager/me", headers={"Authorization": f"Bearer {cust_token}"}).status_code
            == 403
        )
        ok = client.get("/api/v1/manager/me", headers={"Authorization": f"Bearer {mgr_token}"})
        assert ok.status_code == 200
        assert ok.json()["manager"]["email"] == "ops@aura.com"
    finally:
        settings.supabase_jwt_secret = prev_secret
        settings.supabase_url = prev_url
        settings.supabase_service_role_key = prev_key


def test_cors_vercel_origins_and_backend_manager_login(monkeypatch):
    client, _, _ = _setup_test_app_with_supabase()
    try:
        # 1. All Vercel deployment/alias origins pass CORS preflight for /manager/login & /manager/me
        for origin in (
            "https://voice-assistant-psi-eight.vercel.app",
            "https://voice-assistantt.vercel.app",
            "https://voice-assistant-aaayush1.vercel.app",
            "https://voice-assistant-git-master-aaayush1.vercel.app",
            "https://voice-assistant-hbe9joz7i-aaayush1.vercel.app",
        ):
            opt = client.options(
                "/api/v1/manager/login",
                headers={
                    "Origin": origin,
                    "Access-Control-Request-Method": "POST",
                    "Access-Control-Request-Headers": "authorization,cache-control,content-type,pragma,x-request-id",
                },
            )
            assert opt.status_code == 200
            assert opt.headers.get("access-control-allow-origin") == origin
            assert opt.headers.get("access-control-allow-credentials") == "true"
            assert "cache-control" in (opt.headers.get("access-control-allow-headers") or "").lower()

        # Untrusted origin rejected
        bad_opt = client.options(
            "/api/v1/manager/login",
            headers={
                "Origin": "https://untrusted-site.example.com",
                "Access-Control-Request-Method": "POST",
            },
        )
        assert bad_opt.headers.get("access-control-allow-origin") is None

        # 2. Backend /manager/login proxy checks (valid manager, 403 non-manager, 401 bad creds)
        def fake_sign_in(email: str, password: str):
            if email == "manager@auraskincare.com" and password == "secret123":
                return {
                    "access_token": "valid-manager-token",
                    "refresh_token": "refresh-tok",
                    "expires_in": 3600,
                    "token_type": "bearer",
                    "manager": {
                        "user_id": "mgr-uuid-1",
                        "email": "manager@auraskincare.com",
                        "role": "manager",
                        "full_name": "Aura Lead Manager",
                    },
                }
            if email == "customer@example.com":
                raise supabase_service.ManagerAuthorizationError("Not a manager")
            raise supabase_service.SupabaseAuthError("Invalid login credentials")

        monkeypatch.setattr(supabase_service, "sign_in_manager", fake_sign_in)

        ok = client.post(
            "/api/v1/manager/login",
            json={"email": "manager@auraskincare.com", "password": "secret123"},
        )
        assert ok.status_code == 200
        assert ok.json()["authenticated"] is True
        assert ok.json()["access_token"] == "valid-manager-token"
        assert ok.json()["manager"]["email"] == "manager@auraskincare.com"

        forbidden = client.post(
            "/api/v1/manager/login",
            json={"email": "customer@example.com", "password": "secret123"},
        )
        assert forbidden.status_code == 403

        bad_creds = client.post(
            "/api/v1/manager/login",
            json={"email": "manager@auraskincare.com", "password": "wrong"},
        )
        assert bad_creds.status_code == 401
    finally:
        supabase_service.set_client_override(None)
