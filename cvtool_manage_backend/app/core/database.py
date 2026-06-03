from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from app.core.config import get_settings
import re

settings = get_settings()


def _get_database_dialect(database_url: str, driver_setting: str = "postgresql") -> str:
    """Detect database dialect from connection URL or settings."""
    # First check explicit setting
    if driver_setting.lower() in ("dm", "dameng"):
        return "dm"
    if driver_setting.lower() == "postgresql":
        return "postgresql"
    # Fall back to URL-based detection
    url_lower = database_url.lower()
    if "dm" in url_lower or "dameng" in url_lower or "dmmbs" in url_lower:
        return "dm"
    return "postgresql"


def _build_engine_url(database_url: str, dialect: str = "postgresql") -> str:
    """Build engine URL with proper dialect prefix."""
    url_lower = database_url.lower()
    # If already has dialect prefix, return as-is
    if re.match(r'^(dm|postgresql|mysql|mssql)://', url_lower):
        return database_url
    # If explicit dialect is dm or URL contains dameng indicators
    if dialect == "dm" or "dm" in url_lower or "dameng" in url_lower or "dmmbs" in url_lower:
        return f"dm://{database_url}"
    return database_url


dialect = _get_database_dialect(settings.database_url, settings.database_driver)
engine_url = _build_engine_url(settings.database_url, dialect)

common_args = {
    "echo": settings.debug,
    "pool_pre_ping": True,
}

if dialect == "dm":
    # DaMeng-specific engine creation
    engine = create_engine(
        engine_url,
        **common_args,
        # DaMeng specific pool settings
        pool_size=10,
        max_overflow=20,
    )
else:
    engine = create_engine(
        engine_url,
        **common_args,
    )

SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def get_db_dialect() -> str:
    """Return current database dialect."""
    return dialect