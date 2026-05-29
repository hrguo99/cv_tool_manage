import React, { createContext, useCallback, useContext, useState } from "react";

const UIContext = createContext(null);

export function UIProvider({ children }) {
  const [activeView, setActiveView] = useState("overview");
  const [toast, setToast] = useState("");
  const [filters, setFilters] = useState({
    query: "",
    org: "全部",
    task: "全部",
    scene: "全部",
    light: "全部",
    quality: "全部",
    batch: "全部",
    class: "全部",
    classes: [],
    attrKey: "全部",
    attrKeys: [],
    attrValue: "全部",
    attrPairs: [],
  });
  const [assetPage, setAssetPage] = useState(1);
  const [exportFilters, setExportFilters] = useState({
    query: "",
    class: "全部",
    scene: "全部",
    quality: "全部",
    batch: "全部",
    uploadUnit: "全部",
  });
  const [exportConfig, setExportConfig] = useState({
    uploadUnit: "",
    exportTime: new Date().toISOString().slice(0, 16),
    exporter: "",
  });
  const [parseState, setParseState] = useState({ status: "idle", message: "等待上传真实数据", progress: 0 });
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(null);
  const [selectedAssetId, setSelectedAssetId] = useState("");
  const [assetDrawerOpen, setAssetDrawerOpen] = useState(false);
  const [selectedExportDatasetVersionId, setSelectedExportDatasetVersionId] = useState("");
  const [exporting, setExporting] = useState("");

  const notify = useCallback((message) => {
    setToast(message);
    window.setTimeout(() => setToast(""), 3000);
  }, []);

  const changeView = useCallback((viewId) => {
    setActiveView(viewId);
  }, []);

  const startEdit = useCallback((asset) => {
    setEditing(true);
    setDraft(asset);
  }, []);

  const saveEdit = useCallback(() => {
    setEditing(false);
    setDraft(null);
  }, []);

  const cancelEdit = useCallback(() => {
    setEditing(false);
    setDraft(null);
  }, []);

  const openAssetDetail = useCallback((assetId) => {
    setSelectedAssetId(assetId);
    setEditing(false);
    setDraft(null);
    setAssetDrawerOpen(true);
  }, []);

  const closeAssetDetail = useCallback(() => {
    setAssetDrawerOpen(false);
    setEditing(false);
    setDraft(null);
  }, []);

  const value = {
    activeView,
    setActiveView,
    changeView,
    toast,
    notify,
    filters,
    setFilters,
    assetPage,
    setAssetPage,
    exportFilters,
    setExportFilters,
    exportConfig,
    setExportConfig,
    parseState,
    setParseState,
    editing,
    setEditing,
    draft,
    setDraft,
    selectedAssetId,
    setSelectedAssetId,
    assetDrawerOpen,
    setAssetDrawerOpen,
    selectedExportDatasetVersionId,
    setSelectedExportDatasetVersionId,
    exporting,
    setExporting,
    startEdit,
    saveEdit,
    cancelEdit,
    openAssetDetail,
    closeAssetDetail,
  };

  return <UIContext.Provider value={value}>{children}</UIContext.Provider>;
}

export function useUIContext() {
  const context = useContext(UIContext);
  if (!context) {
    throw new Error("useUIContext must be used within a UIProvider");
  }
  return context;
}