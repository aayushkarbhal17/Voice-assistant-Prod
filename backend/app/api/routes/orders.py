from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from app.core.auth import ManagerPrincipal, require_manager_when_supabase_enabled
from app.core.database import get_db
from app.schemas.order import OrderDetailResponse, OrderOut
from app.services import order_service
from app.services.order_service import OrderNotFoundError
from app.services.policy_engine import PolicyEngine

router = APIRouter(prefix="/orders", tags=["orders"])


@router.get("", response_model=list[OrderOut])
def list_orders_endpoint(
    order_status: str | None = Query(default=None, alias="status"),
    payment_status: str | None = Query(default=None),
    search: str | None = Query(default=None, max_length=100),
    _: ManagerPrincipal | None = Depends(require_manager_when_supabase_enabled),
    db: Session = Depends(get_db),
) -> list[OrderOut]:
    return order_service.list_orders(
        db,
        status=order_status,
        payment_status=payment_status,
        search=search,
    )


@router.get("/{order_id}", response_model=OrderDetailResponse)
def get_order_endpoint(
    order_id: str,
    _: ManagerPrincipal | None = Depends(require_manager_when_supabase_enabled),
    db: Session = Depends(get_db),
) -> OrderDetailResponse:
    try:
        order = order_service.get_order_by_id(db, order_id)
    except OrderNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc

    policy_summary = PolicyEngine.evaluate_order(order)
    audit_logs = order_service.list_audit_logs(db, order.order_id)
    return OrderDetailResponse(
        order=order,
        policy_summary=policy_summary,
        audit_logs=audit_logs,
    )
