from pydantic_settings import BaseSettings
from functools import lru_cache
import os
from pathlib import Path


class Settings(BaseSettings):
    database_url: str = ""
    database_driver: str = "postgresql"  # Database driver type: postgresql or dm (DaMeng)
    redis_url: str = "redis://localhost:6379/0"
    minio_endpoint: str = "localhost:9000"
    minio_access_key: str = "minioadmin"
    minio_secret_key: str = "minioadmin"
    minio_secure: bool = False
    jwt_secret: str = ""
    jwt_algorithm: str = "HS256"
    jwt_expire_minutes: int = 1440
    app_name: str = "CV训练数据管理平台"
    api_prefix: str = "/api/v1"
    debug: bool = False
    log_level: str = "info"  # Logging level: debug, info, error

    class Config:
        env_file = ".env"
        extra = "ignore"

    def __init__(self, **kwargs):
        super().__init__(**kwargs)
        # Warn if .env file doesn't exist
        env_path = Path(".env")
        if not env_path.exists():
            print("WARNING: .env file not found in backend directory. Copy deploy.env to .env and configure it.")
        # Validate jwt_secret is set in production
        if not self.jwt_secret:
            if os.getenv("ENV", "development") == "production":
                raise ValueError("jwt_secret must be set in production environment")
            self.jwt_secret = "dev-only-secret-do-not-use-in-production-8f3a9b2c1d4e5f6a"
        # Validate database_url
        if not self.database_url:
            raise ValueError("DATABASE_URL is not set. Please configure it in .env file.")


@lru_cache()
def get_settings():
    return Settings()