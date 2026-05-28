import { nowText } from "../../utils/parser.js";
import { getAssetScene } from "../stats/dashboardStats.js";

export function buildExportDataPreview(targetAssets = []) {
  return targetAssets.map((asset) => ({
    id: asset.id,
    fileName: asset.fileName,
    imageUrl: asset.imageUrl,
    batchName: asset.batchName,
    uploaderOrg: asset.uploaderOrg,
    quality: asset.quality,
    scene: getAssetScene(asset) || "-",
    classes: [...new Set((asset.boxes || []).map((box) => box.label).filter(Boolean))],
    objectCount: (asset.boxes || []).length,
  }));
}

export function formatExportTime(value) {
  if (!value) return nowText();
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString("zh-CN", { hour12: false });
}

export function buildExportTaskRecord({
  type,
  fileName,
  description,
  targetAssets = [],
  meta = {},
  exportConfig = {},
  exportFilters = {},
  currentUser = null,
  fallbackUnit,
}) {
  const dataPreview = buildExportDataPreview(targetAssets);
  const unitNames = [...new Set(targetAssets.map((asset) => asset.uploaderOrg).filter(Boolean))];

  return {
    id: `EXP-${String(Date.now()).slice(-7)}`,
    type,
    fileName,
    description,
    assetCount: targetAssets.length,
    objectCount: targetAssets.reduce((sum, asset) => sum + (asset.boxes || []).length, 0),
    uploadUnit: meta.uploadUnit || (unitNames.length === 1 ? unitNames[0] : "全部上传单位"),
    exportUnit: meta.exportUnit || exportConfig.uploadUnit || fallbackUnit,
    exporter: meta.exporter || exportConfig.exporter || currentUser?.name || "未填写",
    exportTime: formatExportTime(meta.exportTime || exportConfig.exportTime),
    filters: meta.filters || exportFilters,
    selectedAssetIds: targetAssets.map((asset) => asset.id),
    dataPreview,
    datasetVersionId: meta.datasetVersionId || "",
    datasetVersionName: meta.datasetVersionName || "",
    splitEnabled: Boolean(meta.splitEnabled),
    exportStructure: meta.splitEnabled ? "train_val_test" : "flat_folder",
    splitCounts: meta.splitCounts || null,
    createdAt: nowText(),
    status: "完成",
  };
}
