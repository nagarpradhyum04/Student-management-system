"""Central configuration. All values can be overridden by environment variables
or a `.env` file in the backend directory (see `.env.example`)."""
from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

BASE_DIR = Path(__file__).resolve().parent.parent


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=BASE_DIR / ".env", extra="ignore")

    app_name: str = "AIRA Smart Attendance API"
    environment: str = "development"  # development | production | test

    database_url: str = f"sqlite:///{BASE_DIR / 'aira.db'}"

    # JWT — SECRET_KEY MUST be overridden in production.
    secret_key: str = "dev-insecure-change-me-0123456789abcdef"
    jwt_algorithm: str = "HS256"
    access_token_minutes: int = 30
    refresh_token_days: int = 14

    # Security
    login_max_attempts: int = 5
    login_lockout_minutes: int = 15
    otp_minutes: int = 10
    dev_expose_otp: bool = True  # only honoured when environment != production

    # SMTP (optional) for password-reset OTP delivery
    smtp_host: str | None = None
    smtp_port: int = 587
    smtp_user: str | None = None
    smtp_password: str | None = None
    smtp_from: str = "no-reply@aira.local"

    # Attendance rules
    attendance_threshold: float = 75.0
    late_after_minutes: int = 10
    checkin_code_minutes: int = 10
    geofence_radius_m: float = 120.0

    # ML
    models_dir: Path = BASE_DIR / "ml_models"
    face_match_threshold: float = 0.363  # SFace cosine threshold (OpenCV reference value)
    face_verify_threshold: float = 0.40  # stricter for 1:1 self check-in
    max_image_bytes: int = 6 * 1024 * 1024
    max_face_samples: int = 5

    cors_origins: str = "*"


@lru_cache
def get_settings() -> Settings:
    s = Settings()
    if s.environment == "production" and s.secret_key.startswith("dev-insecure"):
        raise RuntimeError("SECRET_KEY must be set in production")
    return s
