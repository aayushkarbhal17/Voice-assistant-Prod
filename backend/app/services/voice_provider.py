from abc import ABC, abstractmethod
from dataclasses import dataclass

from app.core.config import settings


class VoiceProviderNotConfiguredError(RuntimeError):
    """Raised when attempting a live voice stream without a configured provider."""


@dataclass(frozen=True)
class VoiceProviderStatus:
    provider_name: str
    is_configured: bool
    supports_realtime_audio: bool
    detail: str


@dataclass(frozen=True)
class VoiceSessionConfig:
    call_id: str
    language: str
    voice_name: str
    speaking_rate: float
    tone: str
    greeting_message: str
    custom_instructions: str


class VoiceProviderAdapter(ABC):
    """Abstract interface for real-time voice AI provider integrations (Phase 2)."""

    @property
    @abstractmethod
    def name(self) -> str:
        """Unique identifier of the voice provider."""

    @abstractmethod
    def get_status(self) -> VoiceProviderStatus:
        """Return whether the provider is configured and ready for live audio."""

    @abstractmethod
    async def open_session(self, session_config: VoiceSessionConfig) -> None:
        """Establish a live bidirectional voice session with the upstream provider."""

    @abstractmethod
    async def send_audio_chunk(self, call_id: str, audio_bytes: bytes) -> None:
        """Forward customer PCM/Opus audio bytes to the upstream voice provider."""

    @abstractmethod
    async def close_session(self, call_id: str) -> None:
        """Close an active upstream voice provider session."""


class UnconfiguredVoiceProvider(VoiceProviderAdapter):
    """Honest fallback adapter used in Phase 1 before a real voice API is wired."""

    @property
    def name(self) -> str:
        return settings.voice_provider or "unconfigured"

    def get_status(self) -> VoiceProviderStatus:
        return VoiceProviderStatus(
            provider_name=self.name,
            is_configured=False,
            supports_realtime_audio=False,
            detail="Voice provider not connected (Phase 1 foundation). Configure VOICE_PROVIDER and VOICE_API_KEY in backend .env for Phase 2 live audio.",
        )

    async def open_session(self, session_config: VoiceSessionConfig) -> None:
        raise VoiceProviderNotConfiguredError(
            "Cannot open live voice stream: no real-time voice provider is configured yet."
        )

    async def send_audio_chunk(self, call_id: str, audio_bytes: bytes) -> None:
        raise VoiceProviderNotConfiguredError(
            "Cannot process audio chunk: no real-time voice provider is configured yet."
        )

    async def close_session(self, call_id: str) -> None:
        return None


def get_voice_provider() -> VoiceProviderAdapter:
    """Resolve the active voice provider adapter from backend environment configuration."""
    provider = (settings.voice_provider or "unconfigured").strip().lower()
    if provider in ("", "unconfigured", "none"):
        return UnconfiguredVoiceProvider()

    # Additional real provider adapters (e.g. Gemini Live, OpenAI Realtime, etc.) will be registered here in Phase 2.
    return UnconfiguredVoiceProvider()
