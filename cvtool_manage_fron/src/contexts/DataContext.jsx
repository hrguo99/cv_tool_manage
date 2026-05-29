import React, { createContext, useCallback, useContext, useState } from "react";

const DataContext = createContext(null);

export function DataProvider({ children }) {
  const [batches, setBatches] = useState([]);
  const [assets, setAssets] = useState([]);
  const [pendingBatches, setPendingBatches] = useState([]);
  const [pendingAssets, setPendingAssets] = useState([]);
  const [reviewRecords, setReviewRecords] = useState([]);
  const [units, setUnits] = useState([]);
  const [datasetVersions, setDatasetVersions] = useState([]);
  const [exportTasks, setExportTasks] = useState([]);

  const addBatch = useCallback((batch) => {
    setBatches((current) => [batch, ...current]);
  }, []);

  const updateBatch = useCallback((batchId, updates) => {
    setBatches((current) => current.map((b) => b.id === batchId ? { ...b, ...updates } : b));
    setPendingBatches((current) => current.map((b) => b.id === batchId ? { ...b, ...updates } : b));
  }, []);

  const deleteBatch = useCallback((batchId) => {
    setBatches((current) => current.filter((b) => b.id !== batchId));
    setPendingBatches((current) => current.filter((b) => b.id !== batchId));
    setAssets((current) => current.filter((a) => a.batchId !== batchId));
  }, []);

  const addAsset = useCallback((asset) => {
    setAssets((current) => [asset, ...current]);
  }, []);

  const updateAsset = useCallback((assetId, updates) => {
    setAssets((current) => current.map((a) => a.id === assetId ? { ...a, ...updates } : a));
  }, []);

  const deleteAsset = useCallback((assetId) => {
    setAssets((current) => current.filter((a) => a.id !== assetId));
  }, []);

  const addPendingBatch = useCallback((batch) => {
    setPendingBatches((current) => [batch, ...current]);
  }, []);

  const updatePendingBatch = useCallback((batchId, updates) => {
    setPendingBatches((current) => current.map((b) => b.id === batchId ? { ...b, ...updates } : b));
  }, []);

  const addPendingAssets = useCallback((newAssets) => {
    setPendingAssets((current) => [...newAssets, ...current]);
  }, []);

  const updatePendingAsset = useCallback((assetId, updates) => {
    setPendingAssets((current) => current.map((a) => a.id === assetId ? { ...a, ...updates } : a));
  }, []);

  const addReviewRecord = useCallback((record) => {
    setReviewRecords((current) => [record, ...current]);
  }, []);

  const addUnit = useCallback((unit) => {
    setUnits((current) => [...current, unit]);
  }, []);

  const deleteUnit = useCallback((unitId) => {
    setUnits((current) => current.filter((u) => u.id !== unitId));
  }, []);

  const addDatasetVersion = useCallback((version) => {
    setDatasetVersions((current) => {
      const next = [version, ...current.filter((item) => item.id !== version.id)].slice(0, 20);
      return next;
    });
  }, []);

  const deleteDatasetVersion = useCallback((versionId) => {
    setDatasetVersions((current) => current.filter((item) => item.id !== versionId));
  }, []);

  const addExportTask = useCallback((task) => {
    setExportTasks((current) => [task, ...current]);
  }, []);

  const deleteExportTask = useCallback((taskId) => {
    setExportTasks((current) => current.filter((t) => t.id !== taskId));
  }, []);

  const value = {
    batches,
    setBatches,
    addBatch,
    updateBatch,
    deleteBatch,
    assets,
    setAssets,
    addAsset,
    updateAsset,
    deleteAsset,
    pendingBatches,
    setPendingBatches,
    addPendingBatch,
    updatePendingBatch,
    pendingAssets,
    setPendingAssets,
    addPendingAssets,
    updatePendingAsset,
    reviewRecords,
    setReviewRecords,
    addReviewRecord,
    units,
    setUnits,
    addUnit,
    deleteUnit,
    datasetVersions,
    setDatasetVersions,
    addDatasetVersion,
    deleteDatasetVersion,
    exportTasks,
    setExportTasks,
    addExportTask,
    deleteExportTask,
  };

  return <DataContext.Provider value={value}>{children}</DataContext.Provider>;
}

export function useDataContext() {
  const context = useContext(DataContext);
  if (!context) {
    throw new Error("useDataContext must be used within a DataProvider");
  }
  return context;
}