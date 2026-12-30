from __future__ import annotations

import logging
from fastapi import Header, HTTPException, status
import jwt
from pydantic import BaseModel

from app.core.config import settings
from app.services import supabase_service
from app.services.supabase_service import ManagerAuthorizationError, SupabaseAuthError

logger = logging.getLogger("aria.auth")


class ManagerPrincipal(BaseModel):
    user_id: str
    email: str
    role: str = "manager"
    full_name: str | None = None


def _extract_bearer(authorization: str | None) -> str:
    if not authorization or not authorization.strip():
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Manager authentication required (missing Authorization Bearer token).",
            headers={"WWW-Authenticate": "Bearer"},
        )
    parts = authorization.strip().split(" ", 1)
    if len(parts) != 2 or parts[0].lower() != "bearer" or not parts[1].strip():
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid Authorization header format. Expected 'Bearer <token>'.",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return parts[1].strip()


def _verify_local_hs256_token(token: str) -> ManagerPrincipal:
    secret = settings.supabase_jwt_secret.strip()
    if not secret:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Supabase Auth is not configured on this server.",
        )
    try:
        payload = jwt.decode(
            token,
            secret,
            algorithms=["HS256"],
            options={"verify_aud": False},
        )
    except jwt.PyJWTError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired access token.",
            headers={"WWW-Authenticate": "Bearer"},
        ) from exc

    app_meta = payload.get("app_metadata") or {}
    role = str(app_meta.get("role") or "").lower()
    if role not in ("manager", "admin"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access denied: manager authorization is required.",
        )

    user_meta = payload.get("user_metadata") or {}
    return ManagerPrincipal(
        user_id=str(payload.get("sub") or ""),
        email=str(payload.get("email") or ""),
        role=role,
        full_name=user_meta.get("full_name") if isinstance(user_meta, dict) else None,
    )


def verify_manager_access_token(token: str) -> ManagerPrincipal:
    if supabase_service.is_enabled():
        try:
            info = supabase_service.verify_manager_jwt(token)
            return ManagerPrincipal(**info)
        except SupabaseAuthError as exc:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail=str(exc),
                headers={"WWW-Authenticate": "Bearer"},
            ) from exc
        except ManagerAuthorizationError as exc:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=str(exc),
            ) from exc

    return _verify_local_hs256_token(token)


def require_manager(authorization: str | None = Header(default=None)) -> ManagerPrincipal:
    """FastAPI dependency protecting all manager routes."""
    token = _extract_bearer(authorization)
    return verify_manager_access_token(token)


def require_manager_when_supabase_enabled(
    authorization: str | None = Header(default=None),
) -> ManagerPrincipal | None:
    """Protect /orders endpoints whenever Supabase Auth/DB is active."""
    if not supabase_service.is_enabled() and not settings.supabase_jwt_secret.strip():
        return None
    token = _extract_bearer(authorization)
    return verify_manager_access_token(token)
