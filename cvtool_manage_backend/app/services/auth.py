from typing import Optional
from app.core.security import verify_password, create_access_token, decode_access_token
from app.repositories.user import UserRepository
from sqlalchemy.orm import Session


class AuthService:
    def __init__(self, session: Session):
        self.session = session
        self.user_repo = UserRepository(session)

    def authenticate(self, username: str, password: str) -> Optional[dict]:
        user = self.user_repo.find_by_username(username)
        if not user or user.status != "active":
            return None
        if not verify_password(password, user.password_hash):
            return None
        return user

    def login(self, username: str, password: str) -> Optional[dict]:
        user = self.authenticate(username, password)
        if not user:
            return None

        token = create_access_token({"sub": str(user.id), "username": user.username})

        permissions = self.get_permissions_by_role(user.role)

        return {
            "token": token,
            "expiresIn": 86400,
            "user": {
                "id": str(user.id),
                "username": user.username,
                "name": user.name,
                "role": user.role,
                "unitName": user.unit_name,
                "permissions": permissions,
            },
        }

    def get_current_user(self, token: str) -> Optional[dict]:
        payload = decode_access_token(token)
        if not payload:
            return None
        user_id = payload.get("sub")
        if not user_id:
            return None
        user = self.user_repo.find_by_id(user_id)  # ID is string, not UUID
        if not user or user.status != "active":
            return None
        permissions = self.get_permissions_by_role(user.role)
        return {
            "id": str(user.id),
            "username": user.username,
            "name": user.name,
            "role": user.role,
            "unitName": user.unit_name,
            "permissions": permissions,
        }

    @staticmethod
    def get_permissions_by_role(role: str) -> list:
        permission_map = {
            "admin": [
                "view_overview", "view_ingest", "view_assets", "view_datasets",
                "view_exports", "view_settings", "import_data", "asset_edit",
                "asset_delete", "batch_delete", "review_batch", "dataset_manage",
                "export_data", "settings_manage"
            ],
            "管理员": [
                "view_overview", "view_ingest", "view_assets", "view_datasets",
                "view_exports", "view_settings", "import_data", "asset_edit",
                "asset_delete", "batch_delete", "review_batch", "dataset_manage",
                "export_data", "settings_manage"
            ],
            "data_admin": [
                "view_overview", "view_ingest", "view_assets", "view_datasets",
                "view_exports", "view_settings", "import_data", "asset_edit",
                "batch_delete", "review_batch", "dataset_manage", "export_data"
            ],
            "数据管理员": [
                "view_overview", "view_ingest", "view_assets", "view_datasets",
                "view_exports", "view_settings", "import_data", "asset_edit",
                "batch_delete", "review_batch", "dataset_manage", "export_data"
            ],
            "uploader": [
                "view_overview", "view_ingest", "view_assets", "import_data"
            ],
            "上传员": [
                "view_overview", "view_ingest", "view_assets", "import_data"
            ],
            "reviewer": [
                "view_overview", "view_ingest", "view_assets", "review_batch"
            ],
            "质检员": [
                "view_overview", "view_ingest", "view_assets", "review_batch"
            ],
            "exporter": [
                "view_overview", "view_datasets", "view_exports", "export_data"
            ],
            "导出人员": [
                "view_overview", "view_assets", "view_exports", "export_data"
            ],
        }
        return permission_map.get(role, [])