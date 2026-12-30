from fastapi import APIRouter, Depends
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.database import get_db
from app.services import supabase_service
from app.services.live_session_manager import session_registry
from app.services.policy_engine import PolicyEngine
from app.services.voice_provider import get_voice_provider

router = APIRouter(tags=["health"])


@router.get("/health")
def health_check(db: Session = Depends(get_db)) -> dict:
    db.execute(text("SELECT 1"))
    provider_status = get_voice_provider().get_status()
    sb_ok, sb_detail = supabase_service.ping()
    return {
        "status": "ok",
        "app": settings.app_name,
        "environment": settings.app_env,
        "database": "connected",
        "supabase": {
            "configured": supabase_service.is_enabled(),
            "connected": sb_ok,
            "mode": "supabase" if supabase_service.is_enabled() else "sqlite_fallback",
            "detail": sb_detail,
        },
        "telephony": {
            "provider": "twilio",
            "configured": settings.twilio_configured,
            "detail": (
                "Twilio Voice live outbound manager bridge ready."
                if settings.twilio_configured
                else "Twilio Voice credentials or PUBLIC_WEBHOOK_BASE_URL not configured."
            ),
        },
        "active_sessions": len(session_registry.active_call_ids()),
        "silence_watchdog": {
            "enabled": settings.silence_auto_end_enabled,
            "checkin_seconds": settings.silence_checkin_seconds,
            "end_seconds": settings.silence_end_seconds,
        },
        "voice_provider": {
            "name": provider_status.provider_name,
            "configured": provider_status.is_configured,
            "supports_realtime_audio": provider_status.supports_realtime_audio,
            "model": provider_status.model,
            "detail": provider_status.detail,
        },
        "policy_rules": PolicyEngine.POLICY_RULES,
    }
