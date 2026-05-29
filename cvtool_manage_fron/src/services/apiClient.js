const DEFAULT_API_BASE_URL = "/api/v1";
const TOKEN_STORAGE_KEY = "cv_api_token";

export class ApiError extends Error {
  constructor(message, { code = 500, status = 500, requestId = "", data = null } = {}) {
    super(message);
    this.name = "ApiError";
    this.code = code;
    this.status = status;
    this.requestId = requestId;
    this.data = data;
  }
}

export function getApiBaseUrl() {
  return (import.meta.env.VITE_API_BASE_URL || DEFAULT_API_BASE_URL).replace(/\/+$/, "");
}

export function isBackendEnabled() {
  // 强制要求后端连接：必须有明确的 API_BASE_URL 配置
  // 禁用纯前端/离线模式
  const hasBackendUrl = Boolean(import.meta.env.VITE_API_BASE_URL);
  if (!hasBackendUrl) {
    console.error("错误: 未配置后端 API 地址 (VITE_API_BASE_URL)。系统要求必须连接到后端服务器。");
    return false;
  }
  return true;
}

export function getApiToken() {
  if (typeof window === "undefined") return "";
  return window.localStorage.getItem(TOKEN_STORAGE_KEY) || "";
}

export function setApiToken(token) {
  if (typeof window === "undefined") return;
  if (token) window.localStorage.setItem(TOKEN_STORAGE_KEY, token);
  else window.localStorage.removeItem(TOKEN_STORAGE_KEY);
}

function buildUrl(path, query) {
  const cleanPath = path.startsWith("/") ? path : `/${path}`;
  const url = new URL(`${getApiBaseUrl()}${cleanPath}`, window.location.origin);
  Object.entries(query || {}).forEach(([key, value]) => {
    if (value === undefined || value === null || value === "") return;
    if (Array.isArray(value)) {
      value.forEach((item) => url.searchParams.append(key, item));
      return;
    }
    url.searchParams.set(key, value);
  });
  return url.toString();
}

async function parseResponse(response) {
  const contentType = response.headers.get("content-type") || "";
  if (!contentType.includes("application/json")) {
    if (!response.ok) throw new ApiError(response.statusText || "请求失败", { status: response.status });
    return response.blob();
  }

  const payload = await response.json();
  const ok = response.ok && (payload.code === undefined || payload.code === 0);
  if (!ok) {
    throw new ApiError(payload.message || response.statusText || "请求失败", {
      code: payload.code ?? response.status,
      status: response.status,
      requestId: payload.requestId || "",
      data: payload.data || null,
    });
  }
  return Object.prototype.hasOwnProperty.call(payload, "data") ? payload.data : payload;
}

export async function apiRequest(path, options = {}) {
  const {
    method = "GET",
    query,
    body,
    headers = {},
    signal,
  } = options;
  const token = getApiToken();
  const isFormData = typeof FormData !== "undefined" && body instanceof FormData;
  const requestHeaders = {
    ...(isFormData ? {} : { "Content-Type": "application/json" }),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...headers,
  };

  const response = await fetch(buildUrl(path, query), {
    method,
    headers: requestHeaders,
    body: body === undefined || body === null ? undefined : isFormData ? body : JSON.stringify(body),
    signal,
  });

  return parseResponse(response);
}

export function downloadFromUrl(url, fileName) {
  const link = document.createElement("a");
  link.href = url;
  if (fileName) link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
}

