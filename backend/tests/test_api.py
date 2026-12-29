from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.core.database import Base, get_db
from app.main import app
from app.services import seed_service
from app.services.policy_engine import PolicyEngine


def create_test_client() -> TestClient:
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
    Base.metadata.create_all(bind=engine)

    with TestingSessionLocal() as db:
        seed_service.ensure_initial_data(db)

    def override_get_db():
        db = TestingSessionLocal()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = override_get_db
    return TestClient(app)


def test_health_and_seeded_orders():
    client = create_test_client()

    health = client.get("/api/v1/health")
    assert health.status_code == 200
    assert health.json()["status"] == "ok"
    assert health.json()["voice_provider"]["configured"] is False

    orders_resp = client.get("/api/v1/orders")
    assert orders_resp.status_code == 200
    orders = orders_resp.json()
    assert len(orders) == 6

    by_id = {o["order_id"]: o for o in orders}
    assert by_id["ORD-101"]["customer_name"] == "Priya Sharma"
    assert by_id["ORD-101"]["phone_last4"] == "4321"
    assert by_id["ORD-101"]["amount_inr"] == 699
    assert by_id["ORD-101"]["status"] == "Out for Delivery"

    assert by_id["ORD-102"]["customer_name"] == "Rahul Verma"
    assert by_id["ORD-102"]["amount_inr"] == 499
    assert by_id["ORD-103"]["status"] == "Processing"
    assert by_id["ORD-104"]["amount_inr"] == 1250
    assert by_id["ORD-105"]["amount_inr"] == 2799
    assert by_id["ORD-106"]["amount_inr"] == 450
    assert by_id["ORD-106"]["shipping_fee_inr"] == 50


def test_order_details_and_brand_policies():
    client = create_test_client()

    # ORD-103 is Processing -> cancellation allowed
    r103 = client.get("/api/v1/orders/ord-103")
    assert r103.status_code == 200
    p103 = r103.json()["policy_summary"]
    assert p103["cancellation_allowed"] is True
    assert p103["free_shipping_eligible"] is True
    assert p103["cod_eligible"] is True

    # ORD-105 is ₹2,799 Shipped -> not COD eligible, not cancellable
    r105 = client.get("/api/v1/orders/ORD-105")
    assert r105.status_code == 200
    p105 = r105.json()["policy_summary"]
    assert p105["cod_eligible"] is False
    assert p105["cancellation_allowed"] is False

    # ORD-106 is ₹450 Delivered 20h ago -> shipping fee ₹50, return & damage claim eligible
    r106 = client.get("/api/v1/orders/ORD-106")
    assert r106.status_code == 200
    p106 = r106.json()["policy_summary"]
    assert p106["free_shipping_eligible"] is False
    assert p106["shipping_fee_inr"] == 50
    assert p106["return_eligible"] is True
    assert p106["damage_claim_eligible"] is True

    # ORD-104 Delivered 10 days ago -> outside 7d return & 48h damage windows
    r104 = client.get("/api/v1/orders/ORD-104")
    assert r104.status_code == 200
    p104 = r104.json()["policy_summary"]
    assert p104["return_eligible"] is False
    assert p104["damage_claim_eligible"] is False

    # Missing order -> 404
    missing = client.get("/api/v1/orders/ORD-999")
    assert missing.status_code == 404

    # PolicyEngine discount instruction gate
    assert PolicyEngine.discounts_allowed("") is False
    assert PolicyEngine.discounts_allowed("Offer 10% off promo GLOW10") is True


def test_voice_settings_calls_and_demo_reset():
    client = create_test_client()

    # Metrics start empty (no fabricated statistics)
    metrics = client.get("/api/v1/calls/metrics").json()
    assert metrics["total_calls"] == 0
    assert metrics["has_real_calls"] is False

    # Update voice settings
    upd = client.put(
        "/api/v1/settings/voice",
        json={"speaking_rate": 1.1, "custom_instructions": "Offer 10% discount code AURA10."},
    )
    assert upd.status_code == 200
    assert upd.json()["speaking_rate"] == 1.1

    # Invalid speaking rate fails validation
    bad_upd = client.put("/api/v1/settings/voice", json={"speaking_rate": 2.5})
    assert bad_upd.status_code == 422

    # Start & end call
    call_resp = client.post("/api/v1/calls", json={"customer_name": "Priya", "language": "en-IN"})
    assert call_resp.status_code == 201
    call_id = call_resp.json()["id"]

    end_resp = client.post(f"/api/v1/calls/{call_id}/end", json={"outcome": "handoff_required", "handoff_reason": "Provider unconfigured"})
    assert end_resp.status_code == 200
    assert end_resp.json()["status"] == "pending_handoff"

    metrics_after = client.get("/api/v1/calls/metrics").json()
    assert metrics_after["total_calls"] == 1
    assert metrics_after["pending_handoffs"] == 1

    # Reset demo data clears calls and resets settings + 6 orders
    reset_resp = client.post("/api/v1/demo/reset")
    assert reset_resp.status_code == 200
    assert reset_resp.json()["orders_seeded"] == 6
    assert reset_resp.json()["calls_cleared"] == 1
    assert client.get("/api/v1/calls/metrics").json()["total_calls"] == 0
