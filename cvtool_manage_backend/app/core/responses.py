from typing import Any, Optional
from fastapi import HTTPException


class ApiResponse:
    """统一 API 响应格式"""

    @staticmethod
    def success(data: Any = None, message: str = "ok") -> dict:
        return {
            "code": 0,
            "message": message,
            "data": data
        }

    @staticmethod
    def error(message: str, code: int = 400, data: Any = None) -> dict:
        return {
            "code": code,
            "message": message,
            "data": data
        }

    @staticmethod
    def page(data: list, page: int, page_size: int, total: int) -> dict:
        return {
            "code": 0,
            "message": "ok",
            "data": {
                "items": data,
                "page": page,
                "pageSize": page_size,
                "total": total,
                "hasMore": page * page_size < total
            }
        }


class ApiException(HTTPException):
    """统一 API 异常"""

    def __init__(self, message: str, code: int = 400, detail: Any = None):
        super().__init__(
            status_code=200,  # 使用 200 以保持与前端的统一
            detail=ApiResponse.error(message=message, code=code, data=detail)
        )
