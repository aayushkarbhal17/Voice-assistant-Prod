from abc import ABC, abstractmethod
from dataclasses import dataclass
import io
import logging
import wave
from google import genai
from google.genai import types

from app.core.config import settings

logger = logging.getLogger("aria.voice_provider")


class VoiceProviderNotConfiguredError(RuntimeError):
    """Raised when attempting a live voice stream or preview without an API key."""


@dataclass(frozen=True)
class VoiceProviderStatus:
    provider_name: str
    is_configured: bool
    supports_realtime_audio: bool
    model: str
    detail: str


class VoiceProviderAdapter(ABC):
    """Abstract interface for real-time voice AI provider integrations."""

    @property
    @abstractmethod
    def name(self) -> str:
        """Unique identifier of the voice provider."""

    @abstractmethod
    def get_status(self) -> VoiceProviderStatus:
        """Return whether the provider is configured and ready for live audio."""


class GeminiLiveVoiceProvider(VoiceProviderAdapter):
    """Real Google Gemini Live API adapter powered by google-genai."""

    @property
    def name(self) -> str:
        return "gemini_live"

    def get_status(self) -> VoiceProviderStatus:
        api_key = settings.resolved_gemini_api_key
        model = settings.resolved_voice_model
        if not api_key:
            return VoiceProviderStatus(
                provider_name=self.name,
                is_configured=False,
                supports_realtime_audio=False,
                model=model,
                detail="GEMINI_API_KEY is not configured in .env. Add a valid key to enable live Gemini audio.",
            )
        return VoiceProviderStatus(
            provider_name=self.name,
            is_configured=True,
            supports_realtime_audio=True,
            model=model,
            detail=f"Gemini Live API ready ({model}).",
        )

    def create_client(self) -> genai.Client:
        api_key = settings.resolved_gemini_api_key
        if not api_key:
            raise VoiceProviderNotConfiguredError(
                "GEMINI_API_KEY is not configured in backend environment (.env)."
            )
        return genai.Client(
            api_key=api_key,
            http_options={"api_version": settings.gemini_api_version},
        )

    async def generate_voice_preview_wav(
        self,
        voice_name: str,
        tone: str,
        language_mode: str,
    ) -> bytes:
        """Generate a real short audio preview clip using Gemini Live API (24kHz PCM wrapped in WAV)."""
        client = self.create_client()
        model = settings.resolved_voice_model

        sample_lines = {
            "hi": "Namaste, Aura Skincare support mein aapka swagat hai. Main Aria hoon, main aapki kaise madad kar sakti hoon?",
            "hinglish": "Namaste! Aura Skincare support mein welcome hai. Main Aria hoon—aapke order ke baare mein kya help kar sakti hoon?",
            "en": "Hello, welcome to Aura Skincare support. I am Aria—how may I assist you with your order today?",
            "auto": "Hello, welcome to Aura Skincare support. I am Aria—how may I assist you with your order today?",
        }
        line = sample_lines.get(language_mode, sample_lines["en"])

        config = types.LiveConnectConfig(
            response_modalities=[types.Modality.AUDIO],
            system_instruction=(
                f"You are Aria from Aura Skincare. Speak in a {tone} tone. "
                "Read ONLY the requested preview line naturally and clearly, then stop."
            ),
            speech_config=types.SpeechConfig(
                voice_config=types.VoiceConfig(
                    prebuilt_voice_config=types.PrebuiltVoiceConfig(voice_name=voice_name)
                )
            ),
        )

        pcm_chunks: list[bytes] = []
        async with client.aio.live.connect(model=model, config=config) as session:
            await session.send_client_content(
                turns=types.Content(
                    role="user",
                    parts=[types.Part(text=f"Please say this greeting aloud once: {line}")],
                ),
                turn_complete=True,
            )
            async for message in session.receive():
                sc = message.server_content
                if sc and sc.model_turn:
                    for part in sc.model_turn.parts:
                        if part.inline_data and part.inline_data.data:
                            pcm_chunks.append(part.inline_data.data)
                if sc and sc.turn_complete:
                    break

        pcm_data = b"".join(pcm_chunks)
        if not pcm_data:
            raise RuntimeError("Gemini Live API returned an empty audio stream for preview.")

        buf = io.BytesIO()
        with wave.open(buf, "wb") as wf:
            wf.setnchannels(1)
            wf.setsampwidth(2)  # 16-bit PCM
            wf.setframerate(24000)  # Gemini Live output sample rate
            wf.writeframes(pcm_data)
        return buf.getvalue()


class UnconfiguredVoiceProvider(VoiceProviderAdapter):
    """Fallback adapter when VOICE_PROVIDER is explicitly disabled/unconfigured."""

    @property
    def name(self) -> str:
        return settings.voice_provider or "unconfigured"

    def get_status(self) -> VoiceProviderStatus:
        return VoiceProviderStatus(
            provider_name=self.name,
            is_configured=False,
            supports_realtime_audio=False,
            model=settings.resolved_voice_model,
            detail="Voice provider disabled. Set VOICE_PROVIDER=gemini_live and GEMINI_API_KEY in .env.",
        )


def get_voice_provider() -> VoiceProviderAdapter:
    """Resolve the active voice provider adapter from backend environment configuration."""
    provider = (settings.voice_provider or "gemini_live").strip().lower()
    if provider in ("unconfigured", "none", "disabled"):
        return UnconfiguredVoiceProvider()
    return GeminiLiveVoiceProvider()
