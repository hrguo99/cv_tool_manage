import React, { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { CheckCircle2, Layers3, LogOut } from "lucide-react";
import { isBackendEnabled } from "./services/apiClient.js";
import {
  hasPermission,
  ROLE_PERMISSION_LABELS,
  ROLE_PERMISSIONS,
} from "./domain/auth/permissions.js";
import { publicAssetAttrs, stripHiddenSourceFields } from "./utils/parser.js";
import { NAV_ITEMS, allowedNavItemsForUser } from "./app/navConfig.jsx";
import { AuthView, OverviewView, IngestView, BatchesView, SettingsView } from "./views/AppLocalViews.jsx";
import { AppProvider } from "./AppProvider.jsx";
import { useAuthContext } from "./contexts/AuthContext.jsx";
import { useDataContext } from "./contexts/DataContext.jsx";
import { useUIContext } from "./contexts/UIContext.jsx";
import { useAuthWorkflow } from "./hooks/useAuthWorkflow.js";
import { useImportWorkflow } from "./hooks/useImportWorkflow.js";
import { useBatchReviewWorkflow } from "./hooks/useBatchReviewWorkflow.js";
import { useExportWorkflow } from "./hooks/useExportWorkflow.js";
import { useDataOperations } from "./hooks/useDataOperations.js";
import { usePlatformData } from "./hooks/usePlatformData.js";
import { savePersistedState } from "./utils/persistence.js";
import { assetMatchesClassFilters, assetMatchesAttributeFilters } from "./utils/assetFilters.js";
import { getAssetScene, localDayKey, localShortDay } from "./domain/stats/dashboardStats.js";
import { uniqueBatchName } from "./utils/batchUtils.js";

const AssetsView = lazy(() => import("./views/AssetsView.jsx"));
const DatasetVersionsView = lazy(() => import("./views/DatasetVersionsView.jsx"));
const ExportTasksView = lazy(() => import("./views/ExportTasksView.jsx"));

function ViewFallback() {
  return <div className="view-loading">加载中...</div>;
}

/* ===================== Inner App (uses hooks) ===================== */
function InnerApp() {
  const { currentUser, authForm, setAuthForm } = useAuthContext();
  const { batches, assets, pendingBatches, pendingAssets, units, datasetVersions, exportTasks, setBatches, setPendingBatches, setPendingAssets, setUnits, setDatasetVersions, setExportTasks, setAssets } = useDataContext();
  const { activeView, setActiveView, toast, setToast, filters, setFilters, assetPage, setAssetPage, exportFilters, setExportFilters, exportConfig, setExportConfig, parseState, setParseState, editing, setEditing, draft, setDraft, selectedAssetId, setSelectedAssetId, assetDrawerOpen, setAssetDrawerOpen, selectedExportDatasetVersionId, setSelectedExportDatasetVersionId, exporting, setExporting, notify, changeView } = useUIContext();
  const { loginAccount, logoutAccount } = useAuthWorkflow();
  const { handleZipUpload, handleFolderUpload, handleFolderPick } = useImportWorkflow();
  const { updatePendingReviewRatio, startReviewSampling, loadBatchPendingAssets, markReviewSample, approvePendingBatch, rejectPendingBatch } = useBatchReviewWorkflow();
  const { handleExportYoloPackage, handleExportManifest, handleExportAttributes, openExportForDataset } = useExportWorkflow();
  const { deleteAsset, deleteBatch, addUnit, deleteUnit, addUserAccount, updateUserRole, updateUserUnit, deleteUserAccount, normalizeUnitDraft, unitHierarchy } = useDataOperations();
  const { loadInitialData, reloadBatches, reloadAssets } = usePlatformData();

  const usingBackend = isBackendEnabled();
  const persistedStateRef = useRef(null);
  if (persistedStateRef.current === null) {
    persistedStateRef.current = usingBackend ? null : (loadPersistedState() || false);
  }
  const persistedState = persistedStateRef.current || null;

  const zipInputRef = useRef(null);
  const folderInputRef = useRef(null);

  // Initialize data on mount
  useEffect(() => {
    loadInitialData();
  }, []);

  // Persist state to localStorage
  useEffect(() => {
    if (usingBackend) return;
    savePersistedState({
      batches,
      assets,
      pendingBatches,
      pendingAssets,
      units,
      exportTasks,
      selectedAssetId,
    });
  }, [batches, assets, pendingBatches, pendingAssets, units, exportTasks, selectedAssetId, usingBackend]);

  // Hash change listener for navigation
  useEffect(() => {
    if (typeof window === "undefined") return undefined;
    const onHashChange = () => {
      const nextHash = window.location.hash.replace("#", "");
      const nextItem = NAV_ITEMS.find((item) => item.id === nextHash && !item.muted);
      if (nextItem && hasPermission(currentUser, nextItem.permission)) setActiveView(nextItem.id);
    };
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, [currentUser, setActiveView]);

  // Sync activeView with allowed nav items
  useEffect(() => {
    if (!currentUser || !allowedNavItemsForUser(currentUser).length) return;
    const visibleNavItems = allowedNavItemsForUser(currentUser);
    if (!visibleNavItems.some((item) => item.id === activeView)) {
      setActiveView(visibleNavItems[0].id);
    }
  }, [activeView, currentUser, setActiveView]);

  // Sync URL hash with activeView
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

  // Auto-fill uploaderOrg for uploaders
  useEffect(() => {
    if (currentUser?.role !== "上传员") return;
    setParseState((current) => ({ ...current })); // Trigger re-render if needed
  }, [currentUser]);

  // Clear selected export version if it no longer exists
  useEffect(() => {
    if (!selectedExportDatasetVersionId) return;
    if (!datasetVersions.some((version) => version.id === selectedExportDatasetVersionId)) {
      setSelectedExportDatasetVersionId("");
    }
  }, [datasetVersions, selectedExportDatasetVersionId, setSelectedExportDatasetVersionId]);

  const visibleNavItems = useMemo(() => allowedNavItemsForUser(currentUser), [currentUser]);
  const can = (permission) => hasPermission(currentUser, permission);
  const hideTopbarTitle = false;

  function requirePermission(permission, deniedMessage = "当前账号没有该操作权限") {
    if (can(permission)) return true;
    notify(deniedMessage);
    return false;
  }

  function changeViewHandler(viewId) {
    const item = NAV_ITEMS.find((row) => row.id === viewId);
    if (!item) return;
    if (!hasPermission(currentUser, item.permission)) {
      notify(`当前角色不能访问"${item.label}"`);
      return;
    }
    setActiveView(viewId);
  }

  function updateImportField(field, value) {
    if (field === "uploaderOrg" && currentUser?.role === "上传员") return;
    setParseState((current) => ({ ...current, [field]: value }));
  }

  const [backendStats, setBackendStats] = useState(null);
  const [backendTrend, setBackendTrend] = useState(null);
  const [backendTrendByUnit, setBackendTrendByUnit] = useState(null);
  const [backendEnvDistribution, setBackendEnvDistribution] = useState(null);
  const [backendClassImageDistribution, setBackendClassImageDistribution] = useState(null);

  const stats = useMemo(() => {
    if (usingBackend && backendStats) return backendStats;
    return {};
  }, [usingBackend, backendStats]);

  // Load backend stats
  useEffect(() => {
    if (!usingBackend || !currentUser) return;
    Promise.all([
      import("./services/apiClient.js").then(m => m.loadStatsFromBackend()),
      import("./services/apiClient.js").then(m => m.loadTrendFromBackend(30)),
      import("./services/apiClient.js").then(m => m.loadTrendByUnitFromBackend(30)),
      import("./services/apiClient.js").then(m => m.loadDistributionFromBackend("environment")),
      import("./services/apiClient.js").then(m => m.loadDistributionFromBackend("weather")),
      import("./services/apiClient.js").then(m => m.loadDistributionFromBackend("time_of_day")),
      import("./services/apiClient.js").then(m => m.loadClassImageDistributionFromBackend()),
    ]).then(([statsRes, trendRes, trendByUnitRes, envDistRes, weatherDistRes, lightDistRes, classImageDistRes]) => {
      if (statsRes) setBackendStats(statsRes);
      if (trendRes) setBackendTrend(trendRes);
      if (trendByUnitRes) setBackendTrendByUnit(trendByUnitRes);
      if (classImageDistRes) setBackendClassImageDistribution(classImageDistRes);
      if (envDistRes || weatherDistRes || lightDistRes) {
        setBackendEnvDistribution({
          environment: envDistRes || [],
          weather: weatherDistRes || [],
          time_of_day: lightDistRes || [],
        });
      }
    }).catch((err) => console.error("加载统计信息失败", err));
  }, [usingBackend, currentUser]);

  const filteredAssets = useMemo(() => {
    const assetArray = assets?.items ?? assets ?? [];
    return assetArray.filter((asset) => {
      const q = filters.query.trim().toLowerCase();
      const rawAttrs = asset.attrs;
      const attrsObj = (typeof rawAttrs === "object" && rawAttrs !== null) ? rawAttrs : {};
      const attrSearchText = Object.entries(asset.attrs || {}).map(([key, value]) => `${key} ${typeof value === "object" ? JSON.stringify(value) : value}`).join(" ");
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

  const trendData = useMemo(() => {
    if (usingBackend && backendTrend?.length) {
      return backendTrend;
    }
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

  const selectedAsset = (assets.items || assets).find((a) => a.id === selectedAssetId) || (assets.items || assets)[0];

  // Handlers for asset editing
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
      }))).map((t) => ({ ...t, attributes: t.attributes || {} })),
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
      import("./services/apiClient.js").then(m => m.updateAssetInBackend(selectedAsset.id, {
        fileName: draft.fileName,
        quality: draft.quality,
        attrs: updatedAsset.attrs,
        descriptionAnnotations: updatedAsset.descriptionAnnotations,
      })).catch((e) => console.error('Failed to update asset:', e));
    }

    setAssets((current) => current.map((asset) => asset.id === selectedAsset.id ? updatedAsset : asset));
    setEditing(false); setDraft(null);
    notify("样本信息已更新");
  }

  function closeAssetDetail() { setAssetDrawerOpen(false); setEditing(false); setDraft(null); }
  function cancelEdit() { setEditing(false); setDraft(null); }

  // Handlers for dataset version management
  function saveDatasetVersion(record) {
    console.log("saveDatasetVersion called", record);
    if (!requirePermission("dataset_manage", "当前账号没有构建数据集版本权限")) return;
    if (usingBackend) {
      import("./services/apiClient.js").then(m => m.saveDatasetVersionToBackend({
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
      })).catch((err) => notify(`保存失败：${err.message}`));
    } else {
      import("./repositories/datasetVersionRepository.js").then(m => m.saveDatasetVersionRecord(record));
      setDatasetVersions((current) => {
        const next = [record, ...current.filter((item) => item.id !== record.id)].slice(0, 20);
        return next;
      });
    }
  }

  function deleteDatasetVersion(versionId) {
    if (!requirePermission("dataset_manage", "当前账号没有删除数据集版本权限")) return;
    if (usingBackend) {
      import("./services/apiClient.js").then(m => m.deleteDatasetVersionInBackend(versionId).then(() => {
        setDatasetVersions((current) => current.filter((item) => item.id !== versionId));
        setSelectedExportDatasetVersionId((current) => (current === versionId ? "" : current));
        notify("数据集版本已删除");
      })).catch((err) => notify(`删除失败：${err.message}`));
    } else {
      setDatasetVersions((current) => current.filter((item) => item.id !== versionId));
      setSelectedExportDatasetVersionId((current) => (current === versionId ? "" : current));
      import("./repositories/datasetVersionRepository.js").then(m => m.deleteDatasetVersionRecord(versionId));
      notify("数据集版本已删除");
    }
  }

  // Handler for export task deletion
  function deleteExportTask(taskId) {
    if (!requirePermission("export_data", "当前账号没有删除导出任务权限")) return;
    if (usingBackend) {
      import("./services/apiClient.js").then(m => m.deleteExportTaskInBackend(taskId).then(() => {
        setExportTasks((current) => current.filter((task) => task.id !== taskId));
        notify("导出任务已删除");
      })).catch((err) => notify(`删除失败：${err.message}`));
    } else {
      setExportTasks((current) => current.filter((task) => task.id !== taskId));
      notify("导出任务已删除");
    }
  }

  function openAssetDetail(assetId) { setSelectedAssetId(assetId); setEditing(false); setDraft(null); setAssetDrawerOpen(true); }

  // Import form state
  const [importForm, setImportForm] = useState({ batchName: `batch_${new Date().toISOString().slice(0, 10).replaceAll("-", "")}`, uploaderOrg: "" });

  function updateImportForm(field, value) {
    if (field === "uploaderOrg" && currentUser?.role === "上传员") return;
    setImportForm((current) => ({ ...current, [field]: value }));
  }

  // Unit draft state
  const [unitDraft, setUnitDraft] = useState({ level1: "", level2: "", level3: "", level4: "", name: "", contact: "", description: "" });

  // User draft state
  const [userDraft, setUserDraft] = useState({ username: "", password: "", name: "", role: "数据管理员", unitName: "" });

  // Auth state from context
  const { authState } = useAuthContext();

  // Auto-fill exporter in exportConfig when user logs in
  useEffect(() => {
    if (currentUser) {
      setExportConfig((current) => ({ ...current, exporter: currentUser.name }));
      if (currentUser.role === "上传员") {
        setImportForm((current) => ({ ...current, uploaderOrg: currentUser.unitName || "" }));
      }
    }
  }, [currentUser]);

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
                onClick={() => changeViewHandler(item.id)}>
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
          {activeView === "overview" && <OverviewView stats={stats} batches={batches} assets={assets} datasetVersions={datasetVersions} exportTasks={exportTasks} trendData={trendData} trendByUnitData={backendTrendByUnit} envDistribution={backendEnvDistribution} classImageDistribution={backendClassImageDistribution} setActiveView={changeViewHandler} />}
          {activeView === "ingest" && (
            <>
              <IngestView importForm={importForm} updateImportField={updateImportForm} zipInputRef={zipInputRef} folderInputRef={folderInputRef} handleZipUpload={handleZipUpload} handleFolderUpload={handleFolderUpload} handleFolderPick={() => handleFolderPick(folderInputRef)} parseState={parseState} stats={stats} units={units} pendingBatchCount={pendingBatches.length} canImport={can("import_data")} currentUser={currentUser} />
              <BatchesView
                batches={batches}
                assets={assets}
                pendingBatches={pendingBatches}
                pendingAssets={pendingAssets}
                reviewRecords={[]}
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
              cancelEdit={cancelEdit}
              deleteAsset={deleteAsset}
              closeAssetDetail={closeAssetDetail}
              canEditAsset={can("asset_edit")}
              canDeleteAsset={can("asset_delete")}
              onLoadAssets={() => import("./services/apiClient.js").then(m => m.loadAssetsFromBackend)}
            />
          )}
          {activeView === "datasets" && <DatasetVersionsView stats={stats} batches={batches} assets={assets} datasetVersions={datasetVersions} onSaveVersion={saveDatasetVersion} onDeleteVersion={deleteDatasetVersion} onOpenExports={openExportForDataset} canManageDatasets={can("dataset_manage")} />}
          {activeView === "exports" && <ExportTasksView stats={stats} assets={assets} units={units} datasetVersions={datasetVersions} selectedDatasetVersionId={selectedExportDatasetVersionId} onSelectDatasetVersion={setSelectedExportDatasetVersionId} exportTasks={exportTasks} exporting={exporting} exportConfig={exportConfig} setExportConfig={setExportConfig} onExportYolo={handleExportYoloPackage} onExportManifest={handleExportManifest} onExportAttributes={handleExportAttributes} onDeleteTask={deleteExportTask} canExport={can("export_data")} />}
          {activeView === "settings" && (
            <SettingsView
              units={units}
              unitDraft={unitDraft}
              setUnitDraft={setUnitDraft}
              onAddUnit={() => {
                const normalized = normalizeUnitDraft(unitDraft);
                addUnit({ level1: normalized[0], level2: normalized[1], level3: normalized[2], level4: normalized[3], name: unitDraft.name, contact: unitDraft.contact, description: unitDraft.description });
                setUnitDraft({ level1: "", level2: "", level3: "", level4: "", name: "", contact: "", description: "" });
              }}
              onDeleteUnit={deleteUnit}
              users={authState.users}
              userDraft={userDraft}
              setUserDraft={setUserDraft}
              onAddUser={() => {
                addUserAccount(userDraft);
                setUserDraft({ username: "", password: "", name: "", role: "数据管理员", unitName: "" });
              }}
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

/* ===================== App (entry point with Provider) ===================== */
export default function App() {
  return (
    <AppProvider>
      <InnerApp />
    </AppProvider>
  );
}