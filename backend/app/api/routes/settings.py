from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.schemas.voice_settings import VoiceSettingsOut, VoiceSettingsUpdate
from app.services import settings_service

router = APIRouter(prefix="/settings", tags=["settings"])


@router.get("/voice", response_model=VoiceSettingsOut)
def get_voice_settings_endpoint(db: Session = Depends(get_db)) -> VoiceSettingsOut:
    config = settings_service.get_voice_settings(db)
    return VoiceSettingsOut.model_validate(config)


@router.put("/voice", response_model=VoiceSettingsOut)
def update_voice_settings_endpoint(
    payload: VoiceSettingsUpdate,
    db: Session = Depends(get_db),
) -> VoiceSettingsOut:
    try:
        config = settings_service.update_voice_settings(db, payload)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)) from exc
    return VoiceSettingsOut.model_validate(config)
