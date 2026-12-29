from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.schemas.call import (
    CallCreateRequest,
    CallDetailOut,
    CallEndRequest,
    CallOut,
    DashboardMetricsOut,
)
from app.services import call_service
from app.services.call_service import CallNotFoundError
from app.services.order_service import OrderNotFoundError

router = APIRouter(prefix="/calls", tags=["calls"])


@router.get("/metrics", response_model=DashboardMetricsOut)
def get_dashboard_metrics_endpoint(db: Session = Depends(get_db)) -> DashboardMetricsOut:
    return call_service.get_dashboard_metrics(db)


@router.get("/active", response_model=list[CallOut])
def list_active_calls_endpoint(db: Session = Depends(get_db)) -> list[CallOut]:
    calls = call_service.list_active_calls(db)
    return [CallOut.model_validate(c) for c in calls]


@router.get("", response_model=list[CallOut])
def list_calls_endpoint(
    limit: int = Query(default=50, ge=1, le=200),
    db: Session = Depends(get_db),
) -> list[CallOut]:
    calls = call_service.list_calls(db, limit=limit)
    return [CallOut.model_validate(c) for c in calls]


@router.post("", response_model=CallDetailOut, status_code=status.HTTP_201_CREATED)
def create_call_endpoint(
    payload: CallCreateRequest,
    db: Session = Depends(get_db),
) -> CallDetailOut:
    try:
        call = call_service.create_call(db, payload)
    except OrderNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    return CallDetailOut.model_validate(call)


@router.get("/{call_id}", response_model=CallDetailOut)
def get_call_detail_endpoint(call_id: str, db: Session = Depends(get_db)) -> CallDetailOut:
    try:
        call = call_service.get_call_detail(db, call_id)
    except CallNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    return CallDetailOut.model_validate(call)


@router.post("/{call_id}/end", response_model=CallDetailOut)
def end_call_endpoint(
    call_id: str,
    payload: CallEndRequest,
    db: Session = Depends(get_db),
) -> CallDetailOut:
    try:
        call = call_service.end_call(db, call_id, payload)
    except CallNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    return CallDetailOut.model_validate(call)