export async function createYoloExportTask(payload) {
  const token = getApiToken();
  const response = await fetch(buildUrl("/export-tasks/yolo"), {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    const err = await response.json().catch(() => ({ message: response.statusText }));
    throw new ApiError(err.message || "请求失败", { status: response.status });
  }
  const data = await response.json();
  return {
    id: data.id,
    taskNo: data.task_no,
    fileName: data.file_name,
    status: data.status,
    assetCount: data.asset_count,
  };
}

export async function downloadYoloExportDirect(payload, fileName = "cv_yolo_export.zip") {
  const token = getApiToken();
  const response = await fetch(buildUrl("/export-tasks/yolo/stream"), {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    const err = await response.json().catch(() => ({ message: response.statusText }));
    throw new ApiError(err.message || "请求失败", { status: response.status });
  }
  const blob = await response.blob();
  downloadFromUrl(URL.createObjectURL(blob), fileName);
  return {
    fileName,
    assetCount: parseInt(response.headers.get("X-Asset-Count") || "0"),
    taskId: response.headers.get("X-Task-Id") || ""
  };
}

export async function downloadManifestExportDirect(payload, fileName = "cv_manifest.json") {
  const token = getApiToken();
  const response = await fetch(buildUrl("/export-tasks/manifest/stream"), {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    const err = await response.json().catch(() => ({ message: response.statusText }));
    throw new ApiError(err.message || "请求失败", { status: response.status });
  }
  const blob = await response.blob();
  downloadFromUrl(URL.createObjectURL(blob), fileName);
  return {
    fileName,
    assetCount: parseInt(response.headers.get("X-Asset-Count") || "0"),
    taskId: response.headers.get("X-Task-Id") || ""
  };
}

export async function downloadAttributesExportDirect(payload, fileName = "cv_attributes.json") {
  const token = getApiToken();
  const response = await fetch(buildUrl("/export-tasks/attributes/stream"), {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    const err = await response.json().catch(() => ({ message: response.statusText }));
    throw new ApiError(err.message || "请求失败", { status: response.status });
  }
  const blob = await response.blob();
  downloadFromUrl(URL.createObjectURL(blob), fileName);
  return {
    fileName,
    assetCount: parseInt(response.headers.get("X-Asset-Count") || "0"),
    taskId: response.headers.get("X-Task-Id") || ""
  };
}

export async function getExportTaskDownloadUrl(taskId) {
  const baseUrl = getApiBaseUrl();
  return `${baseUrl}/export-tasks/${taskId}/download`;
}

export async function downloadExportFile(taskId, fileName) {
  const url = await getExportTaskDownloadUrl(taskId);
  const token = getApiToken();
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) throw new Error("下载失败");
  const blob = await response.blob();
  downloadFromUrl(URL.createObjectURL(blob), fileName);
}

async function createExportTask(endpoint, payload) {
  const token = getApiToken();
  const response = await fetch(buildUrl(endpoint), {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    const err = await response.json().catch(() => ({ message: response.statusText }));
    throw new ApiError(err.message || "请求失败", { status: response.status });
  }
  const data = await response.json();
  return {
    id: data.id,
    taskNo: data.task_no,
    fileName: data.file_name,
    status: data.status,
    assetCount: data.asset_count,
  };
}

export async function createManifestExportTask(payload) {
  return createExportTask("/export-tasks/manifest", payload);
}

export async function createAttributesExportTask(payload) {
  return createExportTask("/export-tasks/attributes", payload);
}

export async function loadDatasetVersionsFromBackend() {
  const token = getApiToken();
  const response = await fetch(buildUrl("/dataset-versions/all"), {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) throw new Error("加载数据集版本失败");
  const data = await response.json();
  return data.items.map((v) => ({
    id: v.id,
    name: v.name,
    version: v.version,
    status: v.status,
    imageCount: v.imageCount,
    objectCount: v.objectCount,
    batchCount: v.batchCount,
    splitEnabled: v.splitEnabled,
    splitCounts: v.splitCounts,
    manifest: v.manifest,
    createdAt: v.createdAt,
  }));
}

export async function saveDatasetVersionToBackend(payload) {
  const token = getApiToken();
  const response = await fetch(buildUrl("/dataset-versions"), {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    const err = await response.json().catch(() => ({ message: response.statusText }));
    throw new ApiError(err.message || "保存失败", { status: response.status });
  }
  const data = await response.json();
  return {
    id: data.id,
    name: data.name,
    version: data.version,
    status: data.status,
    imageCount: data.imageCount,
    objectCount: data.objectCount,
    batchCount: data.batchCount,
    splitEnabled: data.splitEnabled,
    splitCounts: data.splitCounts,
    manifest: {
      split_enabled: data.splitEnabled,
      train_count: data.splitCounts?.train?.count ?? 0,
      val_count: data.splitCounts?.val?.count ?? 0,
      test_count: data.splitCounts?.test?.count ?? 0,
      train_objects: data.splitCounts?.train?.objects ?? 0,
      val_objects: data.splitCounts?.val?.objects ?? 0,
      test_objects: data.splitCounts?.test?.objects ?? 0,
    },
    createdAt: data.createdAt,
  };
}

export async function updateDatasetVersionInBackend(versionId, payload) {
  const token = getApiToken();
  const response = await fetch(buildUrl(`/dataset-versions/${versionId}`), {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(payload),
  });
  if (!response.ok) throw new Error("更新失败");
  return response.json();
}

export async function deleteDatasetVersionInBackend(versionId) {
  const token = getApiToken();
  const response = await fetch(buildUrl(`/dataset-versions/${versionId}`), {
    method: "DELETE",
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) throw new Error("删除失败");
  return response.json();
}

export async function loginBackend(username, password) {
  const response = await fetch(buildUrl("/auth/login"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, password }),
  });
  if (!response.ok) {
    const err = await response.json().catch(() => ({ detail: response.statusText }));
    throw new ApiError(err.detail || "登录失败", { status: response.status });
  }
  const data = await response.json();
  return {
    token: data.token,
    expiresIn: data.expiresIn,
    user: data.user,
  };
}

export async function fetchMeBackend() {
  const token = getApiToken();
  const response = await fetch(buildUrl("/auth/me"), {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) return null;
  return response.json();
}

export async function loadUsersFromBackend() {
  const token = getApiToken();
  const response = await fetch(buildUrl("/users", { pageSize: 100 }), {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) throw new Error("加载用户失败");
  const data = await response.json();
  return data.items.map((u) => ({
    id: u.id,
    username: u.username,
    name: u.name,
    role: u.role,
    unitName: u.unitName,
    status: u.status,
  }));
}

export async function createUserInBackend(payload) {
  const token = getApiToken();
  const response = await fetch(buildUrl("/users"), {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    const err = await response.json().catch(() => ({ detail: response.statusText }));
    throw new ApiError(err.detail || "创建失败", { status: response.status });
  }
  return response.json();
}

export async function updateUserInBackend(userId, payload) {
  const token = getApiToken();
  console.log("updateUserInBackend CALLED:", userId, payload);
  const response = await fetch(buildUrl(`/users/${userId}`), {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    const err = await response.json().catch(() => ({ detail: response.statusText }));
    throw new ApiError(err.detail || "更新失败", { status: response.status });
  }
  return response.json();
}

export async function deleteUserInBackend(userId) {
  const token = getApiToken();
  const response = await fetch(buildUrl(`/users/${userId}`), {
    method: "DELETE",
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) throw new Error("删除失败");
  return response.json();
}

export async function loadExportTasksFromBackend(query = {}) {
  const token = getApiToken();
  const params = { page: query.page || 1, pageSize: query.pageSize || 20 };
  if (query.datasetVersionId) params.datasetVersionId = query.datasetVersionId;
  if (query.type) params.type = query.type;
  if (query.status) params.status = query.status;
  const response = await fetch(buildUrl("/export-tasks", params), {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) throw new Error("加载导出任务失败");
  return response.json();
}

export async function deleteExportTaskInBackend(taskId) {
  const token = getApiToken();
  const response = await fetch(buildUrl(`/export-tasks/${taskId}`), {
    method: "DELETE",
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) throw new Error("删除失败");
  return response.json();
}

export async function loadUnitsFromBackend(query = {}) {
  const token = getApiToken();
  const response = await fetch(buildUrl("/units", { pageSize: 100, ...query }), {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) throw new Error("加载单位失败");
  return response.json();
}

export async function createUnitInBackend(payload) {
  const token = getApiToken();
  const response = await fetch(buildUrl("/units"), {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    const err = await response.json().catch(() => ({ detail: response.statusText }));
    throw new ApiError(err.detail || "创建单位失败", { status: response.status });
  }
  return response.json();
}

export async function deleteUnitInBackend(unitId) {
  const token = getApiToken();
  const response = await fetch(buildUrl(`/units/${unitId}`), {
    method: "DELETE",
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) throw new Error("删除单位失败");
  return response.json();
}

export async function loadBatchesFromBackend(query = {}) {
  const token = getApiToken();
  const params = { page: query.page || 1, pageSize: query.pageSize || 100 };
  if (query.stockStatus) params.stockStatus = query.stockStatus;
  if (query.reviewStatus) params.reviewStatus = query.reviewStatus;
  if (query.uploaderOrg) params.uploaderOrg = query.uploaderOrg;
  if (query.keyword) params.keyword = query.keyword;
  const response = await fetch(buildUrl("/import-batches", params), {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) throw new Error("加载批次失败");
  return response.json();
}

export async function createBatchInBackend(payload) {
  const token = getApiToken();
  const response = await fetch(buildUrl("/import-batches"), {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  });
  if (!response.ok) throw new Error("创建批次失败");
  return response.json();
}

export async function uploadBatchFiles(batchId, files) {
  const token = getApiToken();
  const formData = new FormData();
  files.forEach((file) => formData.append("files", file));
  const response = await fetch(buildUrl(`/import-batches/${batchId}/files`), {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    body: formData,
  });
  if (!response.ok) throw new Error("上传文件失败");
  return response.json();
}

export async function parseBatchFiles(batchId) {
  const token = getApiToken();
  const response = await fetch(buildUrl(`/import-batches/${batchId}/parse`), {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) throw new Error("解析文件失败");
  return response.json();
}

export async function deleteBatchInBackend(batchId) {
  const token = getApiToken();
  const response = await fetch(buildUrl(`/import-batches/${batchId}`), {
    method: "DELETE",
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) throw new Error("删除批次失败");
  return response.json();
}

export async function updateBatchReviewConfig(batchId, payload) {
  const token = getApiToken();
  const response = await fetch(buildUrl(`/import-batches/${batchId}/review-config`), {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  });
  if (!response.ok) throw new Error("更新审核配置失败");
  return response.json();
}

export async function loadAssetsFromBackend(query = {}) {
  const token = getApiToken();
  const params = { page: query.page || 1, pageSize: 20 };
  if (query.keyword) params.keyword = query.keyword;
  if (query.unitName) params.unitName = query.unitName;
  if (query.batchName) params.batchName = query.batchName;
  if (query.className) params.className = query.className;
  if (query.scene) params.scene = query.scene;
  if (query.light) params.light = query.light;
  if (query.weather) params.weather = query.weather;
  if (query.quality) params.quality = query.quality;
  if (query.attrKey) params.attrKey = query.attrKey;
  if (query.attrValue) params.attrValue = query.attrValue;
  const response = await fetch(buildUrl("/assets", params), {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) throw new Error("加载资产失败");
  return response.json();
}

export async function loadAllAssetsForBatch(batchIds = []) {
  const token = getApiToken();
  if (!batchIds.length) return [];
  const allAssets = [];
  let page = 1;
  const pageSize = 100;
  while (true) {
    const params = { page, pageSize };
    // Fetch assets for all batches by pagination (no batch filter, will get all)
    const response = await fetch(buildUrl("/assets", params), {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!response.ok) throw new Error("加载资产失败");
    const data = await response.json();
    const items = data.items || data;
    // Filter items that belong to our batch IDs
    const filtered = items.filter((asset) => batchIds.includes(asset.batchId));
    allAssets.push(...filtered);
    if (items.length < pageSize || !data.hasMore) break;
    page++;
  }
  return allAssets;
}

export async function loadAssetsCountFromBackend(query = {}) {
  const token = getApiToken();
  const params = {};
  if (query.keyword) params.keyword = query.keyword;
  if (query.unitName) params.unitName = query.unitName;
  if (query.batchName) params.batchName = query.batchName;
  if (query.batchId) params.batchId = query.batchId;
  if (query.quality) params.quality = query.quality;
  const response = await fetch(buildUrl("/assets/count", params), {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) throw new Error("获取资产数量失败");
  const data = await response.json();
  return data.total;
}

export async function loadStatsFromBackend() {
  const token = getApiToken();
  const response = await fetch(buildUrl("/stats/overview"), {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) throw new Error("加载统计信息失败");
  return response.json();
}

export async function loadTrendFromBackend(days = 30) {
  const token = getApiToken();
  const response = await fetch(buildUrl("/stats/trend", { days }), {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) throw new Error("加载趋势数据失败");
  return response.json();
}

export async function loadTrendByUnitFromBackend(days = 30) {
  const token = getApiToken();
  const response = await fetch(buildUrl("/stats/trend-by-unit", { days }), {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) throw new Error("加载按单位趋势数据失败");
  return response.json();
}

export async function loadDistributionFromBackend(metric = "environment") {
  const token = getApiToken();
  const response = await fetch(buildUrl("/stats/distribution", { metric }), {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) throw new Error("加载分布数据失败");
  return response.json();
}

export async function loadClassImageDistributionFromBackend() {
  const token = getApiToken();
  const response = await fetch(buildUrl("/stats/class-image-distribution"), {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) throw new Error("加载类别图片分布失败");
  return response.json();
}

export async function loadFilterOptionsFromBackend(batchIds = []) {
  const token = getApiToken();
  const params = {};
  if (batchIds.length) params.batchIds = batchIds.join(",");
  const response = await fetch(buildUrl("/stats/filter-options", params), {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) throw new Error("加载筛选选项失败");
  return response.json();
}

export async function updateAssetInBackend(assetId, payload) {
  const token = getApiToken();
  const response = await fetch(buildUrl(`/assets/${assetId}`), {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  });
  if (!response.ok) throw new Error("更新资产失败");
  return response.json();
}

export async function deleteAssetInBackend(assetId) {
  const token = getApiToken();
  const response = await fetch(buildUrl(`/assets/${assetId}`), {
    method: "DELETE",
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) throw new Error("删除资产失败");
  return response.json();
}

export async function previewDatasetFromBackend(payload) {
  const token = getApiToken();
  const response = await fetch(buildUrl("/dataset-versions/preview"), {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(payload),
  });
  if (!response.ok) throw new Error("预览数据集失败");
  return response.json();
}

export async function loadReviewSamples(batchId) {
  const token = getApiToken();
  const response = await fetch(buildUrl(`/review-samples/batch/${batchId}/samples`), {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) throw new Error("加载审核样本失败");
  return response.json();
}

export async function loadPendingAssetsForBatch(batchId) {
  const token = getApiToken();
  const response = await fetch(buildUrl(`/pending-assets/batch/${batchId}`), {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) throw new Error("加载待质检资产失败");
  return response.json();
}

export async function submitReviewDecision(assetId, payload) {
  const token = getApiToken();
  const response = await fetch(buildUrl(`/review-samples/samples/${assetId}/decision`), {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  });
  if (!response.ok) throw new Error("提交审核决定失败");
  return response.json();
}

export async function stockInBatch(batchId) {
  const token = getApiToken();
  const response = await fetch(buildUrl(`/review-samples/batch/${batchId}/stock-in`), {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({}),
  });
  if (!response.ok) throw new Error("入库失败");
  return response.json();
}

export async function rejectDeleteBatch(batchId, payload) {
  const token = getApiToken();
  const response = await fetch(buildUrl(`/review-samples/batch/${batchId}/reject-delete`), {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  });
  if (!response.ok) throw new Error("驳取删除失败");
  return response.json();
}
