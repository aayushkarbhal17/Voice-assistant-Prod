from datetime import datetime, timezone
import logging
from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.core.auth import ManagerPrincipal, require_manager
from app.core.config import settings
from app.core.database import get_db
from app.schemas.escalation import EscalationResolveRequest, ManagerEscalationOut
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
from app.schemas.voice_settings import ManagerPhoneUpdate
from app.services import escalation_service, order_service, settings_service, supabase_service
from app.services.escalation_service import EscalationNotFoundError
from app.services.order_service import OrderNotFoundError, OrderValidationError
from app.services.policy_engine import PolicyEngine
from app.services.supabase_service import (
    ManagerAuthorizationError,
    SupabaseAuthError,
    SupabaseServiceError,
)

logger = logging.getLogger("aria.manager")

router = APIRouter(prefix="/manager", tags=["manager"])


class ManagerLoginRequest(BaseModel):
    email: str = Field(min_length=3, max_length=160)
    password: str = Field(min_length=1, max_length=256)


@router.post("/login")
def manager_login(payload: ManagerLoginRequest) -> dict:
    """Authenticate an authorized manager via Supabase Auth through the backend."""
    if not supabase_service.is_enabled():
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Supabase Auth is not configured on this backend.",
        )

    try:
        session_info = supabase_service.sign_in_manager(payload.email, payload.password)
    except SupabaseAuthError as exc:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail=str(exc)) from exc
    except ManagerAuthorizationError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc
    except SupabaseServiceError as exc:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=str(exc)) from exc

    logger.info("Manager login succeeded for email=%s", session_info["manager"]["email"])
    return {
        "authenticated": True,
        "access_token": session_info["access_token"],
        "refresh_token": session_info["refresh_token"],
        "expires_in": session_info["expires_in"],
        "token_type": session_info["token_type"],
        "manager": session_info["manager"],
        "storage_mode": "supabase",
    }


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


# ----------------------------------------------------------------------------
# Live Manager Escalations & Telephony Configuration (Manager-Protected)
# ----------------------------------------------------------------------------


@router.get("/escalations", response_model=list[ManagerEscalationOut])
def manager_list_escalations(
    status_filter: str | None = Query(default=None, alias="status"),
    limit: int = Query(default=50, ge=1, le=200),
    _: ManagerPrincipal = Depends(require_manager),
    db: Session = Depends(get_db),
) -> list[ManagerEscalationOut]:
    return escalation_service.list_escalations(db, status=status_filter, limit=limit)


@router.get("/escalations/{escalation_id}", response_model=ManagerEscalationOut)
def manager_get_escalation(
    escalation_id: str,
    _: ManagerPrincipal = Depends(require_manager),
    db: Session = Depends(get_db),
) -> ManagerEscalationOut:
    try:
        return escalation_service.get_escalation(db, escalation_id)
    except EscalationNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc


@router.post("/escalations/{escalation_id}/resolve", response_model=ManagerEscalationOut)
def manager_resolve_escalation(
    escalation_id: str,
    payload: EscalationResolveRequest,
    manager: ManagerPrincipal = Depends(require_manager),
    db: Session = Depends(get_db),
) -> ManagerEscalationOut:
    try:
        esc = escalation_service.get_escalation(db, escalation_id)
    except EscalationNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc

    note = payload.resolution_notes.strip() if payload.resolution_notes else None
    actor_note = f"Resolved by {manager.email}" + (f": {note}" if note else "")
    return escalation_service.update_escalation(
        db,
        esc.id,
        status="Resolved",
        resolution_notes=actor_note,
        ended_at=esc.ended_at or datetime.now(timezone.utc),
    )


@router.get("/settings/escalation-phone")
def get_manager_escalation_phone(
    _: ManagerPrincipal = Depends(require_manager),
    db: Session = Depends(get_db),
) -> dict:
    cfg = settings_service.get_voice_settings(db)
    return {
        "manager_phone": cfg.manager_phone,
        "handoff_enabled": cfg.handoff_enabled,
        "twilio_configured": settings.twilio_configured,
        "call_timeout_seconds": settings.manager_call_timeout_seconds,
    }


@router.put("/settings/escalation-phone")
def update_manager_escalation_phone(
    payload: ManagerPhoneUpdate,
    _: ManagerPrincipal = Depends(require_manager),
    db: Session = Depends(get_db),
) -> dict:
    try:
        cfg = settings_service.update_manager_phone(db, payload.manager_phone)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)) from exc

    return {
        "manager_phone": cfg.manager_phone,
        "handoff_enabled": cfg.handoff_enabled,
        "twilio_configured": settings.twilio_configured,
        "updated_at": cfg.updated_at.isoformat(),
    }
