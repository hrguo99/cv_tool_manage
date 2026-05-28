from pydantic import BaseModel
from typing import Generic, TypeVar, Optional, List

T = TypeVar("T")


class ApiResponse(BaseModel):
    code: int = 0
    message: str = "ok"
    data: Optional[dict] = None
    requestId: Optional[str] = None


class PageResponse(BaseModel, Generic[T]):
    items: List[T]
    page: int = 1
    pageSize: int = 20
    total: int = 0
    hasMore: bool = False


class ErrorResponse(BaseModel):
    code: int = 400
    message: str
    data: Optional[dict] = None