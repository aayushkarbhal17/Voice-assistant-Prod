from datetime import datetime, timedelta, timezone
from sqlalchemy.orm import Session

from app.models.call import Call, CallQualityReview, ToolCallLog, TranscriptEntry
from app.models.order import Order
from app.models.voice_settings import VoiceSettings


def _seed_orders_payload(now: datetime) -> list[dict]:
    return [
        {
            "order_id": "ORD-101",
            "customer_name": "Priya Sharma",
            "phone_last4": "4321",
            "product_name": "Vitamin C Serum (30ml)",
            "amount_inr": 699,
            "shipping_fee_inr": 0,
            "payment_method": "Prepaid",
            "status": "Out for Delivery",
            "courier_name": "BlueDart Express",
            "tracking_number": "BD-88421091",
            "delivery_notes": "Out for delivery with courier partner; expected delivery by 7:00 PM today. Rider will call before arrival.",
            "ordered_at": now - timedelta(days=3),
            "delivered_at": None,
        },
        {
            "order_id": "ORD-102",
            "customer_name": "Rahul Verma",
            "phone_last4": "8890",
            "product_name": "Hydrating Sunscreen SPF 50",
            "amount_inr": 499,
            "shipping_fee_inr": 0,
            "payment_method": "COD",
            "status": "Delivered",
            "courier_name": "Delhivery Surface",
            "tracking_number": "DLV-44901238",
            "delivery_notes": "Delivered via cash/UPI at the door. Handed over at apartment reception desk.",
            "ordered_at": now - timedelta(days=5),
            "delivered_at": now - timedelta(days=2),
        },
        {
            "order_id": "ORD-103",
            "customer_name": "Ananya Patel",
            "phone_last4": "1177",
            "product_name": "Green Tea Face Wash + Toner",
            "amount_inr": 850,
            "shipping_fee_inr": 0,
            "payment_method": "Prepaid",
            "status": "Processing",
            "courier_name": "Pending Assignment",
            "tracking_number": None,
            "delivery_notes": "Order confirmed at Mumbai fulfillment center; packing in progress before courier pickup.",
            "ordered_at": now - timedelta(hours=6),
            "delivered_at": None,
        },
        {
            "order_id": "ORD-104",
            "customer_name": "Karan Mehta",
            "phone_last4": "5602",
            "product_name": "Night Repair Cream",
            "amount_inr": 1250,
            "shipping_fee_inr": 0,
            "payment_method": "Prepaid",
            "status": "Delivered",
            "courier_name": "DTDC Priority",
            "tracking_number": "DTDC-7721904",
            "delivery_notes": "Delivered 10 days ago to building security gate as requested by customer.",
            "ordered_at": now - timedelta(days=14),
            "delivered_at": now - timedelta(days=10),
        },
        {
            "order_id": "ORD-105",
            "customer_name": "Sneha Iyer",
            "phone_last4": "7345",
            "product_name": "Skincare Gift Box",
            "amount_inr": 2799,
            "shipping_fee_inr": 0,
            "payment_method": "Prepaid",
            "status": "Shipped",
            "courier_name": "BlueDart Air",
            "tracking_number": "BD-99104522",
            "delivery_notes": "Prepaid gift-wrapped box in transit from Bengaluru hub; fragile & tamper-evident seal applied.",
            "ordered_at": now - timedelta(days=2),
            "delivered_at": None,
        },
        {
            "order_id": "ORD-106",
            "customer_name": "Imran Khan",
            "phone_last4": "2468",
            "product_name": "Rose Toner (glass bottle)",
            "amount_inr": 450,
            "shipping_fee_inr": 50,
            "payment_method": "COD",
            "status": "Delivered",
            "courier_name": "Ecom Express",
            "tracking_number": "ECX-31088451",
            "delivery_notes": "Fragile glass bottle packaging. ₹50 shipping applied (order under ₹499). Delivered at doorstep yesterday.",
            "ordered_at": now - timedelta(days=4),
            "delivered_at": now - timedelta(hours=20),
        },
    ]


def ensure_initial_data(db: Session) -> None:
    """Seed initial Aura Skincare orders and default VoiceSettings if empty."""
    now = datetime.now(timezone.utc)

    if db.query(Order).count() == 0:
        for item in _seed_orders_payload(now):
            db.add(Order(**item))

    if db.query(VoiceSettings).filter(VoiceSettings.id == 1).first() is None:
        db.add(VoiceSettings(id=1))

    db.commit()


def reset_demo_data(db: Session) -> dict[str, int | bool]:
    """Reset orders to the 6 canonical seed records, clear call logs, and restore default voice settings."""
    now = datetime.now(timezone.utc)

    db.query(CallQualityReview).delete()
    db.query(ToolCallLog).delete()
    db.query(TranscriptEntry).delete()
    cleared_calls = db.query(Call).delete()
    db.query(Order).delete()
    db.query(VoiceSettings).delete()
    db.flush()

    for item in _seed_orders_payload(now):
        db.add(Order(**item))
    db.add(VoiceSettings(id=1))
    db.commit()

    return {
        "orders_seeded": 6,
        "calls_cleared": cleared_calls,
        "voice_settings_reset": True,
    }
