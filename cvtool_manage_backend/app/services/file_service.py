import os
import zipfile
import tempfile
import uuid
from typing import Optional
from app.utils.minio_client import MinioClient
from app.repositories.batch import BatchRepository


class FileService:
    def __init__(self):
        self.minio = MinioClient.get_instance()

    def upload_batch_file(self, batch_no: str, file_data: bytes, filename: str) -> str:
        object_name = f"batches/{batch_no}/{filename}"
        self.minio.upload_data(
            bucket=MinioClient.BUCKETS["uploads"],
            object_name=object_name,
            data=file_data,
            content_type="application/zip"
        )
        return object_name

    def download_batch_file(self, file_key: str) -> bytes:
        return self.minio.download_data(
            bucket=MinioClient.BUCKETS["uploads"],
            object_name=file_key
        )

    def upload_image(self, asset_no: str, file_data: bytes, filename: str) -> str:
        ext = os.path.splitext(filename)[1]
        object_name = f"{asset_no}/original{ext}"
        self.minio.upload_data(
            bucket=MinioClient.BUCKETS["images"],
            object_name=object_name,
            data=file_data,
            content_type="image/jpeg"
        )
        return object_name

    def download_image(self, image_key: str) -> bytes:
        return self.minio.download_data(
            bucket=MinioClient.BUCKETS["images"],
            object_name=image_key
        )

    def get_image_url(self, image_key: str) -> str:
        return self.minio.get_presigned_url(
            bucket=MinioClient.BUCKETS["images"],
            object_name=image_key
        )

    def upload_export(self, file_key: str, file_data: bytes, content_type: str = "application/zip") -> str:
        self.minio.upload_data(
            bucket=MinioClient.BUCKETS["exports"],
            object_name=file_key,
            data=file_data,
            content_type=content_type
        )
        return file_key

    def download_export(self, file_key: str) -> bytes:
        return self.minio.download_data(
            bucket=MinioClient.BUCKETS["exports"],
            object_name=file_key
        )

    def extract_zip(self, zip_data: bytes, extract_dir: str):
        with zipfile.ZipFile(zip_data, "r") as zf:
            zf.extractall(extract_dir)
        return extract_dir