import { isBackendEnabled } from "../services/apiClient.js";
import {
  assetApi,
  dashboardApi,
  datasetVersionApi,
  exportTaskApi,
  importBatchApi,
  reviewApi,
  unitApi,
  userApi,
} from "../services/backendApi.js";

export const DEFAULT_PAGE_SIZE = 50;
export const MAX_PAGE_SIZE = 500;

export function normalizePageQuery(query = {}) {
  const page = Math.max(1, Number(query.page) || 1);
  const pageSize = Math.min(MAX_PAGE_SIZE, Math.max(1, Number(query.pageSize) || DEFAULT_PAGE_SIZE));
  // Don't pass filters object to backend - backend uses individual filter params
  const { filters, ...rest } = query;
  return {
    ...rest,
    page,
    pageSize,
  };
}

export function normalizeListResult(result, query = {}) {
  const pageQuery = normalizePageQuery(query);
  if (Array.isArray(result)) {
    return {
      items: result,
      total: result.length,
      page: pageQuery.page,
      pageSize: pageQuery.pageSize,
      hasMore: result.length >= pageQuery.pageSize,
    };
  }

  return {
    items: result?.items || result?.records || result?.rows || [],
    total: Number(result?.total ?? result?.count ?? 0),
    page: Number(result?.page ?? pageQuery.page),
    pageSize: Number(result?.pageSize ?? result?.limit ?? pageQuery.pageSize),
    hasMore: Boolean(result?.hasMore),
  };
}

function localPage(items = [], query = {}) {
  const pageQuery = normalizePageQuery(query);
  const start = pageQuery.offset;
  const end = start + pageQuery.pageSize;
  return {
    items: items.slice(start, end),
    total: items.length,
    page: pageQuery.page,
    pageSize: pageQuery.pageSize,
    hasMore: end < items.length,
  };
}

function createBackendGateway() {
  return {
    mode: "backend",
    dashboard: {
      overview: (query) => dashboardApi.overview(query),
    },
    assets: {
      list: async (query) => normalizeListResult(await assetApi.list(normalizePageQuery(query)), query),
      detail: (assetId) => assetApi.detail(assetId),
      update: (assetId, payload) => assetApi.update(assetId, payload),
      remove: (assetId) => assetApi.remove(assetId),
      imageUrl: (assetId) => assetApi.imageUrl(assetId),
    },
    batches: {
      list: async (query) => normalizeListResult(await importBatchApi.list(normalizePageQuery(query)), query),
      detail: (batchId) => importBatchApi.detail(batchId),
      create: (payload) => importBatchApi.create(payload),
      remove: (batchId) => importBatchApi.remove(batchId),
      uploadFiles: (batchId, files) => importBatchApi.uploadFiles(batchId, files),
      parse: (batchId) => importBatchApi.parse(batchId),
      updateReviewConfig: (batchId, payload) => importBatchApi.updateReviewConfig(batchId, payload),
      stockIn: (batchId) => reviewApi.stockIn(batchId),
      rejectDelete: (batchId) => reviewApi.rejectDelete(batchId, {}),
    },
    review: {
      records: async (query) => normalizeListResult(await reviewApi.records(normalizePageQuery(query)), query),
      samples: (batchId) => reviewApi.samples(batchId),
      submitDecision: (assetId, payload) => reviewApi.submitDecision(assetId, payload),
    },
    datasetVersions: {
      list: async (query) => normalizeListResult(await datasetVersionApi.list(normalizePageQuery(query)), query),
      detail: (versionId) => datasetVersionApi.detail(versionId),
      create: (payload) => datasetVersionApi.create(payload),
      update: (versionId, payload) => datasetVersionApi.update(versionId, payload),
      remove: (versionId) => datasetVersionApi.remove(versionId),
      assets: async (versionId, query) => normalizeListResult(await datasetVersionApi.assets(versionId, normalizePageQuery(query)), query),
    },
    exportTasks: {
      list: async (query) => normalizeListResult(await exportTaskApi.list(normalizePageQuery(query)), query),
      detail: (taskId) => exportTaskApi.detail(taskId),
      create: (payload) => exportTaskApi.create(payload),
      remove: (taskId) => exportTaskApi.remove(taskId),
      assets: async (taskId, query) => normalizeListResult(await exportTaskApi.assets(taskId, normalizePageQuery(query)), query),
      downloadUrl: (taskId) => exportTaskApi.downloadUrl(taskId),
    },
    units: {
      list: async (query) => normalizeListResult(await unitApi.list(normalizePageQuery(query)), query),
      create: (payload) => unitApi.create(payload),
      remove: (unitId) => unitApi.remove(unitId),
    },
    users: {
      list: async (query) => normalizeListResult(await userApi.list(normalizePageQuery(query)), query),
      create: (payload) => userApi.create(payload),
      update: (userId, payload) => userApi.update(userId, payload),
      remove: (userId) => userApi.remove(userId),
    },
  };
}

