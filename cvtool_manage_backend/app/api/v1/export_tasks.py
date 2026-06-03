from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import StreamingResponse
from typing import Optional
from uuid import UUID
import uuid
import json
from datetime import datetime
from sqlalchemy.orm import Session
from app.core.database import get_db
from app.core.logging_config import get_logger
from app.schemas.export_task import ExportTaskCreate, ExportTaskResponse, ExportTaskListItem, YoloExportRequest, ManifestExportRequest, AttributesExportRequest
from app.schemas.common import PageResponse
from app.services.export_service import ExportService
from app.services.file_service import FileService

logger = get_logger("app.api.v1.export_tasks")
router = APIRouter(prefix="/export-tasks", tags=["导出任务"])


@router.get("", response_model=PageResponse[ExportTaskListItem])
async def list_tasks(
    datasetVersionId: Optional[str] = Query(None),
    type: Optional[str] = Query(None),
    status: Optional[str] = Query(None),
    page: int = Query(1, ge=1),
    pageSize: int = Query(20, ge=1, le=500),
    db: Session = Depends(get_db)
):
    logger.debug(f"Listing export tasks: page={page}, pageSize={pageSize}")
    service = ExportService(db)
    items, total = service.list_tasks(
        dataset_version_id=UUID(datasetVersionId) if datasetVersionId else None,
        export_type=type,
        status=status,
        page=page,
        page_size=pageSize
    )
    return {
        "items": [ExportTaskListItem(
            id=str(t.id),
            taskNo=t.task_no,
            datasetVersionName=t.dataset_version_name,
            exportType=t.export_type,
            fileName=t.file_name,
            assetCount=t.asset_count or 0,
            objectCount=t.object_count or 0,
            status=t.status,
            exportUnit=t.export_unit,
            exporterName=t.exporter_name,
            exportTime=t.export_time,
            createdAt=t.created_at
        ) for t in items],
        "page": page,
        "pageSize": pageSize,
        "total": total,
        "hasMore": page * pageSize < total
    }


@router.post("", response_model=ExportTaskResponse)
async def create_task(
    request: ExportTaskCreate,
    db: Session = Depends(get_db)
):
    service = ExportService(db)
    result = service.create_export_task(
        dataset_version_id=UUID(request.datasetVersionId),
        export_type=request.type,
        export_unit=request.exportUnit,
        exporter=request.exporter,
        export_time=request.exportTime
    )
    db.commit()
    if not result:
        raise HTTPException(status_code=404, detail="数据集版本不存在")
    return ExportTaskResponse(**result)


@router.post("/yolo", response_model=ExportTaskResponse)
async def create_yolo_export_task(
    request: YoloExportRequest,
    db: Session = Depends(get_db)
):
    service = ExportService(db)
    result = service.generate_yolo_export(
        asset_ids=request.assetIds,
        meta=request.meta,
        export_unit=request.exportUnit,
        exporter=request.exporter,
        export_time=request.exportTime,
        split_enabled=request.splitEnabled,
        split_counts=request.splitCounts,
        dataset_version_id=request.datasetVersionId
    )
    db.commit()
    if not result:
        raise HTTPException(status_code=400, detail="未找到有效资产")
    return ExportTaskResponse(**result)


def _create_stream_task(service: ExportService, task_no: str, export_type: str, export_unit: str, exporter: str, export_time: datetime, asset_count: int, object_count: int, split_enabled: bool, split_counts: dict, dataset_version_id: str, dataset_version_name: str):
    """Helper to create a task record for streaming exports."""
    # Generate description based on export type
    desc_map = {
        "yolo_zip": "按数据集版本导出的训练数据、labels、属性与 manifest",
        "manifest_json": "按数据集版本导出的批次、上传单位、类别和样本索引",
        "attributes_json": "按数据集版本导出的图像属性、目标属性和 YOLO 对象索引",
    }
    description = desc_map.get(export_type, "数据集导出")

    task = service.export_task_repo.create_task(
        task_no=task_no,
        dataset_version_id=uuid.UUID(dataset_version_id) if dataset_version_id else None,
        dataset_version_name=dataset_version_name or "YOLO Export",
        export_type=export_type,
        export_unit=export_unit,
        exporter_id=None,
        exporter_name=exporter,
        export_time=export_time
    )
    service.export_task_repo.update_task(task.id, {
        "asset_count": asset_count,
        "object_count": object_count,
        "split_enabled": split_enabled,
        "split_counts": json.dumps(split_counts) if split_counts else None,
        "description": description,
        "status": "completed",
        "completed_at": datetime.utcnow()
    })
    return task


