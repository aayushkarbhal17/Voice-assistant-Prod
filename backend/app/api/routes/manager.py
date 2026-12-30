from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from app.core.auth import ManagerPrincipal, require_manager
from app.core.database import get_db
from app.schemas.order import (
    OrderAuditLogOut,
    OrderCancelRequest,
    OrderCreateRequest,
    OrderDetailResponse,
    OrderOut,
    OrderStatsOut,
    OrderStatusUpdateRequest,
    OrderUpdateRequest,
)
from app.services import order_service, supabase_service
from app.services.order_service import OrderNotFoundError, OrderValidationError
from app.services.policy_engine import PolicyEngine

router = APIRouter(prefix="/manager", tags=["manager"])


@router.get("/me")
def get_current_manager(manager: ManagerPrincipal = Depends(require_manager)) -> dict:
    return {
        "authenticated": True,
        "manager": manager.model_dump(),
        "storage_mode": "supabase" if supabase_service.is_enabled() else "sqlite",
    }


@router.get("/orders/stats", response_model=OrderStatsOut)
def get_manager_order_stats(
    _: ManagerPrincipal = Depends(require_manager),
    db: Session = Depends(get_db),
) -> OrderStatsOut:
    return order_service.get_order_stats(db)


@router.get("/orders", response_model=list[OrderOut])
def manager_list_orders(
    order_status: str | None = Query(default=None),
    payment_status: str | None = Query(default=None),
    search: str | None = Query(default=None, max_length=120),
    _: ManagerPrincipal = Depends(require_manager),
    db: Session = Depends(get_db),
) -> list[OrderOut]:
    return order_service.list_orders(
        db,
        status=order_status,
        payment_status=payment_status,
        search=search,
    )


@router.post("/orders", response_model=OrderDetailResponse, status_code=status.HTTP_201_CREATED)
def manager_create_order(
    payload: OrderCreateRequest,
    manager: ManagerPrincipal = Depends(require_manager),
    db: Session = Depends(get_db),
) -> OrderDetailResponse:
    actor = f"manager:{manager.email}" if manager.email else f"manager:{manager.user_id}"
    try:
        created = order_service.create_order(db, payload, actor=actor, actor_role="manager")
    except OrderValidationError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    return OrderDetailResponse(
        order=created,
        policy_summary=PolicyEngine.evaluate_order(created),
        audit_logs=order_service.list_audit_logs(db, created.order_id),
    )


@router.get("/orders/{order_ref}", response_model=OrderDetailResponse)
def manager_get_order(
    order_ref: str,
    _: ManagerPrincipal = Depends(require_manager),
    db: Session = Depends(get_db),
) -> OrderDetailResponse:
    try:
        order = order_service.get_order_by_id(db, order_ref)
    except OrderNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc

    return OrderDetailResponse(
        order=order,
        policy_summary=PolicyEngine.evaluate_order(order),
        audit_logs=order_service.list_audit_logs(db, order.order_id),
    )


@router.patch("/orders/{order_ref}", response_model=OrderDetailResponse)
def manager_update_order(
    order_ref: str,
    payload: OrderUpdateRequest,
    manager: ManagerPrincipal = Depends(require_manager),
    db: Session = Depends(get_db),
) -> OrderDetailResponse:
    actor = f"manager:{manager.email}" if manager.email else f"manager:{manager.user_id}"
    try:
        updated = order_service.update_order(
            db, order_ref=order_ref, payload=payload, actor=actor, actor_role="manager"
        )
    except OrderNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    except OrderValidationError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    return OrderDetailResponse(
        order=updated,
        policy_summary=PolicyEngine.evaluate_order(updated),
        audit_logs=order_service.list_audit_logs(db, updated.order_id),
    )


@router.patch("/orders/{order_ref}/status", response_model=OrderDetailResponse)
def manager_update_order_status(
    order_ref: str,
    payload: OrderStatusUpdateRequest,
    manager: ManagerPrincipal = Depends(require_manager),
    db: Session = Depends(get_db),
) -> OrderDetailResponse:
    actor = f"manager:{manager.email}" if manager.email else f"manager:{manager.user_id}"
    try:
        updated = order_service.update_order_status(
            db=db,
            order_ref=order_ref,
            new_status=payload.new_status,
            actor=actor,
            actor_role="manager",
            tracking_number=payload.tracking_number,
            courier_name=payload.courier_name,
            notes=payload.notes,
        )
    except OrderNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    except OrderValidationError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    return OrderDetailResponse(
        order=updated,
        policy_summary=PolicyEngine.evaluate_order(updated),
        audit_logs=order_service.list_audit_logs(db, updated.order_id),
    )


@router.post("/orders/{order_ref}/cancel", response_model=OrderDetailResponse)
def manager_cancel_order(
    order_ref: str,
    payload: OrderCancelRequest,
    manager: ManagerPrincipal = Depends(require_manager),
    db: Session = Depends(get_db),
) -> OrderDetailResponse:
    actor = f"manager:{manager.email}" if manager.email else f"manager:{manager.user_id}"
    try:
        updated, _ = order_service.cancel_order(
            db=db,
            order_ref=order_ref,
            actor=actor,
            actor_role="manager",
            reason=payload.reason,
        )
    except OrderNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    except OrderValidationError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    return OrderDetailResponse(
        order=updated,
        policy_summary=PolicyEngine.evaluate_order(updated),
        audit_logs=order_service.list_audit_logs(db, updated.order_id),
    )


@router.get("/orders/{order_ref}/audit-logs", response_model=list[OrderAuditLogOut])
def manager_get_audit_logs(
    order_ref: str,
    _: ManagerPrincipal = Depends(require_manager),
    db: Session = Depends(get_db),
) -> list[OrderAuditLogOut]:
    try:
        order = order_service.get_order_by_id(db, order_ref)
    except OrderNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    return order_service.list_audit_logs(db, order.order_id)
