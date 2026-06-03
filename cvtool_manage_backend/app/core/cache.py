"""
Redis TTL Cache
===============
Redis-backed cache for stats endpoints.
Uses native Redis key expiration for TTL management.
"""
import json
import logging
from typing import Optional, Any

import redis
from app.core.config import get_settings

logger = logging.getLogger(__name__)

# Module-level connection state
_pool: Optional[redis.ConnectionPool] = None
_client: Optional[redis.Redis] = None
_prefix: str = "stats:"


def _get_client() -> Optional[redis.Redis]:
    """Lazy-initialize and return the Redis client. Returns None on failure."""
    global _pool, _client
    if _client is not None:
        return _client
    try:
        settings = get_settings()
        _pool = redis.ConnectionPool.from_url(
            settings.redis_url,
            max_connections=10,
            socket_connect_timeout=3,
            socket_timeout=3,
            retry_on_timeout=True,
        )
        _client = redis.Redis(connection_pool=_pool)
        _client.ping()
        logger.info("Redis cache connected: %s", settings.redis_url)
        return _client
    except Exception:
        logger.warning("Redis connection failed, cache disabled")
        _client = None
        _pool = None
        return None


def get(key: str, ttl: float = 30.0):
    """Get cached value. Returns None if missing, expired, or on error."""
    try:
        client = _get_client()
        if client is None:
            return None
        raw = client.get(f"{_prefix}{key}")
        if raw is None:
            return None
        return json.loads(raw)
    except Exception:
        return None


def set(key: str, data: Any, ttl: float = 30.0) -> None:
    """Write cache with TTL (seconds)."""
    try:
        client = _get_client()
        if client is None:
            return
        client.set(
            f"{_prefix}{key}",
            json.dumps(data, ensure_ascii=False),
            ex=int(ttl),
        )
    except Exception:
        pass


def invalidate(key: str = None) -> None:
    """Clear cache. If key is None, clears all stats cache keys."""
    try:
        client = _get_client()
        if client is None:
            return
        if key:
            client.delete(f"{_prefix}{key}")
        else:
            cursor = 0
            while True:
                cursor, keys = client.scan(
                    cursor, match=f"{_prefix}*", count=100
                )
                if keys:
                    client.delete(*keys)
                if cursor == 0:
                    break
    except Exception:
        pass


def close() -> None:
    """Close Redis connection pool. Call on app shutdown."""
    global _pool, _client
    try:
        if _client is not None:
            _client.close()
    except Exception:
        pass
    finally:
        _client = None
        _pool = None


class _StatsCacheProxy:
    get = staticmethod(get)
    set = staticmethod(set)
    invalidate = staticmethod(invalidate)


stats_cache = _StatsCacheProxy()
