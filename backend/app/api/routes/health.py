from fastapi import APIRouter, Depends
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.database import get_db
from app.services.policy_engine import PolicyEngine
from app.services.voice_provider import get_voice_provider

router = APIRouter(tags=["health"])


@router.get("/health")
def health_check(db: Session = Depends(get_db)) -> dict:
    db.execute(text("SELECT 1"))
    provider_status = get_voice_provider().get_status()
    return {
        "status": "ok",
        "app": settings.app_name,
        "environment": settings.app_env,
        "database": "connected",
        "voice_provider": {
            "name": provider_status.provider_name,
            "configured": provider_status.is_configured,
            "supports_realtime_audio": provider_status.supports_realtime_audio,
            "model": provider_status.model,
            "detail": provider_status.detail,
        },
        "policy_rules": PolicyEngine.POLICY_RULES,
    }
