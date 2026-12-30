from __future__ import annotations

from datetime import datetime, timezone
import logging
from typing import Any
import uuid
from sqlalchemy.orm import Session

from app.models.escalation import ManagerEscalation
from app.schemas.escalation import ManagerEscalationOut
from app.services import supabase_service

logger = logging.getLogger("aria.escalations")

ACTIVE_ESCALATION_STATUSES = ("Pending", "Calling", "Connected")


class DuplicateEscalationError(Exception):
    """Raised when an escalation is already active for the same call session."""

    def __init__(self, existing: ManagerEscalationOut) -> None:
        super().__init__(f"Escalation {existing.id} already active for session {existing.call_session_id}.")
        self.existing = existing


class EscalationNotFoundError(Exception):
    """Raised when an escalation record cannot be found."""


def _map_supabase_escalation(row: dict[str, Any]) -> ManagerEscalationOut:
    return ManagerEscalationOut.model_validate(row)


def get_active_escalation_for_session(
    db: Session, call_session_id: str
) -> ManagerEscalationOut | None:
    if supabase_service.is_enabled():
        try:
            client = supabase_service.get_client()
            resp = (
                client.table("manager_escalations")
                .select("*")
                .eq("call_session_id", call_session_id)
                .order("created_at", desc=True)
                .limit(5)
                .execute()
            )
            for row in resp.data or []:
                if row.get("status") in ACTIVE_ESCALATION_STATUSES:
                    return _map_supabase_escalation(row)
            return None
        except Exception as exc:
            logger.warning("Supabase active escalation check fallback error: %s", exc)

    row = (
        db.query(ManagerEscalation)
        .filter(
            ManagerEscalation.call_session_id == call_session_id,
            ManagerEscalation.status.in_(ACTIVE_ESCALATION_STATUSES),
        )
        .order_by(ManagerEscalation.created_at.desc())
        .first()
    )
    return ManagerEscalationOut.model_validate(row) if row else None


def create_escalation(
    db: Session,
    *,
    customer_name: str | None,
    customer_phone: str | None,
    order_number: str | None,
    issue_summary: str,
    escalation_reason: str,
    customer_consent: bool,
    manager_phone: str,
    call_session_id: str,
    status: str = "Pending",
    call_outcome: str | None = None,
) -> ManagerEscalationOut:
    existing = get_active_escalation_for_session(db, call_session_id)
    if existing is not None:
        raise DuplicateEscalationError(existing)

    now = datetime.now(timezone.utc)
    if supabase_service.is_enabled():
        try:
            client = supabase_service.get_client()
            payload = {
                "customer_name": customer_name,
                "customer_phone": customer_phone,
                "order_number": order_number,
                "issue_summary": issue_summary,
                "escalation_reason": escalation_reason,
                "customer_consent": bool(customer_consent),
                "status": status,
                "manager_phone": manager_phone,
                "call_session_id": call_session_id,
                "call_outcome": call_outcome,
            }
            resp = client.table("manager_escalations").insert(payload).execute()
            rows = resp.data or []
            if rows:
                return _map_supabase_escalation(rows[0])
        except Exception as exc:
            logger.error("Failed inserting manager_escalations in Supabase (%s); falling back to SQLite.", exc)

    rec = ManagerEscalation(
        id=str(uuid.uuid4()),
        customer_name=customer_name,
        customer_phone=customer_phone,
        order_number=order_number,
        issue_summary=issue_summary,
        escalation_reason=escalation_reason,
        customer_consent=bool(customer_consent),
        status=status,
        manager_phone=manager_phone,
        call_session_id=call_session_id,
        call_outcome=call_outcome,
        created_at=now,
        updated_at=now,
    )
    db.add(rec)
    db.commit()
    db.refresh(rec)
    return ManagerEscalationOut.model_validate(rec)


def get_escalation(db: Session, escalation_id: str) -> ManagerEscalationOut:
    if supabase_service.is_enabled():
        try:
            client = supabase_service.get_client()
            resp = (
                client.table("manager_escalations")
                .select("*")
                .eq("id", escalation_id)
                .limit(1)
                .execute()
            )
            rows = resp.data or []
            if rows:
                return _map_supabase_escalation(rows[0])
        except Exception as exc:
            logger.warning("Supabase get_escalation error: %s", exc)

    rec = db.query(ManagerEscalation).filter(ManagerEscalation.id == escalation_id).first()
    if rec is None:
        raise EscalationNotFoundError(f"Escalation '{escalation_id}' not found.")
    return ManagerEscalationOut.model_validate(rec)


def update_escalation(
    db: Session,
    escalation_id: str,
    *,
    status: str | None = None,
    telephony_call_sid: str | None = None,
    call_outcome: str | None = None,
    resolution_notes: str | None = None,
    connected_at: datetime | None = None,
    ended_at: datetime | None = None,
) -> ManagerEscalationOut:
    updates: dict[str, Any] = {}
    if status is not None:
        updates["status"] = status
    if telephony_call_sid is not None:
        updates["telephony_call_sid"] = telephony_call_sid
    if call_outcome is not None:
        updates["call_outcome"] = call_outcome
    if resolution_notes is not None:
        updates["resolution_notes"] = resolution_notes
    if connected_at is not None:
        updates["connected_at"] = connected_at.isoformat()
    if ended_at is not None:
        updates["ended_at"] = ended_at.isoformat()

    if supabase_service.is_enabled():
        try:
            client = supabase_service.get_client()
            resp = (
                client.table("manager_escalations")
                .update(updates)
                .eq("id", escalation_id)
                .execute()
            )
            rows = resp.data or []
            if rows:
                return _map_supabase_escalation(rows[0])
        except Exception as exc:
            logger.warning("Supabase update_escalation fallback error: %s", exc)

    rec = db.query(ManagerEscalation).filter(ManagerEscalation.id == escalation_id).first()
    if rec is None:
        raise EscalationNotFoundError(f"Escalation '{escalation_id}' not found.")

    if status is not None:
        rec.status = status
    if telephony_call_sid is not None:
        rec.telephony_call_sid = telephony_call_sid
    if call_outcome is not None:
        rec.call_outcome = call_outcome
    if resolution_notes is not None:
        rec.resolution_notes = resolution_notes
    if connected_at is not None:
        rec.connected_at = connected_at
    if ended_at is not None:
        rec.ended_at = ended_at
    rec.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(rec)
    return ManagerEscalationOut.model_validate(rec)


def list_escalations(
    db: Session,
    *,
    status: str | None = None,
    limit: int = 50,
) -> list[ManagerEscalationOut]:
    if supabase_service.is_enabled():
        try:
            client = supabase_service.get_client()
            query = client.table("manager_escalations").select("*").order("created_at", desc=True).limit(limit)
            if status and status.strip().lower() != "all":
                query = query.eq("status", status.strip())
            resp = query.execute()
            return [_map_supabase_escalation(r) for r in (resp.data or [])]
        except Exception as exc:
            logger.warning("Supabase list_escalations fallback error: %s", exc)

    query = db.query(ManagerEscalation)
    if status and status.strip().lower() != "all":
        query = query.filter(ManagerEscalation.status == status.strip())
    rows = query.order_by(ManagerEscalation.created_at.desc()).limit(limit).all()
    return [ManagerEscalationOut.model_validate(r) for r in rows]
