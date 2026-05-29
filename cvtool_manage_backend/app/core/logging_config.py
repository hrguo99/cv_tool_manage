"""
Logging configuration for CV training data management platform.
Logs are written to logs/ directory with date-based rotation.
"""
import logging
import os
import sys
import traceback
from logging.handlers import TimedRotatingFileHandler
from pathlib import Path
from fastapi import Request
from fastapi.responses import JSONResponse
from starlette.status import HTTP_500_INTERNAL_SERVER_ERROR


def setup_logging(log_level: str = "info") -> logging.Logger:
    """
    Set up logging with daily rotating file handler.

    Args:
        log_level: Controls which levels are logged. Options: debug, info, error
                   - "debug": logs everything (debug, info, warning, error)
                   - "info": logs info, warning, error (default)
                   - "error": logs only errors

    Returns:
        Configured root logger
    """
    # Ensure logs directory exists
    log_dir = Path("logs")
    log_dir.mkdir(exist_ok=True)

    # Create formatter
    formatter = logging.Formatter(
        "%(asctime)s | %(levelname)-8s | %(name)s:%(funcName)s:%(lineno)d | %(message)s",
        datefmt="%Y-%m-%d %H:%M:%S",
    )

    # Root logger
    root_logger = logging.getLogger()
    root_logger.setLevel(logging.DEBUG)  # Capture all, filter later

    # Clear existing handlers
    root_logger.handlers.clear()

    # Console handler (always shows info+)
    console_handler = logging.StreamHandler(sys.stdout)
    console_handler.setLevel(logging.INFO)
    console_handler.setFormatter(formatter)
    root_logger.addHandler(console_handler)

    # File handler with daily rotation
    log_file = log_dir / "app.log"
    file_handler = TimedRotatingFileHandler(
        log_file,
        when="midnight",          # Rotate at midnight
        interval=1,               # Every 1 day
        backupCount=30,           # Keep 30 days of backups
        encoding="utf-8",
    )
    file_handler.setLevel(log_level.upper())
    file_handler.setFormatter(formatter)
    root_logger.addHandler(file_handler)

    return root_logger


def get_logger(name: str) -> logging.Logger:
    """Get a logger instance for a specific module."""
    return logging.getLogger(name)


async def global_exception_handler(request: Request, exc: Exception) -> JSONResponse:
    """Global exception handler for uncaught errors."""
    logger = get_logger("app.exception")
    logger.error(
        "Unhandled exception: %s\n%s",
        str(exc),
        traceback.format_exc()
    )
    return JSONResponse(
        status_code=HTTP_500_INTERNAL_SERVER_ERROR,
        content={"code": 500, "message": "服务器内部错误", "detail": str(exc)}
    )