function createLocalGateway(stateProvider) {
  const state = () => stateProvider?.() || {};
  return {
    mode: "local",
    dashboard: {
      overview: () => Promise.resolve(state().stats || null),
    },
    assets: {
      list: (query) => Promise.resolve(localPage(state().assets || [], query)),
      detail: (assetId) => Promise.resolve((state().assets || []).find((asset) => asset.id === assetId) || null),
      imageUrl: (assetId) => (state().assets || []).find((asset) => asset.id === assetId)?.imageUrl || "",
    },
    batches: {
      list: (query) => Promise.resolve(localPage(state().batches || [], query)),
      detail: (batchId) => Promise.resolve((state().batches || []).find((batch) => batch.id === batchId) || null),
    },
    review: {
      records: (query) => Promise.resolve(localPage(state().reviewRecords || [], query)),
      samples: (batchId) => Promise.resolve((state().pendingAssets || []).filter((asset) => asset.batchId === batchId)),
    },
    datasetVersions: {
      list: (query) => Promise.resolve(localPage(state().datasetVersions || [], query)),
      detail: (versionId) => Promise.resolve((state().datasetVersions || []).find((version) => version.id === versionId) || null),
      assets: (versionId, query) => {
        const version = (state().datasetVersions || []).find((item) => item.id === versionId);
        const ids = new Set(version?.manifest?.asset_ids || version?.selectedAssetIds || []);
        const rows = (state().assets || []).filter((asset) => ids.has(asset.id));
        return Promise.resolve(localPage(rows, query));
      },
    },
    exportTasks: {
      list: (query) => Promise.resolve(localPage(state().exportTasks || [], query)),
      detail: (taskId) => Promise.resolve((state().exportTasks || []).find((task) => task.id === taskId) || null),
      assets: (taskId, query) => {
        const task = (state().exportTasks || []).find((item) => item.id === taskId);
        const ids = new Set(task?.selectedAssetIds || []);
        const rows = (state().assets || []).filter((asset) => ids.has(asset.id));
        return Promise.resolve(localPage(rows, query));
      },
    },
    units: {
      list: (query) => Promise.resolve(localPage(state().units || [], query)),
      create: (payload) => Promise.resolve({ id: crypto.randomUUID(), ...payload, status: "active", createdAt: new Date().toISOString() }),
      remove: (unitId) => Promise.resolve({ code: 0, message: "ok" }),
    },
    users: {
      list: (query) => Promise.resolve(localPage(state().users || [], query)),
      create: (payload) => Promise.resolve({ id: crypto.randomUUID(), ...payload, status: "active", createdAt: new Date().toISOString() }),
      update: (userId, payload) => Promise.resolve({ id: userId, ...payload }),
      remove: (userId) => Promise.resolve({ code: 0, message: "ok" }),
    },
  };
}

export function createPlatformDataGateway({ stateProvider } = {}) {
  return isBackendEnabled() ? createBackendGateway() : createLocalGateway(stateProvider);
}

export function getRuntimeDataMode() {
  return isBackendEnabled() ? "backend" : "local";
}
