from datetime import datetime, timedelta, timezone
import uuid
from sqlalchemy.orm import Session

from app.models.call import Call, CallQualityReview, ToolCallLog, TranscriptEntry
from app.models.order import Order, OrderAuditLog, OrderItem, Product
from app.models.voice_settings import VoiceSettings
from app.services.product_service import CANONICAL_PRODUCTS


def _seed_orders_payload(now: datetime) -> list[dict]:
    return [
        {
            "order_id": "ORD-101",
            "id": str(uuid.uuid5(uuid.NAMESPACE_DNS, "aura-ord-101")),
            "customer_name": "Priya Sharma",
            "customer_phone": "+919820014321",
            "phone_last4": "4321",
            "customer_email": "priya.sharma@example.com",
            "product_name": "Vitamin C Serum (30ml)",
            "products_json": [{"product_name": "Vitamin C Serum (30ml)", "quantity": 1, "unit_price": 699}],
            "amount_inr": 699,
            "total_amount": 699.0,
            "shipping_fee_inr": 0,
            "payment_method": "Prepaid",
            "payment_status": "Paid",
            "status": "Out for Delivery",
            "shipping_address": "402 Linking Road, Bandra West, Mumbai, MH 400050",
            "courier_name": "BlueDart Express",
            "tracking_number": "BD-88421091",
            "delivery_notes": "Out for delivery with courier partner; expected delivery by 7:00 PM today. Rider will call before arrival.",
            "ordered_at": now - timedelta(days=3),
            "delivered_at": None,
        },
        {
            "order_id": "ORD-102",
            "id": str(uuid.uuid5(uuid.NAMESPACE_DNS, "aura-ord-102")),
            "customer_name": "Rahul Verma",
            "customer_phone": "+919820018890",
            "phone_last4": "8890",
            "customer_email": "rahul.verma@example.com",
            "product_name": "Hydrating Sunscreen SPF 50",
            "products_json": [{"product_name": "Hydrating Sunscreen SPF 50", "quantity": 1, "unit_price": 499}],
            "amount_inr": 499,
            "total_amount": 499.0,
            "shipping_fee_inr": 0,
            "payment_method": "COD",
            "payment_status": "Paid",
            "status": "Delivered",
            "shipping_address": "19 Indiranagar 100 Feet Road, Bengaluru, KA 560038",
            "courier_name": "Delhivery Surface",
            "tracking_number": "DLV-44901238",
            "delivery_notes": "Delivered via cash/UPI at the door. Handed over at apartment reception desk.",
            "ordered_at": now - timedelta(days=5),
            "delivered_at": now - timedelta(days=2),
        },
        {
            "order_id": "ORD-103",
            "id": str(uuid.uuid5(uuid.NAMESPACE_DNS, "aura-ord-103")),
            "customer_name": "Ananya Patel",
            "customer_phone": "+919820011177",
            "phone_last4": "1177",
            "customer_email": "ananya.patel@example.com",
            "product_name": "Green Tea Face Wash + Toner",
            "products_json": [{"product_name": "Green Tea Face Wash + Toner", "quantity": 1, "unit_price": 850}],
            "amount_inr": 850,
            "total_amount": 850.0,
            "shipping_fee_inr": 0,
            "payment_method": "Prepaid",
            "payment_status": "Paid",
            "status": "Processing",
            "shipping_address": "12 CG Road, Navrangpura, Ahmedabad, GJ 380009",
            "courier_name": "Pending Assignment",
            "tracking_number": None,
            "delivery_notes": "Order confirmed at Mumbai fulfillment center; packing in progress before courier pickup.",
            "ordered_at": now - timedelta(hours=6),
            "delivered_at": None,
        },
        {
            "order_id": "ORD-104",
            "id": str(uuid.uuid5(uuid.NAMESPACE_DNS, "aura-ord-104")),
            "customer_name": "Karan Mehta",
            "customer_phone": "+919820015602",
            "phone_last4": "5602",
            "customer_email": "karan.mehta@example.com",
            "product_name": "Night Repair Cream",
            "products_json": [{"product_name": "Night Repair Cream", "quantity": 1, "unit_price": 1250}],
            "amount_inr": 1250,
            "total_amount": 1250.0,
            "shipping_fee_inr": 0,
            "payment_method": "Prepaid",
            "payment_status": "Paid",
            "status": "Delivered",
            "shipping_address": "88 Golf Course Road, DLF Phase 5, Gurugram, HR 122002",
            "courier_name": "DTDC Priority",
            "tracking_number": "DTDC-7721904",
            "delivery_notes": "Delivered 10 days ago to building security gate as requested by customer.",
            "ordered_at": now - timedelta(days=14),
            "delivered_at": now - timedelta(days=10),
        },
        {
            "order_id": "ORD-105",
            "id": str(uuid.uuid5(uuid.NAMESPACE_DNS, "aura-ord-105")),
            "customer_name": "Sneha Iyer",
            "customer_phone": "+919820017345",
            "phone_last4": "7345",
            "customer_email": "sneha.iyer@example.com",
            "product_name": "Skincare Gift Box",
            "products_json": [{"product_name": "Skincare Gift Box", "quantity": 1, "unit_price": 2799}],
            "amount_inr": 2799,
            "total_amount": 2799.0,
            "shipping_fee_inr": 0,
            "payment_method": "Prepaid",
            "payment_status": "Paid",
            "status": "Shipped",
            "shipping_address": "7 Boat Club Road, RA Puram, Chennai, TN 600028",
            "courier_name": "BlueDart Air",
            "tracking_number": "BD-99104522",
            "delivery_notes": "Prepaid gift-wrapped box in transit from Bengaluru hub; fragile & tamper-evident seal applied.",
            "ordered_at": now - timedelta(days=2),
            "delivered_at": None,
        },
        {
            "order_id": "ORD-106",
            "id": str(uuid.uuid5(uuid.NAMESPACE_DNS, "aura-ord-106")),
            "customer_name": "Imran Khan",
            "customer_phone": "+919820012468",
            "phone_last4": "2468",
            "customer_email": "imran.khan@example.com",
            "product_name": "Rose Toner (glass bottle)",
            "products_json": [{"product_name": "Rose Toner (glass bottle)", "quantity": 1, "unit_price": 450}],
            "amount_inr": 450,
            "total_amount": 450.0,
            "shipping_fee_inr": 50,
            "payment_method": "COD",
            "payment_status": "Paid",
            "status": "Delivered",
            "shipping_address": "24 Banjara Hills Road No. 12, Hyderabad, TS 500034",
            "courier_name": "Ecom Express",
            "tracking_number": "ECX-31088451",
            "delivery_notes": "Fragile glass bottle packaging. ₹50 shipping applied (order under ₹499). Delivered at doorstep yesterday.",
            "ordered_at": now - timedelta(days=4),
            "delivered_at": now - timedelta(hours=20),
        },
    ]


