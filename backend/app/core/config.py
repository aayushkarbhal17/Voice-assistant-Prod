from pathlib import Path
from typing import List
from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parents[2]
ROOT_DIR = BACKEND_DIR.parent

DEFAULT_GEMINI_LIVE_MODEL = "gemini-3.1-flash-live-preview"


class Settings(BaseSettings):
    """Central application settings loaded from environment variables."""

    app_name: str = "Sam Voice Support Agent"
    app_env: str = "development"
    debug: bool = True

    backend_host: str = "127.0.0.1"
    backend_port: int = 8000
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173"

    database_url: str = f"sqlite:///{(BACKEND_DIR / 'aria.db').as_posix()}"

    # Supabase PostgreSQL & Auth (SERVICE_ROLE_KEY is strictly backend-only)
    supabase_url: str = ""
    supabase_anon_key: str = ""
    supabase_service_role_key: str = ""
    supabase_jwt_secret: str = ""

    # Gemini Live / Voice provider credentials stay strictly in backend environment
    gemini_api_key: str = ""
    voice_provider: str = "gemini_live"
    voice_api_key: str = ""
    voice_model: str = DEFAULT_GEMINI_LIVE_MODEL
    gemini_api_version: str = "v1beta"

    silence_auto_end_enabled: bool = True
    silence_checkin_seconds: int = 15
    silence_end_seconds: int = 30

    model_config = SettingsConfigDict(
        env_file=[str(ROOT_DIR / ".env"), str(BACKEND_DIR / ".env")],
        env_file_encoding="utf-8",
        extra="ignore",
    )

    @property
    def cors_origin_list(self) -> List[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]

    @property
    def normalized_database_url(self) -> str:
        if self.database_url.startswith("sqlite:///./"):
            rel_path = self.database_url.removeprefix("sqlite:///./")
            return f"sqlite:///{(BACKEND_DIR / rel_path).as_posix()}"
        return self.database_url

    @property
    def resolved_gemini_api_key(self) -> str:
        return (self.gemini_api_key or self.voice_api_key or "").strip()

    @property
    def resolved_voice_model(self) -> str:
        return (self.voice_model or DEFAULT_GEMINI_LIVE_MODEL).strip()

    @property
    def supabase_configured(self) -> bool:
        return bool(self.supabase_url.strip() and self.supabase_service_role_key.strip())

    @property
    def supabase_auth_configured(self) -> bool:
        return bool(self.supabase_url.strip() and (self.supabase_anon_key.strip() or self.supabase_service_role_key.strip()))


settings = Settings()
