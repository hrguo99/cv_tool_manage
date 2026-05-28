from typing import Optional, List
from fastapi import Depends, HTTPException, Header
from sqlalchemy.orm import Session
from app.core.database import get_db
from app.core.security import decode_access_token
from app.repositories.user import UserRepository


def get_user_id_from_token(authorization: str = Header(None)) -> Optional[str]:
    """从 Authorization header 中提取用户 ID"""
    if not authorization or not authorization.startswith("Bearer "):
        return None
    token = authorization[7:]
    payload = decode_access_token(token)
    return payload.get("sub") if payload else None


def get_current_user(
    authorization: str = Header(None),
    db: Session = Depends(get_db)
) -> Optional[dict]:
    """获取当前登录用户信息"""
    user_id = get_user_id_from_token(authorization)
    if not user_id:
        return None

    user_repo = UserRepository(db)
    user = user_repo.find_by_id(user_id)
    if not user or user.status != "active":
        return None

    return {
        "id": str(user.id),
        "username": user.username,
        "name": user.name,
        "role": user.role,
        "unit_name": user.unit_name,
        "permissions": _get_permissions_by_role(user.role),
    }


def require_auth(
    authorization: str = Header(None),
    db: Session = Depends(get_db)
) -> dict:
    """要求用户已认证"""
    user = get_current_user(authorization, db)
    if not user:
        raise HTTPException(
            status_code=200,
            detail={"code": 401, "message": "未登录或token失效", "data": None}
        )
    return user


def require_permission(*permissions: str):
    """要求用户具有指定权限"""
    def dependency(
        user: dict = Depends(require_auth),
    ) -> dict:
        user_permissions = user.get("permissions", [])
        for permission in permissions:
            if permission not in user_permissions:
                raise HTTPException(
                    status_code=200,
                    detail={
                        "code": 403,
                        "message": f"缺少必要权限: {permission}",
                        "data": None
                    }
                )
        return user
    return dependency


def _get_permissions_by_role(role: str) -> List[str]:
    """根据角色获取权限列表"""
    permission_map = {
        "管理员": [
            "view_overview", "view_ingest", "view_assets", "view_datasets",
            "view_exports", "view_settings", "import_data", "asset_edit",
            "asset_delete", "batch_delete", "review_batch", "dataset_manage",
            "export_data", "settings_manage"
        ],
        "数据管理员": [
            "view_overview", "view_ingest", "view_assets", "view_datasets",
            "view_exports", "import_data", "asset_edit", "asset_delete",
            "batch_delete", "dataset_manage", "export_data"
        ],
        "上传员": [
            "view_overview", "view_ingest", "import_data"
        ],
        "质检员": [
            "view_overview", "view_ingest", "view_assets", "asset_edit", "review_batch"
        ],
        "导出人员": [
            "view_overview", "view_assets", "view_exports", "export_data"
        ],
    }
    return permission_map.get(role, [])
