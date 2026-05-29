import { useCallback, useEffect, useRef } from "react";
import { useAuthContext } from "../contexts/AuthContext.jsx";
import { useDataContext } from "../contexts/DataContext.jsx";
import { useUIContext } from "../contexts/UIContext.jsx";
import {
  isBackendEnabled,
  loadDatasetVersionsFromBackend,
  loadUsersFromBackend,
  loadExportTasksFromBackend,
  loadAssetsFromBackend,
  loadStatsFromBackend,
  loadTrendFromBackend,
  loadDistributionFromBackend,
  loadClassImageDistributionFromBackend,
  loadUnitsFromBackend,
  loadBatchesFromBackend,
  loadReviewSamples,
  loadPendingAssetsForBatch,
  fetchMeBackend,
} from "../services/apiClient.js";
import { restoreAssetBlobUrls } from "../utils/persistence.js";
import { normalizeBatchNameCollisions, realBatches, realAssets, realDatasetVersions } from "../utils/batchUtils.js";
import { loadPersistedState } from "../utils/persistence.js";
import { loadDatasetVersionRecords } from "../repositories/datasetVersionRepository.js";

export function usePlatformData() {
  const { setAuthState } = useAuthContext();
  const {
    setBatches, setAssets, setPendingBatches, setPendingAssets, setUnits,
    setDatasetVersions, setExportTasks,
    batches, assets, pendingBatches, pendingAssets,
  } = useDataContext();
  const { assetPage, filters, notify, setParseState } = useUIContext();
  const usingBackend = isBackendEnabled();
  const persistedStateRef = useRef(null);

  if (persistedStateRef.current === null) {
    persistedStateRef.current = usingBackend ? null : (loadPersistedState() || false);
  }

  const loadInitialData = useCallback(async () => {
    if (!usingBackend) {
      // Local mode - load from persisted state
      const persistedState = persistedStateRef.current || {};
      const normalized = normalizeBatchNameCollisions(
        realBatches(persistedState.batches || []),
        realAssets(persistedState.assets || [])
      );
      setBatches(normalized.batches);
      setAssets(normalized.assets);
      setPendingBatches(persistedState.pendingBatches || []);
      setPendingAssets(persistedState.pendingAssets || []);
      setUnits(persistedState.units || []);
      setExportTasks(persistedState.exportTasks || []);
      // Restore blob URLs
      const assetItems = normalized.assets.items || normalized.assets;
      if (assetItems.length) {
        restoreAssetBlobUrls(assetItems).then((restored) => setAssets(restored));
      }
      // Load dataset versions
      const persisted = realDatasetVersions(persistedState.datasetVersions || []);
      const local = realDatasetVersions(loadDatasetVersionRecords());
      const merged = [...persisted, ...local];
      setDatasetVersions(merged.filter((item, index, arr) => item?.id && arr.findIndex((row) => row.id === item.id) === index));
      return;
    }

    // Backend mode
    try {
      const [
        meRes, statsRes, trendRes, batchesRes, pendingBatchesRes,
        envDistRes, weatherDistRes, lightDistRes, classImageDistRes,
        unitsRes, usersRes, assetsRes,
      ] = await Promise.all([
        fetchMeBackend(),
        loadStatsFromBackend(),
        loadTrendFromBackend(30),
        loadBatchesFromBackend({ page: 1 }),
        loadBatchesFromBackend({ page: 1, stockStatus: "未入库" }),
        loadDistributionFromBackend("environment"),
        loadDistributionFromBackend("weather"),
        loadDistributionFromBackend("time_of_day"),
        loadClassImageDistributionFromBackend(),
        loadUnitsFromBackend({ pageSize: 100 }),
        loadUsersFromBackend(),
        loadAssetsFromBackend({ page: 1 }),
      ]);

      if (meRes) {
        const allUsers = usersRes || [meRes];
        setAuthState({ users: allUsers, currentUser: meRes });
      }
      if (batchesRes.items?.length) setBatches(batchesRes.items);
      if (assetsRes) setAssets(assetsRes);
      if (pendingBatchesRes.items?.length) {
        const mergedBatches = pendingBatchesRes.items.map((batch) => {
          const savedBatch = persistedStateRef.current?.pendingBatches?.find((b) => b.id === batch.id);
          return {
            ...batch,
            reviewDecisions: savedBatch?.reviewDecisions || {},
            sampleAssets: savedBatch?.sampleAssets || [],
          };
        });
        setPendingBatches(mergedBatches);

        // Restore review samples for in_progress batches
        mergedBatches.forEach((batch) => {
          if (batch.reviewStatus === "in_progress" && (!batch.sampleAssets || batch.sampleAssets.length === 0)) {
            loadReviewSamples(batch.id).then((result) => {
              const samples = result?.samples || [];
              const sampleAssetIds = samples.map((s) => s.assetId);
              setPendingBatches((current) => current.map((b) => {
                if (b.id !== batch.id) return b;
                const savedDecisions = savedBatch?.reviewDecisions || {};
                const backendDecisions = {};
                samples.forEach((s) => {
                  if (s.decision && s.decision !== "pending") {
                    backendDecisions[s.assetId] = s.decision;
                  }
                });
                return {
                  ...b,
                  reviewSampleAssetIds: sampleAssetIds,
                  sampleAssets: samples,
                  reviewDecisions: Object.keys(savedDecisions).length > 0 ? savedDecisions : backendDecisions,
                };
              }));
              setPendingAssets((current) => {
                const existingIds = new Set(current.map((a) => a.id));
                const newSamples = samples.filter((s) => !existingIds.has(s.assetId));
                const updatedExisting = current.map((asset) => {
                  const sample = samples.find((s) => s.assetId === asset.id);
                  if (sample) {
                    return {
                      ...asset,
                      sampled: true,
                      sampleDecision: sample.decision || asset.sampleDecision || "pending",
                      imageUrl: sample.imageUrl || asset.imageUrl,
                      width: sample.width || asset.width,
                      height: sample.height || asset.height,
                      boxes: sample.boxes || asset.boxes || [],
                      attrs: sample.attrs || asset.attrs || {},
                      descriptionAnnotations: sample.descriptionAnnotations || asset.descriptionAnnotations || [],
                      quality: sample.quality || asset.quality,
                    };
                  }
                  return asset;
                });
                return [...updatedExisting, ...newSamples.map((s) => ({
                  id: s.assetId,
                  batchId: batch.id,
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
                }))];
              });
            }).catch((e) => console.error('Failed to restore review samples:', e));
          }
        });
      }
      if (unitsRes.items?.length) {
        setUnits(unitsRes.items.map((u) => ({ ...u, fullName: u.fullName || u.full_name })));
      }
    } catch (e) {
      console.error('Failed to load backend data:', e);
    }
  }, [usingBackend, setAuthState, setBatches, setAssets, setPendingBatches, setPendingAssets, setUnits, setDatasetVersions, setExportTasks]);

  const reloadBatches = useCallback(async () => {
    if (!usingBackend) return;
    try {
      const [batchesRes, pendingBatchesRes] = await Promise.all([
        loadBatchesFromBackend({ page: 1 }),
        loadBatchesFromBackend({ page: 1, stockStatus: "未入库" }),
      ]);
      if (batchesRes.items?.length) setBatches(batchesRes.items);
      else setBatches([]);
      if (pendingBatchesRes.items?.length) setPendingBatches(pendingBatchesRes.items);
      else setPendingBatches([]);
    } catch (e) {
      console.error('Failed to reload batches:', e);
    }
  }, [usingBackend, setBatches, setPendingBatches]);

  const reloadAssets = useCallback(async () => {
    if (!usingBackend) {
      // Local mode - restore blob URLs
      const assetItems = assets.items || assets;
      if (assetItems.length) {
        restoreAssetBlobUrls(assetItems).then((restored) => setAssets(restored));
      }
      const pendingItems = pendingAssets.items || pendingAssets;
      if (pendingItems.length) {
        restoreAssetBlobUrls(pendingItems).then((restored) => setPendingAssets(restored));
      }
      return;
    }
    try {
      const data = await loadAssetsFromBackend({
        page: assetPage,
        keyword: filters.query || undefined,
        unitName: filters.org !== "全部" ? filters.org : undefined,
        batchName: filters.batch !== "全部" ? filters.batch : undefined,
        className: filters.classes.length ? filters.classes.join(" ") : (filters.class !== "全部" ? filters.class : undefined),
        scene: filters.scene !== "全部" ? filters.scene : undefined,
        light: filters.light !== "全部" ? filters.light : undefined,
        quality: filters.quality !== "全部" ? filters.quality : undefined,
        attrKey: filters.attrKey !== "全部" ? filters.attrKey : undefined,
        attrValue: filters.attrValue !== "全部" ? filters.attrValue : undefined,
      });
      setAssets(data);
    } catch (e) {
      console.error('Failed to reload assets:', e);
    }
  }, [usingBackend, assets, pendingAssets, assetPage, filters, setAssets, setPendingAssets]);

  // Load dataset versions effect
  useEffect(() => {
    if (!usingBackend) return;
    loadDatasetVersionsFromBackend().then((versions) => {
      if (versions.length) {
        setDatasetVersions((current) => {
          const merged = [...versions, ...current.filter((c) => !versions.find((v) => v.id === c.id))];
          return merged.slice(0, 20);
        });
      }
    }).catch((err) => console.error("加载数据集版本失败", err));
  }, [usingBackend, setDatasetVersions]);

  // Load users effect
  useEffect(() => {
    if (!usingBackend) return;
    loadUsersFromBackend().then((users) => {
      setAuthState((current) => ({ ...current, users }));
    }).catch((err) => console.error("加载用户列表失败", err));
  }, [usingBackend, setAuthState]);

  // Load export tasks effect
  useEffect(() => {
    if (!usingBackend) return;
    loadExportTasksFromBackend({ pageSize: 20 }).then((data) => {
      setExportTasks(data.items || []);
    }).catch((err) => console.error("加载导出任务失败", err));
  }, [usingBackend, setExportTasks]);

  // Backend mode asset loading effect
  useEffect(() => {
    if (!usingBackend) return;
    loadAssetsFromBackend({
      page: assetPage,
      keyword: filters.query || undefined,
      unitName: filters.org !== "全部" ? filters.org : undefined,
      batchName: filters.batch !== "全部" ? filters.batch : undefined,
      className: filters.classes.length ? filters.classes.join(" ") : (filters.class !== "全部" ? filters.class : undefined),
      scene: filters.scene !== "全部" ? filters.scene : undefined,
      light: filters.light !== "全部" ? filters.light : undefined,
      quality: filters.quality !== "全部" ? filters.quality : undefined,
      attrKey: filters.attrKey !== "全部" ? filters.attrKey : undefined,
      attrValue: filters.attrValue !== "全部" ? filters.attrValue : undefined,
    }).then((data) => {
      setAssets(data);
    }).catch((err) => console.error("加载资产失败", err));
  }, [usingBackend, assetPage, filters, setAssets]);

  // Local mode blob restoration effects
  useEffect(() => {
    if (usingBackend) return;
    const assetItems = assets.items || assets;
    if (!assetItems.length) return undefined;
    let cancelled = false;
    restoreAssetBlobUrls(assetItems).then((restoredAssets) => {
      if (!cancelled) setAssets(restoredAssets);
    });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (usingBackend) return;
    if (!pendingAssets.length) return undefined;
    let cancelled = false;
    restoreAssetBlobUrls(pendingAssets).then((restoredAssets) => {
      if (!cancelled) setPendingAssets(restoredAssets);
    });
    return () => { cancelled = true; };
  }, []);

  return {
    loadInitialData,
    reloadBatches,
    reloadAssets,
  };
}