from functools import lru_cache
from pathlib import Path
from typing import Optional

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Runtime configuration for the Midasbuy Browser Simulation API."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    APP_NAME: str = "Midasbuy Player Lookup Service"
    APP_HOST: str = "0.0.0.0"
    APP_PORT: int = 8000
    LOG_LEVEL: str = "INFO"

    TARGET_URL: str = "https://www.midasbuy.com/midasbuy/pk/buy/pubgm"

    # Browser, Proxy, Cloudflare WARP Fallback & Stealth Configuration
    HEADLESS: bool = True
    USE_LEGACY_STEALTH_PLUGIN: bool = False
    CHROMIUM_CHANNEL: Optional[str] = None
    PROXY_SERVER: Optional[str] = None
    PROXY_USERNAME: Optional[str] = None
    PROXY_PASSWORD: Optional[str] = None
    WARP_ENABLED: bool = False
    WARP_PROXY_URL: str = "http://127.0.0.1:40000"

    USER_AGENT: str = (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        "AppleWebKit/537.36 (KHTML, like Gecko) "
        "Chrome/131.0.0.0 Safari/537.36"
    )
    LOCALE: str = "en-PK"
    TIMEZONE_ID: str = "Asia/Karachi"
    VIEWPORT_WIDTH: int = 1366
    VIEWPORT_HEIGHT: int = 768

    # Session, Debug Screenshots & Concurrency (default 1 keeps memory safe on 512MB free hosts)
    STORAGE_STATE_PATH: Path = Path("./data/midasbuy_storage_state.json")
    DEBUG_DIR: Path = Path("./data/debug")
    MAX_CONCURRENT_CONTEXTS: int = 1
    NAVIGATION_TIMEOUT_MS: int = 45000
    SELECTOR_TIMEOUT_MS: int = 25000

    # Optional Android Microservice Security
    API_KEY: Optional[str] = None
    ALLOWED_ORIGINS: list[str] = ["*"]


@lru_cache
def get_settings() -> Settings:
    return Settings()
