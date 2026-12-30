from __future__ import annotations

import logging
from typing import Any
from sqlalchemy.orm import Session

from app.models.order import Product
from app.schemas.order import ProductOut
from app.services import supabase_service

logger = logging.getLogger("aria.products")

CANONICAL_PRODUCTS: list[dict[str, Any]] = [
    {
        "sku": "AURA-SKU-01",
        "name": "Vitamin C Serum (30ml)",
        "category": "Serums",
        "price_inr": 699.0,
        "stock_quantity": 50,
        "is_available": True,
        "description": "Brightening 15% Vitamin C antioxidant serum for daily glow.",
    },
    {
        "sku": "AURA-SKU-02",
        "name": "Hydrating Sunscreen SPF 50",
        "category": "Sun Care",
        "price_inr": 499.0,
        "stock_quantity": 50,
        "is_available": True,
        "description": "Lightweight broad-spectrum PA++++ sunscreen with hyaluronic acid.",
    },
    {
        "sku": "AURA-SKU-03",
        "name": "Green Tea Face Wash + Toner",
        "category": "Cleansers",
        "price_inr": 850.0,
        "stock_quantity": 40,
        "is_available": True,
        "description": "Gentle clarifying green tea cleanser and balancing toner duo.",
    },
    {
        "sku": "AURA-SKU-04",
        "name": "Night Repair Cream",
        "category": "Moistizers" if False else "Moisturizers",
        "price_inr": 1250.0,
        "stock_quantity": 35,
        "is_available": True,
        "description": "Ceramide & peptide overnight barrier recovery cream.",
    },
    {
        "sku": "AURA-SKU-05",
        "name": "Skincare Gift Box",
        "category": "Gift Sets",
        "price_inr": 2799.0,
        "stock_quantity": 25,
        "is_available": True,
        "description": "Curated luxury skincare hamper with gift wrapping.",
    },
    {
        "sku": "AURA-SKU-06",
        "name": "Rose Toner (glass bottle)",
        "category": "Toners",
        "price_inr": 450.0,
        "stock_quantity": 45,
        "is_available": True,
        "description": "Alcohol-free steam-distilled rose water mist in a glass bottle.",
    },
]


class ProductResolutionError(Exception):
    """Raised when a requested product cannot be found or is unavailable."""


def ensure_sqlite_products(db: Session) -> None:
    """Seed canonical Aura Skincare products into SQLite if missing."""
    existing_skus = {p.sku for p in db.query(Product).all()}
    added = False
    for item in CANONICAL_PRODUCTS:
        if item["sku"] not in existing_skus:
            db.add(Product(**item))
            added = True
    if added:
        db.commit()


def list_products(
    db: Session,
    search: str | None = None,
    available_only: bool = False,
) -> list[ProductOut]:
    """Fetch Aura Skincare product catalog from Supabase (when enabled and migrated) or SQLite."""
    items: list[ProductOut] | None = None
    if supabase_service.is_enabled():
        sb_rows = supabase_service.list_products()
        if sb_rows:
            items = [ProductOut.model_validate(r) for r in sb_rows]

    if items is None:
        ensure_sqlite_products(db)
        rows = db.query(Product).order_by(Product.sku.asc()).all()
        items = [ProductOut.model_validate(r) for r in rows]

    if available_only:
        items = [p for p in items if p.is_available and p.stock_quantity > 0]

    if search and search.strip():
        term = search.strip().lower()
        items = [
            p
            for p in items
            if term in p.name.lower()
            or term in p.sku.lower()
            or term in p.category.lower()
            or (p.description and term in p.description.lower())
        ]

    return items


def resolve_catalog_items(
    db: Session,
    requested_items: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    """Validate and resolve requested items against the authoritative product catalog."""
    if not requested_items:
        raise ProductResolutionError("At least one Aura Skincare product and quantity is required.")

    catalog = list_products(db, available_only=False)
    resolved: list[dict[str, Any]] = []

    for req in requested_items:
        raw_name = str(req.get("product_name") or req.get("name") or req.get("sku") or "").strip()
        try:
            qty = int(req.get("quantity") or 1)
        except (TypeError, ValueError) as exc:
            raise ProductResolutionError("Product quantity must be a positive whole number.") from exc

        if not raw_name:
            raise ProductResolutionError("Each order item must specify a product name.")
        if qty < 1 or qty > 50:
            raise ProductResolutionError(f"Quantity for '{raw_name}' must be between 1 and 50.")

        needle = raw_name.lower()
        match = next(
            (p for p in catalog if p.sku.lower() == needle or p.name.lower() == needle),
            None,
        )
        if match is None:
            partial_matches = [p for p in catalog if needle in p.name.lower() or p.name.lower() in needle]
            if len(partial_matches) == 1:
                match = partial_matches[0]
            elif len(partial_matches) > 1:
                names = ", ".join(p.name for p in partial_matches)
                raise ProductResolutionError(
                    f"'{raw_name}' matches multiple products ({names}). Please clarify which exact product the customer wants."
                )

        if match is None:
            available_names = ", ".join(p.name for p in catalog if p.is_available and p.stock_quantity > 0)
            raise ProductResolutionError(
                f"Product '{raw_name}' is not in the Aura Skincare catalog. Available products: {available_names}."
            )

        if not match.is_available or match.stock_quantity <= 0:
            raise ProductResolutionError(f"'{match.name}' is currently out of stock.")

        if qty > match.stock_quantity:
            raise ProductResolutionError(
                f"Only {match.stock_quantity} unit(s) of '{match.name}' are currently in stock."
            )

        resolved.append(
            {
                "sku": match.sku,
                "product_name": match.name,
                "quantity": qty,
                "unit_price": round(float(match.price_inr), 2),
            }
        )

    return resolved