@router.post("/yolo/stream")
async def stream_yolo_export(
    request: YoloExportRequest,
    db: Session = Depends(get_db)
):
    """直接流式返回YOLO ZIP文件，不经过MinIO存储。"""
    service = ExportService(db)

    # Get metadata info first to create task record
    zip_data, file_name, asset_count, object_count = service.generate_yolo_export_bytes(
        asset_ids=request.assetIds,
        split_enabled=request.splitEnabled,
        split_counts=request.splitCounts,
        dataset_version_id=request.datasetVersionId
    )

    if not zip_data:
        raise HTTPException(status_code=400, detail="未找到有效资产")

    # Create task record for history tracking
    task_no = f"EXP-{datetime.now().strftime('%Y%m%d%H%M%S')}-{uuid.uuid4().hex[:6].upper()}"
    dataset_version_name = request.meta.get("datasetVersionName", "YOLO Export") if request.meta else "YOLO Export"
    try:
        task = _create_stream_task(
            service, task_no, "yolo_zip",
            request.exportUnit, request.exporter, request.exportTime,
            asset_count, object_count, request.splitEnabled, request.splitCounts,
            request.datasetVersionId, dataset_version_name
        )
        db.commit()
    except Exception as e:
        db.rollback()
        # Don't fail the download if task creation fails
        pass

    return StreamingResponse(
        iter([zip_data]),
        media_type="application/zip",
        headers={
            "Content-Disposition": f"attachment; filename={file_name}",
            "Content-Length": str(len(zip_data)),
            "X-Asset-Count": str(asset_count),
            "X-Object-Count": str(object_count),
            "X-Task-Id": str(task.id) if 'task' in dir() else "",
        }
    )


@router.post("/manifest", response_model=ExportTaskResponse)
async def create_manifest_export_task(
    request: ManifestExportRequest,
    db: Session = Depends(get_db)
):
    service = ExportService(db)
    result = service.generate_manifest_export(
        asset_ids=request.assetIds,
        meta=request.meta,
        export_unit=request.exportUnit,
        exporter=request.exporter,
        export_time=request.exportTime,
        dataset_version_id=request.datasetVersionId
    )
    db.commit()
    if not result:
        raise HTTPException(status_code=400, detail="未找到有效资产")
    return ExportTaskResponse(**result)


@router.post("/manifest/stream")
async def stream_manifest_export(
    request: ManifestExportRequest,
    db: Session = Depends(get_db)
):
    """直接流式返回Manifest JSON文件，不经过MinIO存储。"""
    service = ExportService(db)
    data, file_name, asset_count = service.generate_manifest_export_bytes(
        asset_ids=request.assetIds,
        export_unit=request.exportUnit,
        exporter=request.exporter,
        dataset_version_id=request.datasetVersionId
    )

    if not data:
        raise HTTPException(status_code=400, detail="未找到有效资产")

    # Create task record for history tracking
    task_no = f"EXP-{datetime.now().strftime('%Y%m%d%H%M%S')}-{uuid.uuid4().hex[:6].upper()}"
    dataset_version_name = request.meta.get("datasetVersionName", "Manifest Export") if request.meta else "Manifest Export"
    task = None
    try:
        task = _create_stream_task(
            service, task_no, "manifest_json",
            request.exportUnit, request.exporter, request.exportTime,
            asset_count, 0, False, None,
            request.datasetVersionId, dataset_version_name
        )
        db.commit()
    except Exception as e:
        db.rollback()
        pass

    return StreamingResponse(
        iter([data]),
        media_type="application/json;charset=utf-8",
        headers={
            "Content-Disposition": f"attachment; filename={file_name}",
            "Content-Length": str(len(data)),
            "X-Asset-Count": str(asset_count),
            "X-Task-Id": str(task.id) if task else "",
        }
    )


