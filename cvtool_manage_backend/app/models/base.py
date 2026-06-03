from sqlalchemy import Column, String, DateTime, Text
from sqlalchemy.orm import declarative_base

Base = declarative_base()


def get_json_type():
    """
    Get the appropriate JSON column type for the current database dialect.
    PostgreSQL uses JSONB for better performance with binary storage.
    DaMeng uses standard JSON type.
    """
    from app.core.database_strategy import get_database_strategy
    strategy = get_database_strategy()
    if strategy.is_dameng():
        from sqlalchemy import JSON
        return JSON
    else:
        from sqlalchemy.dialects.postgresql import JSONB
        return JSONB