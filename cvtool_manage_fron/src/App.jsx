import React, { Suspense, lazy, useEffect, useMemo, useRef, useState } from "react";
import JSZip from "jszip";
import { CheckCircle2, Layers3, LogOut } from "lucide-react";
import { deleteAssetBlob, loadPersistedState, restoreAssetBlobUrls, saveAssetBlob, savePersistedState } from "./utils/persistence.js";
import {
  isBackendEnabled,
  createYoloExportTask,
  downloadYoloExportDirect,
  createManifestExportTask,
  downloadManifestExportDirect,
  createAttributesExportTask,
  downloadAttributesExportDirect,
  downloadExportFile,
  loadDatasetVersionsFromBackend,
  saveDatasetVersionToBackend,
  updateDatasetVersionInBackend,
  deleteDatasetVersionInBackend,
  loginBackend,
  fetchMeBackend,
  loadUsersFromBackend,
  createUserInBackend,
  updateUserInBackend,
  deleteUserInBackend,
  setApiToken,
  loadExportTasksFromBackend,
  deleteExportTaskInBackend,
  loadUnitsFromBackend,
  createUnitInBackend,
  deleteUnitInBackend,
  loadBatchesFromBackend,
  createBatchInBackend,
  uploadBatchFiles,
  parseBatchFiles,
  deleteBatchInBackend,
  updateBatchReviewConfig,
  loadAssetsFromBackend,
  updateAssetInBackend,
  deleteAssetInBackend,
  loadReviewSamples,
  loadPendingAssetsForBatch,
  submitReviewDecision,
  stockInBatch,
  rejectDeleteBatch,
  loadStatsFromBackend,
  loadTrendFromBackend,
  loadDistributionFromBackend,
  loadClassImageDistributionFromBackend,
  getApiToken,
  getApiBaseUrl,
} from "./services/apiClient.js";
import {
  dataStemFromPath,
  fileNameFromPath,
  getQuality,
  hasImageExtension,
  isDescriptionJsonPath,
  normalizeImageAttributes,
  normalizeDescriptionAnnotations,
  nowText,
  parseClasses,
  parseYolo,
  publicAssetAttrs,
  readImageSize,
  stripHiddenSourceFields,
} from "./utils/parser.js";
import {
  assetMatchesAttributeFilters,
  assetMatchesClassFilters,
} from "./utils/assetFilters.js";
import {
  ROLE_OPTIONS,
  ROLE_PERMISSION_LABELS,
  ROLE_PERMISSIONS,
  hasPermission,
} from "./domain/auth/permissions.js";
import {
  deleteDatasetVersionRecord,
  loadDatasetVersionRecords,
} from "./repositories/datasetVersionRepository.js";
import { loadAuthState, saveAuthState } from "./repositories/authRepository.js";
import { NAV_ITEMS, allowedNavItemsForUser } from "./app/navConfig.jsx";
import { getAssetScene, localDayKey, localShortDay } from "./domain/stats/dashboardStats.js";
import { AuthView, OverviewView, IngestView, BatchesView, SettingsView } from "./views/AppLocalViews.jsx";
import { buildReviewRecord } from "./domain/review/reviewRecord.js";
import { buildExportTaskRecord } from "./domain/exports/exportTaskRecord.js";

const AssetsView = lazy(() => import("./views/AssetsView.jsx"));
const DatasetVersionsView = lazy(() => import("./views/DatasetVersionsView.jsx"));
const ExportTasksView = lazy(() => import("./views/ExportTasksView.jsx"));

function ViewFallback() {
  return <div className="view-loading">加载中...</div>;
}

function isBuiltInDemoBatch(batch = {}) {
  const id = `${batch.id || ""}`;
  const name = `${batch.name || ""}`;
  const sourceType = `${batch.sourceType || ""}`;
  return (
    id.startsWith("B-DEMO") ||
    id === "IMP_VEHICLE_DESC_005" ||
    name.startsWith("demo_") ||
    name === "descriptions_5_sample_match" ||
    name === "test_zip_fixed_demo" ||
    sourceType.includes("示例") ||
    sourceType.includes("演示") ||
    sourceType.includes("描述样本匹配")
  );
}

function isBuiltInDemoAsset(asset = {}) {
  const id = `${asset.id || ""}`;
  const imageUrl = `${asset.imageUrl || ""}`;
  return (
    id.startsWith("IMG-DEMO") ||
    id.startsWith("VEH-DEMO") ||
    imageUrl.startsWith("/vehicle-demo/") ||
    isBuiltInDemoBatch({ id: asset.batchId, name: asset.batchName, sourceType: asset.sourceType })
  );
}

function isBuiltInDemoVersion(version = {}) {
  const text = JSON.stringify(version).toLowerCase();
  return [
    "b-demo",
    "img-demo",
    "veh-demo",
    "imp_vehicle_desc_005",
    "descriptions_5_sample_match",
    "test_batch_low_quality",
    "test_zip_fixed_demo",
    "mock-low-quality",
  ].some((keyword) => text.includes(keyword));
}

function stripLegacyTaskFields(row = {}) {
  const { taskId, taskName, projectId, projectName, ...rest } = row;
  return rest;
}

function realBatches(rows = []) {
  return rows.filter((batch) => !isBuiltInDemoBatch(batch)).map(stripLegacyTaskFields);
}

function realAssets(rows = []) {
  return rows.filter((asset) => !isBuiltInDemoAsset(asset)).map(stripLegacyTaskFields);
}

function realDatasetVersions(rows = []) {
  return rows.filter((version) => version?.id && !isBuiltInDemoVersion(version));
}

function uniqueBatchName(baseName, existingNames = new Set(), seed = "") {
  const cleanBase = `${baseName || "batch"}`.trim() || "batch";
  if (!existingNames.has(cleanBase)) return cleanBase;

  const cleanSeed = `${seed || ""}`.replace(/[^A-Za-z0-9_-]/g, "").slice(-6);
  let index = 2;
  let candidate = cleanSeed ? `${cleanBase}_${cleanSeed}` : `${cleanBase}_${index}`;
  while (existingNames.has(candidate)) {
    candidate = `${cleanBase}_${index}`;
    index += 1;
  }
  return candidate;
}

function normalizeBatchNameCollisions(batchRows = [], assetRows = []) {
  const usedNames = new Set();
  const renamedById = new Map();
  const batches = batchRows.map((batch) => {
    const nextName = uniqueBatchName(batch.name, usedNames, batch.id);
    usedNames.add(nextName);
    if (nextName !== batch.name) renamedById.set(batch.id, nextName);
    return nextName === batch.name ? batch : { ...batch, name: nextName };
  });

  if (!renamedById.size) return { batches, assets: assetRows };
  return {
    batches,
    assets: assetRows.map((asset) => (
      renamedById.has(asset.batchId) ? { ...asset, batchName: renamedById.get(asset.batchId) } : asset
    )),
  };
}

