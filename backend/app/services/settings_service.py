from datetime import datetime, timezone
from sqlalchemy.orm import Session

from app.models.voice_settings import VoiceSettings
from app.schemas.voice_settings import VoiceSettingsUpdate


def get_voice_settings(db: Session) -> VoiceSettings:
    config = db.query(VoiceSettings).filter(VoiceSettings.id == 1).first()
    if config is None:
        config = VoiceSettings(id=1)
        db.add(config)
        db.commit()
        db.refresh(config)
    return config


def update_voice_settings(db: Session, payload: VoiceSettingsUpdate) -> VoiceSettings:
    config = get_voice_settings(db)
    update_data = payload.model_dump(exclude_unset=True)

    for field, value in update_data.items():
        if field == "supported_languages" and value is not None:
            cleaned = [lang.strip() for lang in value if lang.strip()]
            if not cleaned:
                raise ValueError("supported_languages must contain at least one valid language code.")
            setattr(config, field, cleaned)
        else:
            setattr(config, field, value)

    if config.default_language not in config.supported_languages:
        config.supported_languages = [config.default_language, *config.supported_languages]

    config.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(config)
    return config
