from functools import lru_cache

from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

DEFAULT_DATABASE_URL = "postgresql://postgres:postgres@localhost:5432/carroquesi"


class Settings(BaseSettings):
    allowed_origins: list[str] = ["http://localhost:5173"]
    database_url: str = DEFAULT_DATABASE_URL
    firebase_credentials_path: str = "firebase-credentials.json"
    dev_auth_bypass: bool = False
    frontend_url: str = "http://localhost:5173"
    receipt_storage_bucket: str = ""
    waitlist_enabled: bool = False
    report_trigger_token: str = ""
    classify_trigger_token: str = ""
    classify_model: str = ""
    receipt_model: str = ""
    report_default_timezone: str = "UTC"
    smtp_host: str = ""
    smtp_port: int = 465
    smtp_user: str = ""
    smtp_password: str = ""
    email_from: str = ""
    email_redirect_to: str = ""
    email_token_secret: str = ""
    admin_notification_email: str = ""

    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8")

    @field_validator("database_url")
    @classmethod
    def name_the_installed_postgres_driver(cls, url: str) -> str:
        if url.startswith("postgresql://"):
            return url.replace("postgresql://", "postgresql+psycopg2://", 1)
        return url


@lru_cache
def get_settings() -> Settings:
    return Settings()
