import { useCallback } from "react";
import { useAuthContext } from "../contexts/AuthContext.jsx";
import { useDataContext } from "../contexts/DataContext.jsx";
import { useUIContext } from "../contexts/UIContext.jsx";
import {
  downloadYoloExportDirect,
  downloadManifestExportDirect,
  downloadAttributesExportDirect,
  loadExportTasksFromBackend,
} from "../services/apiClient.js";
import { buildExportTaskRecord } from "../domain/exports/exportTaskRecord.js";
import { hasPermission } from "../domain/auth/permissions.js";

export function useExportWorkflow() {
  const { currentUser } = useAuthContext();
  const { addExportTask } = useDataContext();
  const { exportConfig, exportFilters, setExporting, notify, changeView } = useUIContext();

  const can = useCallback((permission) => {
    return hasPermission(currentUser, permission);
  }, [currentUser]);

  const requirePermission = useCallback((permission, deniedMessage = "当前账号没有该操作权限") => {
    if (can(permission)) return true;
    notify(deniedMessage);
    return false;
  }, [can, notify]);

  const recordExportTask = useCallback((type, fileName, description, targetAssets, meta = {}) => {
    const record = buildExportTaskRecord({
      type,
      fileName,
      description,
      targetAssets,
      meta,
      exportConfig,
      exportFilters,
      currentUser,
      fallbackUnit: "",
    });
    addExportTask(record);
  }, [exportConfig, exportFilters, currentUser, addExportTask]);

  const exportYoloAssets = useCallback(async (targetAssets, description = "图片、labels、属性、目标属性与 manifest", filePrefix = "cv_yolo_export", meta = {}) => {
    if (!targetAssets.length && !meta.datasetVersionId) {
      notify("当前没有可导出的数据");
      return;
    }
    setExporting("yolo");
    try {
      const assetIds = targetAssets.length > 0 ? targetAssets.map((a) => a.asset_no) : null;
      const result = await downloadYoloExportDirect(
        {
          datasetVersionId: meta.datasetVersionId || null,
          assetIds,
          meta,
          exportUnit: exportConfig.uploadUnit,
          exporter: exportConfig.exporter,
          splitEnabled: meta.splitEnabled || false,
          splitCounts: meta.splitCounts || null,
        },
        `${filePrefix}.zip`
      );
      if (result.taskId) {
        loadExportTasksFromBackend({ pageSize: 20 }).catch((err) => console.error("刷新导出任务失败", err));
      }
      recordExportTask("YOLO ZIP", result.fileName || `${filePrefix}.zip`, description, targetAssets, meta);
      notify(`已生成导出包：${result.fileName || filePrefix}`);
    } catch (err) {
      notify(`导出失败：${err.message}`);
    } finally {
      setExporting("");
    }
  }, [exportConfig, recordExportTask, notify, setExporting]);

  const handleExportYoloPackage = useCallback(async (targetAssets, meta = {}) => {
    if (!requirePermission("export_data", "当前账号没有导出数据权限")) return;
    await exportYoloAssets(targetAssets, "按数据集版本导出的训练数据、labels、属性与 manifest", "cv_yolo_export", meta);
  }, [requirePermission, exportYoloAssets]);

  const handleExportDatasetYolo = useCallback(async (targetAssets, datasetRecord) => {
    if (!requirePermission("export_data", "当前账号没有导出数据权限")) return;
    await exportYoloAssets(
      targetAssets,
      `数据集版本 ${datasetRecord?.manifest?.name || "未命名"} ${datasetRecord?.manifest?.version || ""} 选择样本、labels、属性与 manifest`,
      `cv_dataset_${datasetRecord?.id || "version"}`,
      datasetRecord ? { datasetVersionId: datasetRecord.id, datasetVersionName: `${datasetRecord.manifest?.name || datasetRecord.name} ${datasetRecord.manifest?.version || ""}`.trim() } : {},
    );
  }, [requirePermission, exportYoloAssets]);

  const handleExportManifest = useCallback(async (targetAssets, meta = {}) => {
    if (!requirePermission("export_data", "当前账号没有导出数据权限")) return;
    if (!targetAssets.length && !meta.datasetVersionId) {
      notify("当前没有可导出的数据");
      return;
    }
    setExporting("manifest");
    try {
      const assetIds = targetAssets.length > 0 ? targetAssets.map((a) => a.asset_no) : null;
      const result = await downloadManifestExportDirect({
        datasetVersionId: meta.datasetVersionId || null,
        assetIds,
        meta,
        exportUnit: exportConfig.uploadUnit,
        exporter: exportConfig.exporter,
      }, "cv_manifest.json");
      if (result.taskId) {
        loadExportTasksFromBackend({ pageSize: 20 }).catch((err) => console.error("刷新导出任务失败", err));
      }
      recordExportTask("Manifest JSON", result.fileName || "cv_manifest.json", "按数据集版本导出的批次、上传单位、类别和样本索引", targetAssets, meta);
      notify(`已导出 manifest：${result.fileName || "cv_manifest.json"}`);
    } catch (err) {
      notify(`导出失败：${err.message}`);
    } finally {
      setExporting("");
    }
  }, [exportConfig, recordExportTask, requirePermission, notify, setExporting]);

  const handleExportAttributes = useCallback(async (targetAssets, meta = {}) => {
    if (!requirePermission("export_data", "当前账号没有导出数据权限")) return;
    if (!targetAssets.length && !meta.datasetVersionId) {
      notify("当前没有可导出的数据");
      return;
    }
    setExporting("attributes");
    try {
      const assetIds = targetAssets.length > 0 ? targetAssets.map((a) => a.asset_no) : null;
      const result = await downloadAttributesExportDirect({
        datasetVersionId: meta.datasetVersionId || null,
        assetIds,
        meta,
      }, "cv_attributes.json");
      if (result.taskId) {
        loadExportTasksFromBackend({ pageSize: 20 }).catch((err) => console.error("刷新导出任务失败", err));
      }
      recordExportTask("属性 JSON", result.fileName || "cv_attributes.json", "按数据集版本导出的图像属性、目标属性和 YOLO 对象索引", targetAssets, meta);
      notify(`已导出属性数据：${result.fileName || "cv_attributes.json"}`);
    } catch (err) {
      notify(`导出失败：${err.message}`);
    } finally {
      setExporting("");
    }
  }, [exportConfig, recordExportTask, requirePermission, notify, setExporting]);

  const openExportForDataset = useCallback((versionId) => {
    if (!requirePermission("view_exports", "当前账号不能访问导出任务")) return;
    const { setSelectedExportDatasetVersionId } = useUIContext;
    if (versionId && versionId !== "全部") {
      setSelectedExportDatasetVersionId(versionId);
      notify("已进入导出任务，请填写导出信息");
    } else {
      notify("已进入导出任务记录");
    }
    changeView("exports");
  }, [requirePermission, notify, changeView]);

  return {
    exportYoloAssets,
    handleExportYoloPackage,
    handleExportDatasetYolo,
    handleExportManifest,
    handleExportAttributes,
    recordExportTask,
    openExportForDataset,
  };
}