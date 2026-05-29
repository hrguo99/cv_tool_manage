"""
Database strategy layer for handling database-specific operations.
Currently supports PostgreSQL and DaMeng (达梦) database compatibility.
"""
from typing import Callable, Any, Optional
from functools import wraps
from app.core.config import get_settings


class DatabaseStrategy:
    """Base class for database strategy."""

    @property
    def dialect(self) -> str:
        raise NotImplementedError

    def is_dameng(self) -> bool:
        raise NotImplementedError

    def count_distinct(self, column_ref: Any) -> Any:
        """Generate SQL for counting distinct values."""
        raise NotImplementedError

    def date_format(self, column_ref: Any, format_string: str = "%Y-%m-%d") -> Any:
        """Generate SQL for date formatting."""
        raise NotImplementedError

    def date_trunc(self, column_ref: Any, precision: str = "day") -> Any:
        """Generate SQL for date truncation."""
        raise NotImplementedError

    def json_extract_text(self, json_col: Any, key: str) -> Any:
        """Extract text value from JSON column."""
        raise NotImplementedError

    def cast_json_string(self, json_col: Any) -> Any:
        """Cast JSON column to string for pattern matching."""
        raise NotImplementedError

    def concat_ws(self, separator: str, *args) -> Any:
        """String concatenation with separator."""
        raise NotImplementedError

    def get_environment_distribution_sql(self) -> str:
        """SQL for environment distribution with fallback value handling."""
        raise NotImplementedError


class PostgreSQLStrategy(DatabaseStrategy):
    """PostgreSQL database strategy."""

    @property
    def dialect(self) -> str:
        return "postgresql"

    def is_dameng(self) -> bool:
        return False

    def count_distinct(self, column_ref: Any) -> Any:
        from sqlalchemy import func, distinct
        return func.count(distinct(column_ref))

    def date_format(self, column_ref: Any, format_string: str = "%Y-%m-%d") -> Any:
        from sqlalchemy import func
        return func.date(column_ref)

    def date_trunc(self, column_ref: Any, precision: str = "day") -> Any:
        from sqlalchemy import func, text
        return func.date_trunc(precision, column_ref)

    def json_extract_text(self, json_col: Any, key: str) -> Any:
        """PostgreSQL JSONB ->> operator."""
        from sqlalchemy import text
        # Use cast to JSON first for JSONB columns, then ->> to extract
        return text(f"({json_col})::json->>'{key}'")

    def cast_json_string(self, json_col: Any) -> Any:
        import json as json_module
        return json_col.cast(json_module.String)

    def concat_ws(self, separator: str, *args) -> Any:
        from sqlalchemy import func
        return func.concat_ws(separator, *args)

    def get_environment_distribution_sql(self) -> str:
        return """
            SELECT
                COALESCE(NULLIF(environment, ''), '未填写') as env,
                COUNT(*) as count
            FROM asset_attributes
            WHERE deleted_at IS NULL
            GROUP BY env
            ORDER BY count DESC
        """


class DaMengStrategy(DatabaseStrategy):
    """DaMeng (达梦) database strategy."""

    @property
    def dialect(self) -> str:
        return "dm"

    def is_dameng(self) -> bool:
        return True

    def count_distinct(self, column_ref: Any) -> Any:
        """DaMeng requires subquery approach for distinct count in aggregation."""
        from sqlalchemy import func
        return func.count(column_ref)

    def date_format(self, column_ref: Any, format_string: str = "%Y-%m-%d") -> Any:
        from sqlalchemy import text
        return text(f"CONVERT(VARCHAR, {column_ref}, 23)")

    def date_trunc(self, column_ref: Any, precision: str = "day") -> Any:
        from sqlalchemy import text
        # DaMeng uses CONVERT for date formatting
        return text(f"CONVERT(VARCHAR, {column_ref}, 23)")

    def json_extract_text(self, json_col: Any, key: str) -> Any:
        """DaMeng JSON extraction using JSON_VALUE or string parsing."""
        from sqlalchemy import text
        # DaMeng uses JSON_VALUE function or substring approach
        return text(f"JSON_VALUE({json_col}, '$.{key}')")

    def cast_json_string(self, json_col: Any) -> Any:
        """DaMeng doesn't support JSONB cast to string in same way."""
        from sqlalchemy import text
        # For DaMeng, store as regular JSON type and use JSON_VALUE
        # or use CAST(json_col AS VARCHAR) depending on actual column type
        return text(f"CAST({json_col} AS VARCHAR)")

    def concat_ws(self, separator: str, *args) -> Any:
        from sqlalchemy import func, text
        # DaMeng uses '||' operator for string concatenation
        # and NVL for null handling
        parts = []
        for arg in args:
            if isinstance(arg, str):
                parts.append(f"'{arg}'")
            else:
                parts.append(f"CAST({arg} AS VARCHAR)")
        separator_esc = separator.replace("'", "''")
        concat_expr = f" || '{separator_esc}' || ".join(parts)
        return text(f"({concat_expr})")

    def get_environment_distribution_sql(self) -> str:
        return """
            SELECT
                CASE
                    WHEN environment IS NULL OR environment = '' THEN '未填写'
                    ELSE environment
                END as env,
                COUNT(*) as count
            FROM asset_attributes
            WHERE deleted_at IS NULL
            GROUP BY env
            ORDER BY count DESC
        """


_dbcached_strategy: Optional[DatabaseStrategy] = None


def get_database_strategy() -> DatabaseStrategy:
    """Get the appropriate database strategy based on configuration."""
    global _dbcached_strategy
    if _dbcached_strategy is not None:
        return _dbcached_strategy

    try:
        settings = get_settings()
        db_url = settings.database_url.lower()
        if "dm" in db_url or "dameng" in db_url or "dmmbs" in db_url:
            _dbcached_strategy = DaMengStrategy()
        else:
            _dbcached_strategy = PostgreSQLStrategy()
    except Exception:
        _dbcached_strategy = PostgreSQLStrategy()

    return _dbcached_strategy


def is_dameng_database() -> bool:
    """Quick check if current database is DaMeng."""
    return get_database_strategy().is_dameng()


def get_db_dialect() -> str:
    """Return database dialect name."""
    return get_database_strategy().dialect


def reset_database_strategy():
    """Reset cached strategy (useful for testing or config reload)."""
    global _dbcached_strategy
    _dbcached_strategy = None