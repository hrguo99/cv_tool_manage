from pydantic import BaseModel
from typing import List, Dict, Any


class KpisResponse(BaseModel):
    totalImages: int
    totalBoxes: int
    importBatchCount: int
    pendingReviewBatchCount: int
    datasetVersionCount: int
    exportTaskCount: int
    qualityPassRate: float


class DistributionItem(BaseModel):
    name: str
    count: int


class OverviewResponse(BaseModel):
    kpis: KpisResponse
    categoryDistribution: List[DistributionItem]
    uploadUnitDistribution: List[DistributionItem]
    environmentDistribution: List[DistributionItem]
    importTrend: List[Dict[str, Any]]
    latestImportBatches: List[Dict[str, Any]]
    recentActivities: List[Dict[str, Any]]