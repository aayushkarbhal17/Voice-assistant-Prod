from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.schemas.order import OrderDetailResponse, OrderOut
from app.services import order_service
from app.services.order_service import OrderNotFoundError
from app.services.policy_engine import PolicyEngine

router = APIRouter(prefix="/orders", tags=["orders"])


@router.get("", response_model=list[OrderOut])
def list_orders_endpoint(
    order_status: str | None = Query(default=None, alias="status"),
    search: str | None = Query(default=None, max_length=100),
    db: Session = Depends(get_db),
) -> list[OrderOut]:
    orders = order_service.list_orders(db, status=order_status, search=search)
    return [OrderOut.model_validate(o) for o in orders]


@router.get("/{order_id}", response_model=OrderDetailResponse)
def get_order_endpoint(order_id: str, db: Session = Depends(get_db)) -> OrderDetailResponse:
    try:
        order = order_service.get_order_by_id(db, order_id)
    except OrderNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc

    policy_summary = PolicyEngine.evaluate_order(order)
    return OrderDetailResponse(
        order=OrderOut.model_validate(order),
        policy_summary=policy_summary,
    )
