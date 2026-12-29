from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.schemas.voice_settings import (
    VoiceCatalogItem,
    VoicePreviewRequest,
    VoiceSettingsOut,
    VoiceSettingsUpdate,
)
from app.services import settings_service
from app.services.live_session_manager import session_registry
from app.services.voice_provider import (
    GeminiLiveVoiceProvider,
    VoiceProviderNotConfiguredError,
    get_voice_provider,
)

router = APIRouter(prefix="/settings", tags=["settings"])


@router.get("/voices", response_model=list[VoiceCatalogItem])
def list_available_voices_endpoint() -> list[VoiceCatalogItem]:
    return settings_service.VOICE_CATALOG


@router.get("/voice", response_model=VoiceSettingsOut)
def get_voice_settings_endpoint(db: Session = Depends(get_db)) -> VoiceSettingsOut:
    config = settings_service.get_voice_settings(db)
    return VoiceSettingsOut.model_validate(config)


@router.put("/voice", response_model=VoiceSettingsOut)
async def update_voice_settings_endpoint(
    payload: VoiceSettingsUpdate,
    db: Session = Depends(get_db),
) -> VoiceSettingsOut:
    try:
        config = settings_service.update_voice_settings(db, payload)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)) from exc

    await session_registry.broadcast_settings_update(config)
    return VoiceSettingsOut.model_validate(config)


@router.post("/voice/reset", response_model=VoiceSettingsOut)
async def reset_voice_settings_endpoint(db: Session = Depends(get_db)) -> VoiceSettingsOut:
    config = settings_service.reset_voice_settings(db)
    await session_registry.broadcast_settings_update(config)
    return VoiceSettingsOut.model_validate(config)


@router.post("/voice/preview")
async def preview_voice_endpoint(payload: VoicePreviewRequest) -> Response:
    provider = get_voice_provider()
    if not isinstance(provider, GeminiLiveVoiceProvider):
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Voice preview requires Gemini Live provider to be enabled.",
        )

    try:
        wav_bytes = await provider.generate_voice_preview_wav(
            voice_name=payload.voice_name,
            tone=payload.tone,
            language_mode=payload.language_mode,
        )
    except VoiceProviderNotConfiguredError as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"Gemini voice preview failed: {exc}",
        ) from exc

    return Response(content=wav_bytes, media_type="audio/wav")
