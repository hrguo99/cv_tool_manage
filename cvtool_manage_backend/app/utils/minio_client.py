import io
from datetime import timedelta
from typing import Optional
from minio import Minio
from minio.error import S3Error
from app.core.config import get_settings

settings = get_settings()


class MinioClient:
    BUCKETS = {
        "uploads": "cvtool-uploads",
        "images": "cvtool-images",
        "thumbnails": "cvtool-thumbnails",
        "exports": "cvtool-exports",
    }

    _instance: Optional["MinioClient"] = None

    def __init__(self):
        self.client = Minio(
            settings.minio_endpoint,
            access_key=settings.minio_access_key,
            secret_key=settings.minio_secret_key,
            secure=settings.minio_secure,
        )

    @classmethod
    def get_instance(cls) -> "MinioClient":
        if cls._instance is None:
            cls._instance = cls()
        return cls._instance

    def ensure_bucket_exists(self, bucket: str):
        if not self.client.bucket_exists(bucket):
            self.client.make_bucket(bucket)

    def upload_file(self, bucket: str, object_name: str, file_path: str, content_type: str = "application/octet-stream"):
        self.ensure_bucket_exists(bucket)
        self.client.fput_object(bucket, object_name, file_path, content_type=content_type)

    def upload_data(self, bucket: str, object_name: str, data: bytes, content_type: str = "application/octet-stream"):
        self.ensure_bucket_exists(bucket)
        self.client.put_object(bucket, object_name, io.BytesIO(data), len(data), content_type=content_type)

    def download_file(self, bucket: str, object_name: str, file_path: str):
        self.client.fget_object(bucket, object_name, file_path)

    def download_data(self, bucket: str, object_name: str) -> bytes:
        response = self.client.get_object(bucket, object_name)
        return response.read()

    def get_presigned_url(self, bucket: str, object_name: str, expires: timedelta = timedelta(hours=1)) -> str:
        return self.client.presigned_get_object(bucket, object_name, expires=expires)

    def delete_file(self, bucket: str, object_name: str):
        self.client.remove_object(bucket, object_name)

    def file_exists(self, bucket: str, object_name: str) -> bool:
        try:
            self.client.stat_object(bucket, object_name)
            return True
        except S3Error:
            return False