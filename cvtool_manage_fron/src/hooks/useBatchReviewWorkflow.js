import { useCallback } from "react";
import { useAuthContext } from "../contexts/AuthContext.jsx";
import { useDataContext } from "../contexts/DataContext.jsx";
import { useUIContext } from "../contexts/UIContext.jsx";
import {
  loadReviewSamples,
  loadPendingAssetsForBatch,
  submitReviewDecision,
  stockInBatch,
  rejectDeleteBatch,
  updateBatchReviewConfig,
  loadBatchesFromBackend,
  loadAssetsFromBackend,
  loadStatsFromBackend,
} from "../services/apiClient.js";
import { isBackendEnabled } from "../services/apiClient.js";
import { hasPermission } from "../domain/auth/permissions.js";

const DEFAULT_REVIEW_SAMPLE_PERCENT = 10;

export function useBatchReviewWorkflow() {
  const { currentUser } = useAuthContext();
  const { pendingBatches, pendingAssets, updatePendingBatch, setPendingBatches, setPendingAssets, setBatches, setAssets } = useDataContext();
  const { notify, setAssetPage } = useUIContext();

  const can = useCallback((permission) => {
    return hasPermission(currentUser, permission);
  }, [currentUser]);

  const requirePermission = useCallback((permission, deniedMessage = "当前账号没有该操作权限") => {
    if (can(permission)) return true;
    notify(deniedMessage);
    return false;
  }, [can, notify]);

  const updatePendingReviewRatio = useCallback((batchId, value) => {
    const ratio = Math.max(1, Math.min(100, Number(value) || DEFAULT_REVIEW_SAMPLE_PERCENT));
    const usingBackend = isBackendEnabled();
    if (usingBackend) {
      updateBatchReviewConfig(batchId, { reviewRatio: ratio })
        .then(() => {
          notify(`抽检比例已更新为 ${ratio}%`);
          setPendingBatches((current) => current.map((batch) => (
            batch.id === batchId
              ? { ...batch, reviewRatio: ratio, reviewSampleAssetIds: [], reviewDecisions: {}, reviewStatus: "pending" }
              : batch
          )));
        })
        .catch((e) => {
          console.error('Failed to update review config:', e);
          notify("更新抽检比例失败");
        });
      return;
    }
    setPendingBatches((current) => current.map((batch) => (
      batch.id === batchId
        ? { ...batch, reviewRatio: ratio, reviewSampleAssetIds: [], reviewDecisions: {}, reviewStatus: "pending" }
        : batch
    )));
  }, [notify, setPendingBatches]);

  const startReviewSampling = useCallback((batchId) => {
    if (!requirePermission("review_batch", "当前账号没有人工质检权限")) return;

    loadReviewSamples(batchId)
      .then(async (result) => {
        const samples = result?.samples || [];
        const sampleAssetIds = samples.map((s) => s.assetId);
        notify(`已获取 ${samples.length} 个抽检样本，请逐条检查`);
        setPendingBatches((current) => current.map((batch) => {
          if (batch.id !== batchId) return batch;
          const existingDecisions = batch.reviewDecisions || {};
          return {
            ...batch,
            reviewStatus: "in_progress",
            reviewSampleAssetIds: sampleAssetIds,
            reviewDecisions: existingDecisions,
          };
        }));
        setPendingAssets((current) => {
          const otherAssets = current.filter((a) => a.batchId !== batchId);
          const newSampleAssets = samples.map((s) => ({
            id: s.assetId,
            batchId: batchId,
            fileName: s.fileName,
            imageUrl: s.imageUrl,
            width: s.width,
            height: s.height,
            boxes: s.boxes || [],
            attrs: s.attrs || {},
            descriptionAnnotations: s.descriptionAnnotations || [],
            quality: s.quality || "pass",
            sampled: true,
            sampleDecision: s.decision || "pending",
          }));
          return [...otherAssets, ...newSampleAssets];
        });
      })
      .catch((e) => {
        console.error('Failed to get review samples:', e);
        notify('获取抽检样本失败');
      });
  }, [requirePermission, notify, setPendingBatches, setPendingAssets]);

  const loadBatchPendingAssets = useCallback((batchId) => {
    if (!requirePermission("review_batch", "当前账号没有人工质检权限")) return;

    loadPendingAssetsForBatch(batchId)
      .then((result) => {
        const assets = result?.items || [];
        if (!assets.length) {
          notify('该批次暂无待质检资产');
          return;
        }
        notify(`已加载 ${assets.length} 个待质检样本`);
        setPendingAssets((current) => {
          const otherAssets = current.filter((a) => a.batchId !== batchId);
          const formattedAssets = assets.map((a) => ({
            id: a.id,
            batchId: a.batchId,
            fileName: a.fileName,
            imageUrl: a.imageUrl,
            width: a.width,
            height: a.height,
            boxes: a.boxes || [],
            attrs: a.attrs || {},
            quality: a.quality || "pass",
            sampled: a.sampled,
            sampleDecision: a.sampleDecision || "pending",
          }));
          return [...otherAssets, ...formattedAssets];
        });
      })
      .catch((e) => {
        console.error('Failed to load pending assets:', e);
        notify('加载待质检资产失败');
      });
  }, [requirePermission, notify, setPendingAssets]);

  const markReviewSample = useCallback((batchId, assetId, decision) => {
    if (!requirePermission("review_batch", "当前账号没有人工质检权限")) return;
    if (!["pass", "fail"].includes(decision)) return;
    const usingBackend = isBackendEnabled();

    if (usingBackend) {
      submitReviewDecision(assetId, { decision, batchId })
        .then(() => {
          notify(`样本已标记为${decision === "pass" ? "通过" : "不通过"}`);
          setPendingBatches((current) => current.map((batch) => {
            if (batch.id !== batchId) return batch;
            return {
              ...batch,
              reviewStatus: "in_progress",
              reviewDecisions: {
                ...(batch.reviewDecisions || {}),
                [assetId]: decision,
              },
            };
          }));
        })
        .catch((e) => {
          console.error('Failed to submit decision:', e);
          notify("提交决策失败");
        });
      return;
    }

    setPendingBatches((current) => current.map((batch) => {
      if (batch.id !== batchId) return batch;
      return {
        ...batch,
        reviewStatus: "in_progress",
        reviewDecisions: {
          ...(batch.reviewDecisions || {}),
          [assetId]: decision,
        },
      };
    }));
  }, [requirePermission, notify, setPendingBatches]);

  const approvePendingBatch = useCallback((batchId) => {
    if (!requirePermission("review_batch", "当前账号没有人工质检入库权限")) return;

    stockInBatch(batchId)
      .then(async () => {
        notify('抽检通过：批次已入库');
        const [batchesRes, pendingBatchesRes, pendingAssetsRes, assetsRes, statsRes] = await Promise.all([
          loadBatchesFromBackend({ page: 1 }),
          loadBatchesFromBackend({ page: 1, stockStatus: "未入库" }),
          loadPendingAssetsForBatch(batchId),
          loadAssetsFromBackend({ page: 1 }),
          loadStatsFromBackend(),
        ]);
        if (batchesRes.items?.length) setBatches(batchesRes.items);
        setAssetPage(1);
        if (pendingBatchesRes.items?.length) setPendingBatches(pendingBatchesRes.items);
        else setPendingBatches([]);
        if (pendingAssetsRes.items?.length) setPendingAssets(pendingAssetsRes.items);
        if (assetsRes.items?.length) setAssets(assetsRes.items);
      })
      .catch((e) => {
        console.error('Failed to stock in batch:', e);
        notify('入库失败');
      });
  }, [requirePermission, notify, setBatches, setAssetPage, setPendingBatches, setPendingAssets, setAssets]);

  const rejectPendingBatch = useCallback((batchId) => {
    if (!requirePermission("review_batch", "当前账号没有人工质检处理权限")) return;
    const confirmed = window.confirm(`确认抽检不通过并删除该批次的暂存数据？整改后需要重新上传。`);
    if (!confirmed) return;

    rejectDeleteBatch(batchId, {})
      .then(async () => {
        notify('抽检不通过：暂存数据已删除，请整改后重新上传');
        const [batchesRes, pendingBatchesRes, statsRes] = await Promise.all([
          loadBatchesFromBackend({ page: 1 }),
          loadBatchesFromBackend({ page: 1, stockStatus: "未入库" }),
          loadStatsFromBackend(),
        ]);
        if (batchesRes.items?.length) setBatches(batchesRes.items);
        if (pendingBatchesRes.items?.length) setPendingBatches(pendingBatchesRes.items);
        else setPendingBatches([]);
      })
      .catch((e) => {
        console.error('Failed to reject batch:', e);
        notify('驳回失败');
      });
  }, [requirePermission, notify, setBatches, setPendingBatches]);

  return {
    updatePendingReviewRatio,
    startReviewSampling,
    loadBatchPendingAssets,
    markReviewSample,
    approvePendingBatch,
    rejectPendingBatch,
  };
}