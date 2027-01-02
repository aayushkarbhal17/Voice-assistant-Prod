from datetime import datetime, timezone
import re
from sqlalchemy.orm import Session

from app.core.config import settings
from app.models.voice_settings import VoiceSettings
from app.schemas.voice_settings import VoiceCatalogItem, VoiceSettingsUpdate

LEGACY_TONE_MAP = {
    "warm_professional": "friendly",
    "concise_efficient": "formal",
    "empathetic_support": "empathetic",
}

LEGACY_VOICE_MAP = {
    "Aria-Warm": "Aoede",
    "Aria-Crisp": "Puck",
    "Aria-Calm": "Kore",
}

LEGACY_LANG_MAP = {
    "en-IN": "en",
    "hi-IN": "hi",
}

VOICE_CATALOG: list[VoiceCatalogItem] = [
    VoiceCatalogItem(
        id="Aoede",
        label="Aoede — Warm & Natural",
        description="Balanced, expressive conversational voice suited to skincare care guidance.",
    ),
    VoiceCatalogItem(
        id="Kore",
        label="Kore — Calm & Composed",
        description="Steady, reassuring voice ideal for order resolution and empathetic support.",
    ),
    VoiceCatalogItem(
        id="Puck",
        label="Puck — Crisp & Energetic",
        description="Clear, brisk cadence suited for quick status lookups.",
    ),
    VoiceCatalogItem(
        id="Charon",
        label="Charon — Grounded & Formal",
        description="Measured, authoritative tone for formal concierge interactions.",
    ),
]


LEGACY_GREETING_MESSAGES = (
    "Hello, welcome to Aura Skincare. I am Aria—how may I assist you with your order today?",
    "Hi, I'm Sam from Aura Skincare. How can I help you today?",
    "Hi, I'm Aria from Aura Skincare. How can I help you today?",
)
DEFAULT_GREETING_MESSAGE = "Hi, I'm Your Ai Assistant from Aura Skincare. How can I help you today?"


def _normalize_legacy_settings(config: VoiceSettings) -> bool:
    changed = False
    if config.agent_name in ("Sam", "Aria"):
        config.agent_name = "Your Ai Assistant"
        changed = True
    if config.greeting_message in LEGACY_GREETING_MESSAGES:
        config.greeting_message = DEFAULT_GREETING_MESSAGE
        changed = True
    if config.tone in LEGACY_TONE_MAP:
        config.tone = LEGACY_TONE_MAP[config.tone]
        changed = True
    if config.voice_name in LEGACY_VOICE_MAP:
        config.voice_name = LEGACY_VOICE_MAP[config.voice_name]
        changed = True
    if config.language_mode in LEGACY_LANG_MAP:
        config.language_mode = LEGACY_LANG_MAP[config.language_mode]
        changed = True
    if config.speaking_rate > 1.3:
        config.speaking_rate = 1.3
        changed = True
    elif config.speaking_rate < 0.7:
        config.speaking_rate = 0.7
        changed = True
    if config.supported_languages == ["en-IN", "hi-IN", "ta-IN", "bn-IN"]:
        config.supported_languages = ["auto", "en", "hi", "hinglish"]
        config.default_language = "auto"
        config.language_mode = "auto"
        changed = True
    return changed


def get_voice_settings(db: Session) -> VoiceSettings:
    config = db.query(VoiceSettings).filter(VoiceSettings.id == 1).first()
    if config is None:
        config = VoiceSettings(id=1)
        db.add(config)
        db.commit()
        db.refresh(config)
    elif _normalize_legacy_settings(config):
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

    if "language_mode" in update_data and update_data["language_mode"] is not None:
        config.default_language = update_data["language_mode"]
    elif "default_language" in update_data and update_data["default_language"] is not None:
        mapped = LEGACY_LANG_MAP.get(config.default_language, config.default_language)
        if mapped in ("auto", "en", "hi", "hinglish"):
            config.language_mode = mapped

    if config.default_language not in config.supported_languages:
        config.supported_languages = [config.default_language, *config.supported_languages]

    config.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(config)
    return config


def normalize_manager_phone(raw_phone: str) -> str:
    cleaned = re.sub(r"[\s\-()]+", "", (raw_phone or "").strip())
    digits = re.sub(r"\D", "", cleaned)
    if len(digits) < 10 or len(digits) > 15:
        raise ValueError("Manager phone number must contain 10 to 15 digits.")
    if cleaned.startswith("+"):
        return f"+{digits}"
    return digits


def to_e164_phone(raw_phone: str) -> str:
    cleaned = re.sub(r"[\s\-()]+", "", (raw_phone or "").strip())
    digits = re.sub(r"\D", "", cleaned)
    if cleaned.startswith("+") and len(digits) >= 10:
        return f"+{digits}"
    if len(digits) == 10:
        return f"+91{digits}"
    if len(digits) > 10:
        return f"+{digits}"
    raise ValueError("Cannot convert incomplete phone number to E.164 format.")


def update_manager_phone(db: Session, manager_phone: str) -> VoiceSettings:
    config = get_voice_settings(db)
    config.manager_phone = normalize_manager_phone(manager_phone)
    config.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(config)
    return config


def reset_voice_settings(db: Session) -> VoiceSettings:
    config = get_voice_settings(db)
    config.agent_name = "Your Ai Assistant"
    config.brand_name = "Aura Skincare"
    config.is_active = True
    config.default_language = "auto"
    config.language_mode = "auto"
    config.supported_languages = ["auto", "en", "hi", "hinglish"]
    config.voice_name = "Aoede"
    config.speaking_rate = 1.0
    config.tone = "friendly"
    config.reply_length = "short"
    config.greeting_message = DEFAULT_GREETING_MESSAGE
    config.custom_instructions = ""
    config.handoff_enabled = True
    config.manager_phone = settings.default_manager_phone
    config.max_call_duration_seconds = 600
    config.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(config)
    return config
