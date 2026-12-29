from pathlib import Path
from typing import List
from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parents[2]
ROOT_DIR = BACKEND_DIR.parent


class Settings(BaseSettings):
    """Central application settings loaded from environment variables."""

    app_name: str = "Aria Voice Support Agent"
    app_env: str = "development"
    debug: bool = True

    backend_host: str = "127.0.0.1"
    backend_port: int = 8000
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173"

    database_url: str = f"sqlite:///{(BACKEND_DIR / 'aria.db').as_posix()}"

    # Voice provider credentials stay strictly in backend environment
    voice_provider: str = "unconfigured"
    voice_api_key: str = ""
    voice_model: str = ""
    voice_ws_url: str = ""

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


settings = Settings()
