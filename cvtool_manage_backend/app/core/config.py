from pydantic_settings import BaseSettings
from functools import lru_cache


class Settings(BaseSettings):
    database_url: str = "postgresql://postgres:root@localhost:5433/cvtool"
    minio_endpoint: str = "localhost:9000"
    minio_access_key: str = "minioadmin"
    minio_secret_key: str = "minioadmin"
    minio_secure: bool = False
    jwt_secret: str = ""  # Must be set via environment variable in production
    jwt_algorithm: str = "HS256"
    jwt_expire_minutes: int = 1440
    app_name: str = "CV训练数据管理平台"
    api_prefix: str = "/api/v1"
    debug: bool = False

    class Config:
        env_file = ".env"
        extra = "ignore"

    def __init__(self, **kwargs):
        super().__init__(**kwargs)
        # Validate jwt_secret is set in production
        if not self.jwt_secret:
            import os
            if os.getenv("ENV", "development") == "production":
                raise ValueError("jwt_secret must be set in production environment")
            # Use a default only for development
            self.jwt_secret = "dev-only-secret-do-not-use-in-production-8f3a9b2c1d4e5f6a"


@lru_cache()
def get_settings():
    return Settings()