/* ===================== App ===================== */
export default function App() {
  const zipInputRef = useRef(null);
  const folderInputRef = useRef(null);
  const persistedStateRef = useRef(null);
  const usingBackend = isBackendEnabled();
  if (persistedStateRef.current === null) {
    persistedStateRef.current = usingBackend ? null : (loadPersistedState() || false);
  }
  const persistedState = persistedStateRef.current || null;
  const initialData = usingBackend
    ? { batches: [], assets: [] }
    : normalizeBatchNameCollisions(
        realBatches(persistedState?.batches || []),
        realAssets(persistedState?.assets || []),
      );
  const [activeView, setActiveView] = useState(() => {
    const hash = typeof window === "undefined" ? "" : window.location.hash.replace("#", "");
    const allowed = new Set(NAV_ITEMS.map((i) => i.id));
    return allowed.has(hash) && !NAV_ITEMS.find((i) => i.id === hash)?.muted ? hash : "overview";
  });
  const [batches, setBatches] = useState(() => initialData.batches);
  const [assets, setAssets] = useState(() => initialData.assets);
  const [pendingBatches, setPendingBatches] = useState(() => persistedState?.pendingBatches || []);
  const [pendingAssets, setPendingAssets] = useState(() => persistedState?.pendingAssets || []);
  const [reviewRecords, setReviewRecords] = useState(() => persistedState?.reviewRecords || []);
  const [vehicleManifest, setVehicleManifest] = useState(null);
  const [backendStats, setBackendStats] = useState(null);
  const [backendTrend, setBackendTrend] = useState(null);
  const [backendEnvDistribution, setBackendEnvDistribution] = useState(null);
  const [backendClassImageDistribution, setBackendClassImageDistribution] = useState(null);
  const [selectedAssetId, setSelectedAssetId] = useState(() => initialData.assets.some((asset) => asset.id === persistedState?.selectedAssetId) ? persistedState.selectedAssetId : "");
  const [assetDrawerOpen, setAssetDrawerOpen] = useState(false);
  const [parseState, setParseState] = useState({ status: "idle", message: "等待上传真实数据", progress: 0 });
  const [toast, setToast] = useState("");
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(null);
  const [exportTasks, setExportTasks] = useState(() => usingBackend ? [] : (persistedState?.exportTasks || []));
  const [exporting, setExporting] = useState("");
  const [filters, setFilters] = useState({ query: "", org: "全部", task: "全部", scene: "全部", light: "全部", quality: "全部", batch: "全部", class: "全部", classes: [], attrKey: "全部", attrKeys: [], attrValue: "全部", attrPairs: [] });
  const [assetPage, setAssetPage] = useState(1);
  const [importForm, setImportForm] = useState({ batchName: `batch_${new Date().toISOString().slice(0, 10).replaceAll("-", "")}`, uploaderOrg: "" });
  const [authState, setAuthState] = useState(() => loadAuthState());
  const [authForm, setAuthForm] = useState({ username: "admin", password: "admin123", name: "", role: "数据管理员", unitName: "" });
  const currentUser = authState.currentUser;

  const [units, setUnits] = useState(() => {
    if (usingBackend) return [];
    return persistedState?.units || [];
  });
  const [unitDraft, setUnitDraft] = useState({ level1: "", level2: "", level3: "", level4: "", name: "", contact: "", description: "" });
  const [userDraft, setUserDraft] = useState({ username: "", password: "", name: "", role: "数据管理员", unitName: "" });

  const [datasetVersions, setDatasetVersions] = useState(() => {
    if (usingBackend) return [];
    const persisted = realDatasetVersions(persistedState?.datasetVersions || []);
    const local = realDatasetVersions(loadDatasetVersionRecords());
    const merged = [...persisted, ...local];
    return merged.filter((item, index, arr) => item?.id && arr.findIndex((row) => row.id === item.id) === index);
  });
  const [exportFilters, setExportFilters] = useState({ query: "", class: "全部", scene: "全部", quality: "全部", batch: "全部", uploadUnit: "全部" });
  const [exportConfig, setExportConfig] = useState({ uploadUnit: "", exportTime: new Date().toISOString().slice(0, 16), exporter: "" });
  const [selectedExportDatasetVersionId, setSelectedExportDatasetVersionId] = useState("");

  const selectedAsset = (assets.items || assets).find((a) => a.id === selectedAssetId) || (assets.items || assets)[0];
  const visibleNavItems = useMemo(() => allowedNavItemsForUser(currentUser), [currentUser]);
  const can = (permission) => hasPermission(currentUser, permission);
  const hideTopbarTitle = false;

  function requirePermission(permission, deniedMessage = "当前账号没有该操作权限") {
    if (can(permission)) return true;
    notify(deniedMessage);
    return false;
  }

  function changeView(viewId) {
    const item = NAV_ITEMS.find((row) => row.id === viewId);
    if (!item) return;
    if (!hasPermission(currentUser, item.permission)) {
      notify(`当前角色不能访问"${item.label}"`);
      return;
    }
    setActiveView(viewId);
  }

  useEffect(() => {
    if (typeof window === "undefined") return undefined;
    const onHashChange = () => {
      const nextHash = window.location.hash.replace("#", "");
      const nextItem = NAV_ITEMS.find((item) => item.id === nextHash && !item.muted);
      if (nextItem && hasPermission(currentUser, nextItem.permission)) setActiveView(nextItem.id);
    };
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, [currentUser]);

  useEffect(() => {
    if (!currentUser || !visibleNavItems.length) return;
    if (!visibleNavItems.some((item) => item.id === activeView)) {
      setActiveView(visibleNavItems[0].id);
    }
  }, [activeView, currentUser, visibleNavItems]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (!currentUser) {
      if (window.location.hash) {
        window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}`);
      }
      return;
    }
    const expectedHash = `#${activeView}`;
    if (window.location.hash !== expectedHash) {
      window.history.replaceState(null, "", expectedHash);
    }
  }, [activeView, currentUser]);

  useEffect(() => {
    if (!usingBackend || !currentUser) return;
    loadDatasetVersionsFromBackend().then((versions) => {
      if (versions.length) {
        setDatasetVersions((current) => {
          const merged = [...versions, ...current.filter((c) => !versions.find((v) => v.id === c.id))];
          return merged.slice(0, 20);
        });
      }
    }).catch((err) => console.error("加载数据集版本失败", err));
  }, [usingBackend, currentUser]);

  useEffect(() => {
    if (!usingBackend || !currentUser) return;
    loadUsersFromBackend().then((users) => {
      setAuthState((current) => ({ ...current, users }));
    }).catch((err) => console.error("加载用户列表失败", err));
  }, [usingBackend, currentUser]);

  useEffect(() => {
    if (!usingBackend || !currentUser) return;
    loadExportTasksFromBackend({ pageSize: 20 }).then((data) => {
      setExportTasks(data.items || []);
    }).catch((err) => console.error("加载导出任务失败", err));
  }, [usingBackend, currentUser]);

  useEffect(() => {
    if (!usingBackend || !currentUser) return;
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
  }, [usingBackend, currentUser, assetPage, filters]);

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

  useEffect(() => {
    if (usingBackend) return;
    savePersistedState({
      batches,
      assets,
      pendingBatches,
      pendingAssets,
      reviewRecords,
      units,
      exportTasks,
      selectedAssetId,
    });
  }, [batches, assets, pendingBatches, pendingAssets, reviewRecords, units, exportTasks, selectedAssetId]);

  useEffect(() => {
    saveAuthState(authState);
  }, [authState]);

  useEffect(() => {
    if (!usingBackend) return;

    async function loadBackendData() {
      try {
        const [meRes, statsRes, trendRes, batchesRes, pendingBatchesRes,
               envDistRes, weatherDistRes, lightDistRes, classImageDistRes,
               unitsRes] = await Promise.all([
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
        ]);

        if (meRes) {
          setAuthState({ users: [meRes], currentUser: meRes });
        }
        if (statsRes) {
          setBackendStats(statsRes);
        }
        if (trendRes) {
          setBackendTrend(trendRes);
        }
        if (classImageDistRes) {
          setBackendClassImageDistribution(classImageDistRes);
        }
        if (envDistRes || weatherDistRes || lightDistRes) {
          setBackendEnvDistribution({
            environment: envDistRes || [],
            weather: weatherDistRes || [],
            time_of_day: lightDistRes || [],
          });
        }
        if (unitsRes.items?.length) {
          setUnits(unitsRes.items.map((u) => ({ ...u, fullName: u.fullName || u.full_name })));
        }
        if (batchesRes.items?.length) setBatches(batchesRes.items);
        if (pendingBatchesRes.items?.length) {
          const mergedBatches = pendingBatchesRes.items.map((batch) => {
            const savedBatch = persistedState?.pendingBatches?.find((b) => b.id === batch.id);
            return {
              ...batch,
              reviewDecisions: savedBatch?.reviewDecisions || {},
              sampleAssets: savedBatch?.sampleAssets || [],
            };
          });
          setPendingBatches(mergedBatches);

          // If any batch has in_progress status with saved decisions but no sampleAssets, fetch samples
          mergedBatches.forEach((batch) => {
            if (batch.reviewStatus === "in_progress" && (!batch.sampleAssets || batch.sampleAssets.length === 0)) {
              loadReviewSamples(batch.id).then((result) => {
                const samples = result?.samples || [];
                const sampleAssetIds = samples.map((s) => s.assetId);
                setPendingBatches((current) => current.map((b) => {
                  if (b.id !== batch.id) return b;
                  // Use decisions from localStorage or backend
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
                  const merged = [
                    ...updatedExisting,
                    ...newSamples.map((s) => ({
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
                    })),
                  ];
                  return merged;
                });
              }).catch((e) => console.error('Failed to restore review samples:', e));
            }
          });
        }
      } catch (e) {
        console.error('Failed to load backend data:', e);
      }
    }

    loadBackendData();
  }, [usingBackend]);

  useEffect(() => {
    // Don't auto-fill exporter - let user fill it manually
  }, [currentUser]);

  useEffect(() => {
    if (!selectedExportDatasetVersionId) return;
    if (!datasetVersions.some((version) => version.id === selectedExportDatasetVersionId)) {
      setSelectedExportDatasetVersionId("");
    }
  }, [datasetVersions, selectedExportDatasetVersionId]);

  useEffect(() => {
    if (currentUser?.role !== "上传员") return;
    setImportForm((current) => ({ ...current, uploaderOrg: currentUser.unitName || "" }));
  }, [currentUser]);

  const stats = useMemo(() => {
    if (usingBackend && backendStats) return backendStats;
    // Return empty stats when no backend or backendStats unavailable
    return {};
  }, [usingBackend, backendStats]);

  const filteredAssets = useMemo(() => {
    const assetArray = assets?.items ?? assets ?? [];
    return assetArray.filter((asset) => {
      const q = filters.query.trim().toLowerCase();
      const rawAttrs = asset.attrs;
      const attrsObj = (typeof rawAttrs === "object" && rawAttrs !== null) ? rawAttrs : {};
      const attrSearchText = Object.entries(stripHiddenSourceFields(attrsObj)).map(([key, value]) => `${key} ${typeof value === "object" ? JSON.stringify(value) : value}`).join(" ");
      const boxes = asset.boxes || [];
      const qt = [asset.id, asset.fileName, asset.path, asset.batchName, asset.uploaderOrg, attrSearchText, boxes.map((b) => b.label).join(" ")].join(" ").toLowerCase();
      const classMatch = assetMatchesClassFilters(asset, filters);
      const batchMatch = filters.batch === "全部" || asset.batchName === filters.batch;
      const attrMatch = assetMatchesAttributeFilters(asset, filters);
      return (!q || qt.includes(q)) && (filters.org === "全部" || asset.uploaderOrg === filters.org) && classMatch && batchMatch && attrMatch;
    });
  }, [assets, filters]);

  const exportFilteredAssets = useMemo(() => {
    const assetArray = assets?.items ?? assets ?? [];
    return assetArray.filter((asset) => {
      const query = (exportFilters.query || "").trim().toLowerCase();
      const searchable = [asset.id, asset.fileName, asset.batchName, asset.uploaderOrg].join(" ").toLowerCase();
      const scene = getAssetScene(asset);
      const boxes = asset.boxes || [];
      const classMatch = exportFilters.class === "全部" || boxes.some((b) => b.label === exportFilters.class);
      const batchMatch = exportFilters.batch === "全部" || asset.batchName === exportFilters.batch;
      const unitMatch = exportFilters.uploadUnit === "全部" || asset.uploaderOrg === exportFilters.uploadUnit;
      return (!query || searchable.includes(query)) && unitMatch && (exportFilters.scene === "全部" || scene === exportFilters.scene) && (exportFilters.quality === "全部" || asset.quality === exportFilters.quality) && classMatch && batchMatch;
    });
  }, [assets, exportFilters]);

  function notify(message) { setToast(message); window.setTimeout(() => setToast(""), 3000); }

  async function loginAccount() {
    const username = authForm.username.trim();
    if (usingBackend) {
      try {
        const result = await loginBackend(username, authForm.password);
        setApiToken(result.token);
        const user = result.user;
        setAuthState({ users: [user], currentUser: user });
        setExportConfig((current) => ({ ...current, exporter: user.name }));
        notify(`已登录：${user.name}`);
      } catch (e) {
        notify(`登录失败：${e.message}`);
      }
      return;
    }
    const user = authState.users.find((item) => item.username === username && item.password === authForm.password);
    if (!user) { notify("账号或密码不正确"); return; }
    setAuthState((current) => ({ ...current, currentUser: user }));
    setExportConfig((current) => ({ ...current, exporter: user.name }));
    notify(`已登录：${user.name}`);
  }

  function logoutAccount() {
    if (usingBackend) {
      setApiToken("");
      setAuthState({ users: [], currentUser: null });
    } else {
      setAuthState((current) => ({ ...current, currentUser: null }));
    }
    setAuthForm((current) => ({ ...current, username: "", password: "", name: "" }));
  }

  function updateImportField(field, value) {
    if (field === "uploaderOrg" && currentUser?.role === "上传员") return;
    setImportForm((current) => ({ ...current, [field]: value }));
  }

  async function importZipBlob(blob, sourceType, sourceName) {
    if (!requirePermission("import_data", "当前账号没有导入数据权限")) return;
    setParseState({ status: "running", message: "正在创建批次...", progress: 10 });
    try {
      const batchName = uniqueBatchName(
        importForm.batchName.trim() || sourceName,
        new Set([...batches, ...pendingBatches].map((b) => b.name)),
        ""
      );
      const batchPayload = {
        batchName,
        uploaderOrg: currentUser?.role === "上传员" ? (currentUser.unitName || "") : (importForm.uploaderOrg || units[0]?.name || ""),
        sourceType,
      };
      const batchResult = await createBatchInBackend(batchPayload);

      setParseState({ status: "running", message: "正在上传 ZIP 文件...", progress: 30 });
      const formData = new FormData();
      formData.append("file", blob, blob.name || "data.zip");
      const token = getApiToken();
      const uploadRes = await fetch(`${getApiBaseUrl()}/import-batches/${batchResult.id}/zip`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        body: formData,
      });
      if (!uploadRes.ok) throw new Error("ZIP 上传失败");
      await uploadRes.json();

      setParseState({ status: "running", message: "正在解析文件...", progress: 70 });
      await parseBatchFiles(batchResult.id);

      setParseState({ status: "success", message: `ZIP 解析完成`, progress: 100 });
      notify(`导入完成`);

      // Reload all data after import
      const [batchesRes, pendingBatchesRes, statsRes] = await Promise.all([
        loadBatchesFromBackend({ page: 1 }),
        loadBatchesFromBackend({ page: 1, stockStatus: "未入库" }),
        loadStatsFromBackend(),
      ]);
      if (batchesRes.items?.length) setBatches(batchesRes.items);
      if (pendingBatchesRes.items?.length) setPendingBatches(pendingBatchesRes.items);
      if (statsRes) setBackendStats(statsRes);
    } catch (err) {
      setParseState({ status: "failed", message: `导入失败：${err.message}`, progress: 0 });
    }
  }

  async function handleZipUpload(e) {
    const file = e.target.files?.[0]; e.target.value = "";
    if (!file) return;
    if (!requirePermission("import_data", "当前账号没有导入数据权限")) return;
    setParseState({ status: "running", message: `正在读取 zip：${file.name}`, progress: 8 });
    try { await importZipBlob(file, "zip 上传", file.name); }
    catch (err) { setParseState({ status: "failed", message: `zip 解析失败：${err.message}`, progress: 0 }); }
  }

  async function handleFolderUpload(e) {
    const files = Array.from(e.target.files || []); e.target.value = "";
    if (!files.length) return;
    if (!requirePermission("import_data", "当前账号没有导入数据权限")) return;
    setParseState({ status: "running", message: `正在读取 ${files.length} 个本地文件`, progress: 8 });
    const entries = files.map((f) => ({ path: f.webkitRelativePath || f.name, getText: () => f.text(), getBlob: () => Promise.resolve(f) }));
    await importEntries(entries, "文件夹/多文件", `${files.length} files`);
  }

  async function collectDirectoryEntries(directoryHandle, parentPath = "") {
    const entries = [];
    for await (const [name, handle] of directoryHandle.entries()) {
      const path = parentPath ? `${parentPath}/${name}` : name;
      if (handle.kind === "directory") {
        entries.push(...await collectDirectoryEntries(handle, path));
      } else if (handle.kind === "file") {
        let filePromise = null;
        const getFile = () => {
          filePromise ||= handle.getFile();
          return filePromise;
        };
        entries.push({
          path,
          getText: async () => (await getFile()).text(),
          getBlob: () => getFile(),
        });
      }
    }
    return entries;
  }

  async function handleFolderPick() {
    if (!requirePermission("import_data", "当前账号没有导入数据权限")) return;
    if (typeof window === "undefined" || typeof window.showDirectoryPicker !== "function") {
      folderInputRef.current?.click();
      return;
    }
    try {
      const directoryHandle = await window.showDirectoryPicker({ mode: "read" });
      setParseState({ status: "running", message: `正在读取文件夹：${directoryHandle.name}`, progress: 8 });
      const entries = await collectDirectoryEntries(directoryHandle, directoryHandle.name);
      if (!entries.length) {
        setParseState({ status: "failed", message: "文件夹为空，未找到可解析文件", progress: 0 });
        return;
      }
      await importEntries(entries, "文件夹/系统目录", directoryHandle.name);
    } catch (err) {
      if (err?.name === "AbortError") return;
      setParseState({ status: "failed", message: `文件夹读取失败：${err.message}`, progress: 0 });
    }
  }

  async function importEntries(entries, sourceType, sourceName) {
    const imageEntries = entries.filter((e) => hasImageExtension(e.path));
    if (!imageEntries.length) { setParseState({ status: "failed", message: "没有找到图片文件，支持 jpg/jpeg/png/bmp/webp", progress: 0 }); return; }
    const classesEntry = entries.find((e) => fileNameFromPath(e.path).toLowerCase() === "classes.txt");
    const classes = classesEntry ? parseClasses(await classesEntry.getText()) : [];
    setParseState({ status: "running", message: "正在读取 YOLO 标注和描述 JSON", progress: 18 });
    const labels = new Map(); const attrs = new Map();
    for (const entry of entries) {
      const lower = entry.path.toLowerCase();
      const fname = fileNameFromPath(lower);
      const key = dataStemFromPath(entry.path);
      if (lower.endsWith(".txt") && fname !== "classes.txt") { labels.set(key, await entry.getText()); }
      if (isDescriptionJsonPath(entry.path)) {
        const attrKey = dataStemFromPath(entry.path);
        try { const raw = (await entry.getText()).replace(/^\uFEFF/, ""); attrs.set(attrKey, { data: JSON.parse(raw), error: null, source: entry.path }); }
        catch (err) { attrs.set(attrKey, { data: {}, error: err.message, source: entry.path }); }
      }
    }
    const batchName = uniqueBatchName(importForm.batchName.trim() || sourceName, new Set([...batches, ...pendingBatches].map((item) => item.name)), "");

    if (usingBackend) {
      try {
        setParseState({ status: "running", message: "正在创建批次...", progress: 18 });
        const batchPayload = {
          batchName,
          uploaderOrg: currentUser?.role === "上传员" ? (currentUser.unitName || "") : (importForm.uploaderOrg || units[0]?.name || ""),
          sourceType,
        };
        const batchResult = await createBatchInBackend(batchPayload);

        setParseState({ status: "running", message: "正在打包文件...", progress: 30 });
        const zip = new JSZip();
        for (const entry of entries) {
          const blob = await entry.getBlob();
          zip.file(entry.path, blob);
        }
        const zipBlob = await zip.generateAsync({ type: "blob" });

        setParseState({ status: "running", message: "正在上传 ZIP 文件...", progress: 50 });
        const formData = new FormData();
        formData.append("file", zipBlob, sourceName + ".zip");
        const token = getApiToken();
        const uploadRes = await fetch(`${getApiBaseUrl()}/import-batches/${batchResult.id}/zip`, {
          method: "POST",
          headers: { Authorization: `Bearer ${token}` },
          body: formData,
        });
        if (!uploadRes.ok) throw new Error("ZIP 上传失败");
        await uploadRes.json();

        setParseState({ status: "running", message: "正在解析文件...", progress: 80 });
        await parseBatchFiles(batchResult.id);

        setParseState({ status: "success", message: `ZIP 解析完成`, progress: 100 });
        notify(`导入完成`);

        // Reload all data after import
        const [batchesRes, pendingBatchesRes, statsRes] = await Promise.all([
          loadBatchesFromBackend({ page: 1 }),
          loadBatchesFromBackend({ page: 1, stockStatus: "未入库" }),
          loadStatsFromBackend(),
        ]);
        if (batchesRes.items?.length) setBatches(batchesRes.items);
        if (pendingBatchesRes.items?.length) setPendingBatches(pendingBatchesRes.items);
        if (statsRes) setBackendStats(statsRes);
      } catch (err) {
        console.error('Backend import failed:', err);
        setParseState({ status: "failed", message: `后端导入失败：${err.message}`, progress: 0 });
      }
      return;
    }

    const batchId = `B-${new Date().toISOString().slice(0, 10).replaceAll("-", "")}-${String(Date.now()).slice(-5)}`;
    const batch = {
      id: batchId,
      name: batchName,
      uploaderOrg: currentUser?.role === "上传员" ? (currentUser.unitName || "") : (importForm.uploaderOrg || units[0]?.name || ""),
      sourceType,
      classes,
      status: "pending_review",
      reviewStatus: "pending",
      reviewRatio: DEFAULT_REVIEW_SAMPLE_PERCENT,
      reviewSampleAssetIds: [],
      reviewDecisions: {},
      createdBy: currentUser?.name || "未登录用户",
      createdAt: nowText(),
    };
    const newAssets = [];
    for (let i = 0; i < imageEntries.length; i++) {
      const entry = imageEntries[i];
      const key = dataStemFromPath(entry.path);
      const blob = await entry.getBlob();
      const imageUrl = URL.createObjectURL(blob);
      const assetId = `IMG-${String(Date.now()).slice(-6)}-${String(i + 1).padStart(4, "0")}`;
      const blobKey = `asset-image-${assetId}`;
      await saveAssetBlob(blobKey, blob);
      const size = await readImageSize(imageUrl);
      const labelText = labels.get(key);
      const attrResult = attrs.get(key);
      const issues = [];
      if (!labels.has(key)) issues.push({ level: "warning", message: "缺少同名 YOLO txt 标注文件" });
      if (!attrs.has(key)) issues.push({ level: "warning", message: "缺少同名描述 JSON 文件" });
      if (attrResult?.error) issues.push({ level: "fail", message: `描述 JSON 解析失败：${attrResult.error}` });
      if (!classes.length) issues.push({ level: "warning", message: "未找到 classes.txt，类别以 class_id 展示" });
      const parsedLabel = parseYolo(labelText, classes);
      issues.push(...parsedLabel.issues);
      const attrData = attrResult?.data || {};
      const descriptionAnnotations = normalizeDescriptionAnnotations(attrData);
      const quality = getQuality(issues);
      newAssets.push({
        id: assetId, batchId, batchName: batch.name,
        fileName: fileNameFromPath(entry.path), path: entry.path, uploaderOrg: batch.uploaderOrg,
        createdBy: currentUser?.name || "未登录用户",
        imageUrl, blobKey, width: size.width, height: size.height, boxes: parsedLabel.boxes,
        attrs: normalizeImageAttributes(attrData, attrResult?.source),
        descriptionAnnotations, descriptionObjectCount: descriptionAnnotations.length, yoloObjectCount: parsedLabel.boxes?.length || 0,
        matchStatus: descriptionAnnotations.length === (parsedLabel.boxes?.length || 0) ? "matched" : "uploaded", quality, issues, createdAt: nowText(),
      });
      const progress = 25 + Math.round(((i + 1) / imageEntries.length) * 70);
      setParseState({ status: "running", message: `正在解析图片 ${i + 1}/${imageEntries.length}`, progress });
    }
    setPendingBatches((current) => [batch, ...current]);
    setPendingAssets((current) => [...newAssets, ...current]);
    setActiveView("ingest");
    setParseState({ status: "success", message: `已解析 ${newAssets.length} 张图片，已进入待人工质检暂存区，抽检通过后才会入库`, progress: 100 });
    notify(`导入完成：${batch.uploaderOrg} 上传的 ${newAssets.length} 张图片等待质检员抽检`);
  }

  function startEdit(asset) {
    if (!requirePermission("asset_edit", "当前账号没有编辑资产权限")) return;
    const editableAttrs = Object.fromEntries(Object.entries(publicAssetAttrs(asset)).filter(([key]) => !["upload_unit", "source_description"].includes(key)));
    setEditing(true);
    setDraft({
      fileName: asset.fileName, uploaderOrg: asset.uploaderOrg, quality: asset.quality,
      attrsText: JSON.stringify(editableAttrs, null, 2),
      attrRows: Object.entries(editableAttrs).map(([key, value]) => ({ id: key, key, value: typeof value === "object" ? JSON.stringify(value) : `${value}` })),
      targetEdits: (asset.descriptionAnnotations || (asset.boxes || []).map((box, idx) => ({
        target_id: `${asset.id}-${idx + 1}`, bbox_index: idx, class_name: box.label,
        attributes: {}, anchor: {}
      }))).map((t) => ({ ...t, attributes: stripHiddenSourceFields(t.attributes || {}) })),
    });
  }

  function saveEdit() {
    if (!requirePermission("asset_edit", "当前账号没有编辑资产权限")) return;
    let parsedAttrs = {};
    try { parsedAttrs = JSON.parse(draft.attrsText || "{}"); } catch { notify("属性 JSON 格式错误，无法保存"); return; }
    const updatedAsset = {
      ...selectedAsset, fileName: draft.fileName, uploaderOrg: selectedAsset.uploaderOrg || "", quality: draft.quality,
      attrs: { ...stripHiddenSourceFields(parsedAttrs), upload_unit: selectedAsset.uploaderOrg || "" },
      descriptionAnnotations: draft.targetEdits.map((t) => ({ ...t, attributes: stripHiddenSourceFields(t.attributes || {}) })),
    };

    if (usingBackend) {
      updateAssetInBackend(selectedAsset.id, {
        fileName: draft.fileName,
        quality: draft.quality,
        attrs: updatedAsset.attrs,
        descriptionAnnotations: updatedAsset.descriptionAnnotations,
      }).catch((e) => console.error('Failed to update asset:', e));
    }

    setAssets((current) => current.map((asset) => asset.id === selectedAsset.id ? updatedAsset : asset));
    setEditing(false); setDraft(null);
    notify("样本信息已更新");
  }

  function deleteAsset(assetId) {
    if (!requirePermission("asset_delete", "当前账号没有删除资产权限")) return;
    const assetItems = assets.items || assets;
    const asset = assetItems.find((a) => a.id === assetId);
    if (asset?.imageUrl?.startsWith("blob:")) URL.revokeObjectURL(asset.imageUrl);
    const next = assetItems.filter((a) => a.id !== assetId);
    if (usingBackend) {
      deleteAssetInBackend(assetId).catch((e) => console.error('Failed to delete asset:', e));
    }
    setAssets(next); setSelectedAssetId(next[0]?.id || ""); setEditing(false); setDraft(null); setAssetDrawerOpen(false);
    notify("样本已删除");
  }

  function addManualAsset() {
    if (!requirePermission("import_data", "当前账号没有导入数据权限")) return;
    changeView("ingest");
    notify("请通过导入批次上传真实数据");
  }

  function deleteBatch(batchId) {
    if (!requirePermission("batch_delete", "当前账号没有删除批次权限")) return;
    const assetItems = assets.items || assets;
    const related = assetItems.filter((a) => a.batchId === batchId);
    related.forEach((a) => { if (a.imageUrl?.startsWith("blob:")) URL.revokeObjectURL(a.imageUrl); });
    if (usingBackend) {
      deleteBatchInBackend(batchId)
        .then(async () => {
          // Reload all data from backend
          const [batchesRes, pendingBatchesRes] = await Promise.all([
            loadBatchesFromBackend({ page: 1 }),
            loadBatchesFromBackend({ page: 1, stockStatus: "未入库" }),
          ]);
          if (batchesRes.items?.length) setBatches(batchesRes.items);
          else setBatches([]);
          setAssetPage(1);
          if (pendingBatchesRes.items?.length) setPendingBatches(pendingBatchesRes.items);
          else setPendingBatches([]);
        })
        .catch((e) => console.error('Failed to delete batch:', e));
      return;
    }
    setBatches((c) => c.filter((b) => b.id !== batchId));
    setAssets((c) => c.filter((a) => a.batchId !== batchId));
    notify(`已删除批次及 ${related.length} 条资产`);
  }

  function updatePendingReviewRatio(batchId, value) {
    const ratio = Math.max(1, Math.min(100, Number(value) || DEFAULT_REVIEW_SAMPLE_PERCENT));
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
  }

  function startReviewSampling(batchId) {
    if (!requirePermission("review_batch", "当前账号没有人工质检权限")) return;

    loadReviewSamples(batchId)
      .then(async (result) => {
        const samples = result?.samples || [];
        const sampleAssetIds = samples.map((s) => s.assetId);
        notify(`已获取 ${samples.length} 个抽检样本，请逐条检查`);
        // Update pendingBatches with sample asset IDs (preserve existing decisions)
        setPendingBatches((current) => current.map((batch) => {
          if (batch.id !== batchId) return batch;
          const existingDecisions = batch.reviewDecisions || {};
          return {
            ...batch,
            reviewStatus: "in_progress",
            reviewSampleAssetIds: sampleAssetIds,
            reviewDecisions: existingDecisions
          };
        }));
        // Update pendingAssets with full sample data from backend (reset for this batch first)
        setPendingAssets((current) => {
          // Remove any existing assets for this batch, then add new samples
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
  }

  function loadBatchPendingAssets(batchId) {
    if (!requirePermission("review_batch", "当前账号没有人工质检权限")) return;

    loadPendingAssetsForBatch(batchId)
      .then((result) => {
        const assets = result?.items || [];
        if (!assets.length) {
          notify('该批次暂无待质检资产');
          return;
        }
        notify(`已加载 ${assets.length} 个待质检样本`);
        // Update pendingAssets with all assets for this batch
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
  }

  function markReviewSample(batchId, assetId, decision) {
    if (!requirePermission("review_batch", "当前账号没有人工质检权限")) return;
    if (!["pass", "fail"].includes(decision)) return;

    if (usingBackend) {
      submitReviewDecision(assetId, { decision, batchId })
        .then(() => {
          notify(`样本已标记为${decision === "pass" ? "通过" : "不通过"}`);
          // Update local state after successful submission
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
  }

  function approvePendingBatch(batchId) {
    if (!requirePermission("review_batch", "当前账号没有人工质检入库权限")) return;

    stockInBatch(batchId)
      .then(async () => {
        notify('抽检通过：批次已入库');
        // Reload all data from backend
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
        if (statsRes) setBackendStats(statsRes);
      })
      .catch((e) => {
        console.error('Failed to stock in batch:', e);
        notify('入库失败');
      });
  }

  function rejectPendingBatch(batchId) {
    if (!requirePermission("review_batch", "当前账号没有人工质检处理权限")) return;
    const confirmed = window.confirm(`确认抽检不通过并删除该批次的暂存数据？整改后需要重新上传。`);
    if (!confirmed) return;

    rejectDeleteBatch(batchId, {})
      .then(async () => {
        notify('抽检不通过：暂存数据已删除，请整改后重新上传');
        // Reload all data from backend
        const [batchesRes, pendingBatchesRes, statsRes] = await Promise.all([
          loadBatchesFromBackend({ page: 1 }),
          loadBatchesFromBackend({ page: 1, stockStatus: "未入库" }),
          loadStatsFromBackend(),
        ]);
        if (batchesRes.items?.length) setBatches(batchesRes.items);
        if (pendingBatchesRes.items?.length) setPendingBatches(pendingBatchesRes.items);
        else setPendingBatches([]);
        if (statsRes) setBackendStats(statsRes);
        else setPendingBatches([]);
      })
      .catch((e) => {
        console.error('Failed to reject batch:', e);
        notify('驳回失败');
      });
  }

  function openAssetDetail(assetId) { setSelectedAssetId(assetId); setEditing(false); setDraft(null); setAssetDrawerOpen(true); }
  function closeAssetDetail() { setAssetDrawerOpen(false); setEditing(false); setDraft(null); }

  function normalizeUnitDraft(draft = {}) {
    return ["level1", "level2", "level3", "level4"].map((key) => `${draft[key] || ""}`.trim().replace(/\s+/g, " "));
  }

  function unitHierarchy(unit = {}) {
    const levels = [unit.level1, unit.level2, unit.level3, unit.level4]
      .map((item) => `${item || ""}`.trim())
      .filter(Boolean);
    return unit.fullName || levels.join(" / ") || unit.name || "";
  }

  async function addUnit() {
    if (!requirePermission("settings_manage", "当前账号没有系统设置管理权限")) return;
    const [level1, level2, level3, level4] = normalizeUnitDraft(unitDraft);
    const rawLevels = [level1, level2, level3, level4];
    const firstEmptyIndex = rawLevels.findIndex((level) => !level);
    const hasSkippedLevel = firstEmptyIndex >= 0 && rawLevels.slice(firstEmptyIndex + 1).some(Boolean);
    if (hasSkippedLevel) { notify("单位层级不能跳级，请按一级到四级连续填写"); return; }
    if (rawLevels.some((level) => level.length > 24)) { notify("每级单位名称最多 24 个字符"); return; }
    if (rawLevels.some((level) => /[\\/]/.test(level))) { notify("单位名称不能包含 / 或 \\\\"); return; }
    const levels = rawLevels.filter(Boolean);
    const name = levels.at(-1) || (unitDraft.name || "").trim();
    const fullName = levels.length ? levels.join(" / ") : name;
    const contact = `${unitDraft.contact || ""}`.trim();
    const description = `${unitDraft.description || ""}`.trim();
    if (!name) { notify("至少填写一级单位名称"); return; }
    if (contact.length > 40) { notify("联系人 / 备注最多 40 个字符"); return; }
    if (description.length > 120) { notify("说明最多 120 个字符"); return; }
    if (units.some((unit) => unit.name === name)) { notify("显示单位已存在，会导致上传单位筛选歧义"); return; }
    if (units.some((unit) => unitHierarchy(unit) === fullName)) { notify("相同单位层级已存在"); return; }
    if (usingBackend) {
      try {
        await createUnitInBackend({ level1, level2, level3, level4, contact, description });
        const result = await loadUnitsFromBackend({ pageSize: 100 });
        setUnits(result.items.map((u) => ({ ...u, fullName: u.fullName || u.full_name })));
        setUnitDraft({ level1: "", level2: "", level3: "", level4: "", name: "", contact: "", description: "" });
        notify("单位已新增");
      } catch (e) {
        console.error("Failed to add unit:", e);
        notify("新增单位失败");
      }
      return;
    }
    setUnits((current) => [
      ...current,
      {
        id: `UNIT-${Date.now().toString(36).toUpperCase()}`,
        name,
        level1: level1 || name,
        level2,
        level3,
        level4,
        fullName,
        contact: contact || "未填写",
        description: description || "业务上传单位",
        status: "启用",
      },
    ]);
    setUnitDraft({ level1: "", level2: "", level3: "", level4: "", name: "", contact: "", description: "" });
    notify("单位已新增");
  }

  async function deleteUnit(unitId) {
    if (!requirePermission("settings_manage", "当前账号没有系统设置管理权限")) return;
    if (units.length <= 1) { notify("至少保留一个上传单位"); return; }
    const target = units.find((unit) => unit.id === unitId);
    if (target && authState.users.some((user) => (user.unitName || "") === target.name)) {
      notify("该单位已关联账号，请先调整账号关联单位");
      return;
    }

    if (usingBackend) {
      try {
        await deleteUnitInBackend(unitId);
        const result = await loadUnitsFromBackend({ pageSize: 100 });
        setUnits(result.items.map((u) => ({ ...u, fullName: u.fullName || u.full_name })));
        notify("单位已删除");
      } catch (e) {
        console.error("Failed to delete unit:", e);
        notify("删除单位失败");
      }
      return;
    }

    setUnits((current) => current.filter((unit) => unit.id !== unitId));
    notify("单位已删除");
  }

  async function addUserAccount() {
    if (!requirePermission("settings_manage", "当前账号没有账号管理权限")) return;
    const username = userDraft.username.trim();
    const password = userDraft.password.trim();
    const name = userDraft.name.trim() || username;
    const role = ROLE_OPTIONS.includes(userDraft.role) ? userDraft.role : "数据管理员";
    const unitName = userDraft.unitName || units[0]?.name || "";
    if (!username || !password) { notify("账号和密码不能为空"); return; }
    if (authState.users.some((user) => user.username === username)) { notify("账号已存在"); return; }

    if (usingBackend) {
      try {
        await createUserInBackend({ username, password, name, role, unitName });
        const users = await loadUsersFromBackend();
        setAuthState((current) => ({ ...current, users }));
        setUserDraft({ username: "", password: "", name: "", role: "数据管理员", unitName });
        notify(`账号已创建：${name}`);
      } catch (e) {
        console.error("Failed to add user:", e);
        notify("创建账号失败");
      }
      return;
    }

    const user = {
      id: `USER-${Date.now().toString(36).toUpperCase()}`,
      username,
      password,
      name,
      role,
      unitName,
      createdAt: nowText(),
    };
    setAuthState((current) => ({ ...current, users: [...current.users, user] }));
    setUserDraft({ username: "", password: "", name: "", role: "数据管理员", unitName });
    notify(`账号已创建：${name}`);
  }

  async function updateUserRole(userId, role) {
    if (!requirePermission("settings_manage", "当前账号没有权限分配权限")) return;
    if (!ROLE_OPTIONS.includes(role)) return;
    const target = authState.users.find((user) => user.id === userId);
    const adminCount = authState.users.filter((user) => user.role === "管理员").length;
    if (target?.role === "管理员" && role !== "管理员" && adminCount <= 1) {
      notify("至少保留一个管理员账号");
      return;
    }

    if (usingBackend) {
      try {
        await updateUserInBackend(userId, { role });
        const users = await loadUsersFromBackend();
        const currentUserNext = currentUser?.id === userId ? users.find((u) => u.id === userId) : currentUser;
        setAuthState((current) => ({ ...current, users, currentUser: currentUserNext }));
        notify("账号权限已更新");
      } catch (e) {
        console.error("Failed to update user role:", e);
        notify("更新账号权限失败");
      }
      return;
    }

    setAuthState((current) => {
      const users = current.users.map((user) => user.id === userId ? { ...user, role } : user);
      const currentUserNext = current.currentUser?.id === userId ? { ...current.currentUser, role } : current.currentUser;
      return { ...current, users, currentUser: currentUserNext };
    });
    notify("账号权限已更新");
  }

  async function updateUserUnit(userId, unitName) {
    if (!requirePermission("settings_manage", "当前账号没有账号管理权限")) return;
    const nextUnit = unitName || "";

    if (usingBackend) {
      try {
        await updateUserInBackend(userId, { unitName: nextUnit });
        const users = await loadUsersFromBackend();
        const currentUserNext = currentUser?.id === userId ? users.find((u) => u.id === userId) : currentUser;
        setAuthState((current) => ({ ...current, users, currentUser: currentUserNext }));
        notify("账号关联单位已更新");
      } catch (e) {
        console.error("Failed to update user unit:", e);
        notify("更新账号关联单位失败");
      }
      return;
    }

    setAuthState((current) => {
      const users = current.users.map((user) => user.id === userId ? { ...user, unitName: nextUnit } : user);
      const currentUserNext = current.currentUser?.id === userId ? { ...current.currentUser, unitName: nextUnit } : current.currentUser;
      return { ...current, users, currentUser: currentUserNext };
    });
    notify("账号关联单位已更新");
  }

  async function deleteUserAccount(userId) {
    if (!requirePermission("settings_manage", "当前账号没有账号管理权限")) return;
    if (currentUser?.id === userId) { notify("不能删除当前登录账号"); return; }
    if (authState.users.length <= 1) { notify("至少保留一个账号"); return; }
    const target = authState.users.find((user) => user.id === userId);
    if (target?.role === "管理员" && authState.users.filter((user) => user.role === "管理员").length <= 1) {
      notify("至少保留一个管理员账号");
      return;
    }

    if (usingBackend) {
      try {
        await deleteUserInBackend(userId);
        const users = await loadUsersFromBackend();
        const currentUserNext = currentUser?.id === userId ? null : currentUser;
        setAuthState((current) => ({ ...current, users, currentUser: currentUserNext }));
        notify("账号已删除");
      } catch (e) {
        console.error("Failed to delete user:", e);
        notify("删除账号失败");
      }
      return;
    }

    setAuthState((current) => ({ ...current, users: current.users.filter((user) => user.id !== userId) }));
    notify("账号已删除");
  }

  function saveDatasetVersion(record) {
    console.log("saveDatasetVersion called", record);
    if (!requirePermission("dataset_manage", "当前账号没有构建数据集版本权限")) return;
    if (usingBackend) {
      saveDatasetVersionToBackend({
        name: record.name || record.manifest?.name || "训练数据集",
        version: record.version || record.manifest?.version || "v1.0.0",
        batchIds: record.manifest?.batch_ids || record.manifest?.selected_batches || [],
        filters: record.manifest?.filters || {},
        splitEnabled: record.splitEnabled || record.manifest?.split_enabled || false,
        splitConfig: record.manifest?.split || { train: 80, val: 10, test: 10 },
        assetIds: record.manifest?.asset_ids || record.manifest?.assetIds || [],
        selectedClasses: record.manifest?.selected_classes || [],
        imageCount: record.imageCount || record.manifest?.selected_image_count || 0,
        objectCount: record.objectCount || record.manifest?.selected_object_count || 0,
        splitCounts: record.splitCounts || record.manifest?.splitCounts || null,
      }).then((saved) => {
        setDatasetVersions((current) => {
          const next = [saved, ...current.filter((item) => item.id !== saved.id)].slice(0, 20);
          return next;
        });
        notify("数据集已保存到服务器");
      }).catch((err) => notify(`保存失败：${err.message}`));
    } else {
      saveDatasetVersionRecord(record);
      setDatasetVersions((current) => {
        const next = [record, ...current.filter((item) => item.id !== record.id)].slice(0, 20);
        return next;
      });
    }
  }

  function deleteDatasetVersion(versionId) {
    if (!requirePermission("dataset_manage", "当前账号没有删除数据集版本权限")) return;
    if (usingBackend) {
      deleteDatasetVersionInBackend(versionId).then(() => {
        setDatasetVersions((current) => current.filter((item) => item.id !== versionId));
        setSelectedExportDatasetVersionId((current) => (current === versionId ? "" : current));
        notify("数据集版本已删除");
      }).catch((err) => notify(`删除失败：${err.message}`));
    } else {
      setDatasetVersions((current) => current.filter((item) => item.id !== versionId));
      setSelectedExportDatasetVersionId((current) => (current === versionId ? "" : current));
      deleteDatasetVersionRecord(versionId);
      notify("数据集版本已删除");
    }
  }

  function openExportForDataset(versionId) {
    if (!requirePermission("view_exports", "当前账号不能访问导出任务")) return;
    if (versionId && versionId !== "全部") {
      setSelectedExportDatasetVersionId(versionId);
      notify("已进入导出任务，请填写导出信息");
    } else {
      notify("已进入导出任务记录");
    }
    changeView("exports");
  }

  function deleteExportTask(taskId) {
    if (!requirePermission("export_data", "当前账号没有删除导出任务权限")) return;
    if (usingBackend) {
      deleteExportTaskInBackend(taskId).then(() => {
        setExportTasks((current) => current.filter((task) => task.id !== taskId));
        notify("导出任务已删除");
      }).catch((err) => notify(`删除失败：${err.message}`));
    } else {
      setExportTasks((current) => current.filter((task) => task.id !== taskId));
      notify("导出任务已删除");
    }
  }

  function recordExportTask(type, fileName, description, targetAssets, meta = {}) {
    if (usingBackend) return;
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
    setExportTasks((current) => [record, ...current]);
  }

  async function exportYoloAssets(targetAssets, description = "图片、labels、属性、目标属性与 manifest", filePrefix = "cv_yolo_export", meta = {}) {
    if (!targetAssets.length && !meta.datasetVersionId) { notify("当前没有可导出的数据"); return; }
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
      // Reload export tasks to show the new task in history
      if (result.taskId) {
        loadExportTasksFromBackend({ pageSize: 20 }).then((data) => {
          setExportTasks(data.items || []);
        }).catch((err) => console.error("刷新导出任务失败", err));
      }
      recordExportTask("YOLO ZIP", result.fileName || `${filePrefix}.zip`, description, targetAssets, meta);
      notify(`已生成导出包：${result.fileName || filePrefix}`);
    } catch (err) { notify(`导出失败：${err.message}`); }
    finally { setExporting(""); }
  }

  async function handleExportYoloPackage(targetAssets = exportFilteredAssets, meta = {}) {
    if (!requirePermission("export_data", "当前账号没有导出数据权限")) return;
    await exportYoloAssets(targetAssets, "按数据集版本导出的训练数据、labels、属性与 manifest", "cv_yolo_export", meta);
  }

  async function handleExportDatasetYolo(targetAssets, datasetRecord) {
    if (!requirePermission("export_data", "当前账号没有导出数据权限")) return;
    await exportYoloAssets(
      targetAssets,
      `数据集版本 ${datasetRecord?.manifest?.name || "未命名"} ${datasetRecord?.manifest?.version || ""} 选择样本、labels、属性与 manifest`,
      `cv_dataset_${datasetRecord?.id || "version"}`,
      datasetRecord ? { datasetVersionId: datasetRecord.id, datasetVersionName: `${datasetRecord.manifest?.name || datasetRecord.name} ${datasetRecord.manifest?.version || ""}`.trim() } : {},
    );
  }

  async function handleExportManifest(targetAssets = exportFilteredAssets, meta = {}) {
    if (!requirePermission("export_data", "当前账号没有导出数据权限")) return;
    if (!targetAssets.length && !meta.datasetVersionId) { notify("当前没有可导出的数据"); return; }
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
      // Reload export tasks to show the new task in history
      if (result.taskId) {
        loadExportTasksFromBackend({ pageSize: 20 }).then((data) => {
          setExportTasks(data.items || []);
        }).catch((err) => console.error("刷新导出任务失败", err));
      }
      recordExportTask("Manifest JSON", result.fileName || "cv_manifest.json", "按数据集版本导出的批次、上传单位、类别和样本索引", targetAssets, meta);
      notify(`已导出 manifest：${result.fileName || "cv_manifest.json"}`);
    } catch (err) { notify(`导出失败：${err.message}`); }
    finally { setExporting(""); }
  }

  async function handleExportAttributes(targetAssets = exportFilteredAssets, meta = {}) {
    if (!requirePermission("export_data", "当前账号没有导出数据权限")) return;
    if (!targetAssets.length && !meta.datasetVersionId) { notify("当前没有可导出的数据"); return; }
    setExporting("attributes");
    try {
      const assetIds = targetAssets.length > 0 ? targetAssets.map((a) => a.asset_no) : null;
      const result = await downloadAttributesExportDirect({
        datasetVersionId: meta.datasetVersionId || null,
        assetIds,
        meta,
      }, "cv_attributes.json");
      // Reload export tasks to show the new task in history
      if (result.taskId) {
        loadExportTasksFromBackend({ pageSize: 20 }).then((data) => {
          setExportTasks(data.items || []);
        }).catch((err) => console.error("刷新导出任务失败", err));
      }
      recordExportTask("属性 JSON", result.fileName || "cv_attributes.json", "按数据集版本导出的图像属性、目标属性和 YOLO 对象索引", targetAssets, meta);
      notify(`已导出属性数据：${result.fileName || "cv_attributes.json"}`);
    } catch (err) { notify(`导出失败：${err.message}`); }
    finally { setExporting(""); }
  }

  const trendData = useMemo(() => {
    if (usingBackend && backendTrend?.length) {
      return backendTrend;
    }
    // Fallback: compute from local assets (offline mode)
    const data = [];
    const rowsByDay = new Map();
    for (let i = 29; i >= 0; i--) {
      const date = new Date();
      date.setDate(date.getDate() - i);
      const key = localDayKey(date);
      const row = { key, date: localShortDay(date) };
      rowsByDay.set(key, row);
      data.push(row);
    }
    return data;
  }, [usingBackend, backendTrend, assets]);

  if (!currentUser) {
    return (
      <>
        <AuthView authForm={authForm} setAuthForm={setAuthForm} onLogin={loginAccount} />
        <div className={`toast ${toast ? "show" : ""}`} role="status" aria-live="polite"><CheckCircle2 size={15} />{toast}</div>
      </>
    );
  }

  return (
    <div className="workspace">
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-icon"><Layers3 size={18} /></span>
          <div><strong>CV训练数据管理平台</strong><small>本地数据管理</small></div>
        </div>
        <nav className="nav-list" aria-label="主导航">
          {visibleNavItems.map((item) => {
            const Icon = item.icon;
            return (
              <button key={item.id} type="button" className={`${activeView === item.id ? "active" : ""} ${item.muted ? "muted" : ""}`}
                onClick={() => changeView(item.id)}>
                <Icon size={16} />{item.label}
              </button>
            );
          })}
        </nav>
        <div className="side-summary">
          <span>当前资产</span>
          <strong>{(stats?.totalImages || 0).toLocaleString("zh-CN")} 张</strong>
          <small>{(stats?.totalObjects || 0).toLocaleString("zh-CN")} 个标注框</small>
        </div>
      </aside>

      <main className="main" data-view={activeView}>
        <header className="topbar">
          <div className={`topbar-title-slot ${hideTopbarTitle ? "empty" : ""}`}>
            {!hideTopbarTitle && <h1>{NAV_ITEMS.find((i) => i.id === activeView)?.label}</h1>}
          </div>
          <div className="top-actions">
            <div className="user-chip"><span>{currentUser.name}</span><small>{currentUser.role}</small></div>
            <button className="secondary-button" type="button" onClick={logoutAccount}><LogOut size={14} />退出</button>
          </div>
        </header>

        <div className="content-area">
          <Suspense fallback={<ViewFallback />}>
          {activeView === "overview" && <OverviewView stats={stats} batches={batches} assets={assets} datasetVersions={datasetVersions} exportTasks={exportTasks} trendData={trendData} envDistribution={backendEnvDistribution} classImageDistribution={backendClassImageDistribution} setActiveView={changeView} />}
          {activeView === "ingest" && (
            <>
          <IngestView importForm={importForm} updateImportField={updateImportField} zipInputRef={zipInputRef} folderInputRef={folderInputRef} handleZipUpload={handleZipUpload} handleFolderUpload={handleFolderUpload} handleFolderPick={handleFolderPick} parseState={parseState} stats={stats} units={units} pendingBatchCount={pendingBatches.length} canImport={can("import_data")} currentUser={currentUser} />
              <BatchesView
                batches={batches}
                assets={assets}
                pendingBatches={pendingBatches}
                pendingAssets={pendingAssets}
                reviewRecords={reviewRecords}
                updatePendingReviewRatio={updatePendingReviewRatio}
                startReviewSampling={startReviewSampling}
                loadBatchPendingAssets={loadBatchPendingAssets}
                markReviewSample={markReviewSample}
                approvePendingBatch={approvePendingBatch}
                rejectPendingBatch={rejectPendingBatch}
                deleteBatch={deleteBatch}
                canDeleteBatch={can("batch_delete")}
                canReviewBatch={can("review_batch")}
              />
            </>
          )}
          {activeView === "assets" && (
            <AssetsView
              filters={filters}
              setFilters={setFilters}
              assetPage={assetPage}
              setAssetPage={setAssetPage}
              stats={stats}
              scenes={stats?.scenes || []}
              batches={batches}
              allAssets={assets}
              assets={usingBackend ? assets : filteredAssets}
              selectedAsset={selectedAsset}
              openAssetDetail={openAssetDetail}
              drawerOpen={assetDrawerOpen}
              editing={editing}
              draft={draft}
              setDraft={setDraft}
              startEdit={startEdit}
              saveEdit={saveEdit}
              cancelEdit={() => { setEditing(false); setDraft(null); }}
              deleteAsset={deleteAsset}
              closeAssetDetail={closeAssetDetail}
              canEditAsset={can("asset_edit")}
              canDeleteAsset={can("asset_delete")}
              onLoadAssets={loadAssetsFromBackend}
            />
          )}
          {activeView === "datasets" && <DatasetVersionsView stats={stats} batches={batches} assets={assets} datasetVersions={datasetVersions} onSaveVersion={saveDatasetVersion} onDeleteVersion={deleteDatasetVersion} onOpenExports={openExportForDataset} canManageDatasets={can("dataset_manage")} />}
          {activeView === "exports" && <ExportTasksView stats={stats} assets={assets} units={units} datasetVersions={datasetVersions} selectedDatasetVersionId={selectedExportDatasetVersionId} onSelectDatasetVersion={setSelectedExportDatasetVersionId} exportTasks={exportTasks} exporting={exporting} exportConfig={exportConfig} setExportConfig={setExportConfig} onExportYolo={handleExportYoloPackage} onExportManifest={handleExportManifest} onExportAttributes={handleExportAttributes} onDeleteTask={deleteExportTask} canExport={can("export_data")} />}
          {activeView === "settings" && (
            <SettingsView
              units={units}
              unitDraft={unitDraft}
              setUnitDraft={setUnitDraft}
              onAddUnit={addUnit}
              onDeleteUnit={deleteUnit}
              users={authState.users}
              userDraft={userDraft}
              setUserDraft={setUserDraft}
              onAddUser={addUserAccount}
              onUpdateUserRole={updateUserRole}
              onUpdateUserUnit={updateUserUnit}
              onDeleteUser={deleteUserAccount}
              rolePermissions={ROLE_PERMISSIONS}
              permissionLabels={ROLE_PERMISSION_LABELS}
            />
          )}
          </Suspense>
        </div>
      </main>

      <div className={`toast ${toast ? "show" : ""}`} role="status" aria-live="polite"><CheckCircle2 size={15} />{toast}</div>
    </div>
  );
}