def _seed_order_records(db: Session, now: datetime) -> None:
    for item in _seed_orders_payload(now):
        order = Order(**item)
        db.add(order)
        for p in item["products_json"]:
            db.add(
                OrderItem(
                    order_id=item["order_id"],
                    product_name=p["product_name"],
                    quantity=int(p["quantity"]),
                    unit_price=float(p["unit_price"]),
                )
            )
        db.add(
            OrderAuditLog(
                order_id=str(item["id"]),
                order_number=item["order_id"],
                action="order_seeded",
                previous_values=None,
                updated_values={
                    "order_status": item["status"],
                    "payment_status": item["payment_status"],
                    "total_amount": item["total_amount"],
                },
                actor="system",
                actor_role="system",
            )
        )


def _backfill_existing_sqlite_orders(db: Session) -> None:
    """Safely populate new columns for existing aria.db rows without deleting data."""
    seed_by_id = {item["order_id"]: item for item in _seed_orders_payload(datetime.now(timezone.utc))}
    existing_orders = db.query(Order).all()
    for order in existing_orders:
        seed = seed_by_id.get(order.order_id)
        if not order.id:
            order.id = seed["id"] if seed else str(uuid.uuid4())
        if not order.customer_phone:
            order.customer_phone = seed["customer_phone"] if seed else f"+91000000{order.phone_last4}"
        if not order.customer_email and seed:
            order.customer_email = seed["customer_email"]
        if not order.shipping_address and seed:
            order.shipping_address = seed["shipping_address"]
        if not order.products_json:
            order.products_json = [
                {
                    "product_name": order.product_name,
                    "quantity": 1,
                    "unit_price": float(order.amount_inr),
                }
            ]
        if not order.total_amount:
            order.total_amount = float(order.amount_inr)
        if order.payment_status == "Pending" and seed:
            order.payment_status = seed["payment_status"]


def ensure_initial_data(db: Session) -> None:
    """Seed initial Aura Skincare orders, products, and default VoiceSettings if empty."""
    now = datetime.now(timezone.utc)

    existing_skus = {p.sku for p in db.query(Product).all()}
    for prod in CANONICAL_PRODUCTS:
        if prod["sku"] not in existing_skus:
            db.add(Product(**prod))

    if db.query(Order).count() == 0:
        _seed_order_records(db, now)
    else:
        _backfill_existing_sqlite_orders(db)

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
    db.query(OrderAuditLog).delete()
    db.query(OrderItem).delete()
    db.query(Order).delete()
    db.query(Product).delete()
    db.query(VoiceSettings).delete()
    db.flush()

    for prod in CANONICAL_PRODUCTS:
        db.add(Product(**prod))
    _seed_order_records(db, now)
    db.add(VoiceSettings(id=1))
    db.commit()

    return {
        "orders_seeded": 6,
        "calls_cleared": cleared_calls,
        "voice_settings_reset": True,
    }
