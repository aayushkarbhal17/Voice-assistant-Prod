from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.schemas.order import ProductOut
from app.services import product_service

router = APIRouter(prefix="/products", tags=["products"])


@router.get("", response_model=list[ProductOut])
def list_products_endpoint(
    search: str | None = Query(default=None, max_length=100),
    available_only: bool = Query(default=False),
    db: Session = Depends(get_db),
) -> list[ProductOut]:
    return product_service.list_products(db, search=search, available_only=available_only)