@router.post("/attributes", response_model=ExportTaskResponse)
async def create_attributes_export_task(
    request: AttributesExportRequest,
    db: Session = Depends(get_db)
):
    service = ExportService(db)
    result = service.generate_attributes_export(
        asset_ids=request.assetIds,
        meta=request.meta,
        dataset_version_id=request.datasetVersionId
    )
    db.commit()
    if not result:
        raise HTTPException(status_code=400, detail="未找到有效资产")
    return ExportTaskResponse(**result)


@router.post("/attributes/stream")
async def stream_attributes_export(
    request: AttributesExportRequest,
    db: Session = Depends(get_db)
):
    """直接流式返回属性JSON文件，不经过MinIO存储。"""
    service = ExportService(db)
    data, file_name, asset_count, object_count = service.generate_attributes_export_bytes(
        asset_ids=request.assetIds,
        dataset_version_id=request.datasetVersionId
    )

    if not data:
        raise HTTPException(status_code=400, detail="未找到有效资产")

    # Create task record for history tracking
    task_no = f"EXP-{datetime.now().strftime('%Y%m%d%H%M%S')}-{uuid.uuid4().hex[:6].upper()}"
    dataset_version_name = request.meta.get("datasetVersionName", "Attributes Export") if request.meta else "Attributes Export"
    task = None
    try:
        task = _create_stream_task(
            service, task_no, "attributes_json",
            None, None, None,
            asset_count, object_count, False, None,
            request.datasetVersionId, dataset_version_name
        )
        db.commit()
    except Exception as e:
        db.rollback()
        pass

    return StreamingResponse(
        iter([data]),
        media_type="application/json;charset=utf-8",
        headers={
            "Content-Disposition": f"attachment; filename={file_name}",
            "Content-Length": str(len(data)),
            "X-Asset-Count": str(asset_count),
            "X-Object-Count": str(object_count),
            "X-Task-Id": str(task.id) if task else "",
        }
    )


@router.get("/{task_id}", response_model=ExportTaskResponse)
async def get_task(task_id: UUID, db: Session = Depends(get_db)):
    service = ExportService(db)
    task = service.get_task_detail(task_id)
    if not task:
        raise HTTPException(status_code=404, detail="任务不存在")
    return ExportTaskResponse(
        id=str(task.id),
        taskNo=task.task_no,
        datasetVersionId=str(task.dataset_version_id) if task.dataset_version_id else None,
        datasetVersionName=task.dataset_version_name,
        exportType=task.export_type,
        fileName=task.file_name,
        assetCount=task.asset_count or 0,
        objectCount=task.object_count or 0,
        splitEnabled=task.split_enabled or False,
        exportStructure=task.export_structure,
        exportUnit=task.export_unit,
        exporterName=task.exporter_name,
        exportTime=task.export_time,
        status=task.status,
        createdAt=task.created_at
    )


@router.get("/{task_id}/download")
async def download_task(task_id: UUID, db: Session = Depends(get_db)):
    service = ExportService(db)
    task = service.get_task_detail(task_id)
    if not task or not task.file_key:
        raise HTTPException(status_code=404, detail="文件不存在")

    file_service = FileService()
    try:
        file_data = file_service.download_export(task.file_key)
    except Exception:
        raise HTTPException(status_code=404, detail="文件不存在")

    content_type = "application/zip"
    if task.export_type == "manifest_json":
        content_type = "application/json;charset=utf-8"
    elif task.export_type == "attributes_json":
        content_type = "application/json;charset=utf-8"

    return StreamingResponse(
        iter([file_data]),
        media_type=content_type,
        headers={"Content-Disposition": f"attachment; filename={task.file_name}"}
    )


@router.delete("/{task_id}")
async def delete_task(task_id: UUID, db: Session = Depends(get_db)):
    service = ExportService(db)
    success = service.delete_task(task_id)
    db.commit()
    if not success:
        raise HTTPException(status_code=404, detail="任务不存在")
    return {"code": 0, "message": "ok", "data": None}