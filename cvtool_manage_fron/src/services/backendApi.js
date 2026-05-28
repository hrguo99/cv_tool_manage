import { apiRequest, setApiToken } from "./apiClient.js";

export const authApi = {
  async login(payload) {
    const data = await apiRequest("/auth/login", { method: "POST", body: payload });
    setApiToken(data.token);
    return data;
  },
  me: () => apiRequest("/auth/me"),
  async logout() {
    try {
      await apiRequest("/auth/logout", { method: "POST" });
    } finally {
      setApiToken("");
    }
  },
};

export const unitApi = {
  list: (query) => apiRequest("/units", { query }),
  create: (payload) => apiRequest("/units", { method: "POST", body: payload }),
  remove: (unitId) => apiRequest(`/units/${unitId}`, { method: "DELETE" }),
};

export const userApi = {
  list: (query) => apiRequest("/users", { query }),
  create: (payload) => apiRequest("/users", { method: "POST", body: payload }),
  update: (userId, payload) => apiRequest(`/users/${userId}`, { method: "PATCH", body: payload }),
  remove: (userId) => apiRequest(`/users/${userId}`, { method: "DELETE" }),
};

export const dashboardApi = {
  overview: (query) => apiRequest("/dashboard/overview", { query }),
};

export const importBatchApi = {
  list: (query) => apiRequest("/import-batches", { query }),
  detail: (batchId) => apiRequest(`/import-batches/${batchId}`),
  create: (payload) => apiRequest("/import-batches", { method: "POST", body: payload }),
  uploadFiles(batchId, files) {
    const formData = new FormData();
    [...files].forEach((file) => formData.append("files", file));
    return apiRequest(`/import-batches/${batchId}/files`, { method: "POST", body: formData });
  },
  parse: (batchId) => apiRequest(`/import-batches/${batchId}/parse`, { method: "POST" }),
  remove: (batchId) => apiRequest(`/import-batches/${batchId}`, { method: "DELETE" }),
  updateReviewConfig: (batchId, payload) => apiRequest(`/import-batches/${batchId}/review-config`, { method: "PATCH", body: payload }),
  createReviewSamples: (batchId, payload) => apiRequest(`/import-batches/${batchId}/review-samples`, { method: "POST", body: payload }),
  reviewSamples: (batchId) => apiRequest(`/import-batches/${batchId}/review-samples`),
};

export const reviewApi = {
  sampleDetail: (assetId) => apiRequest(`/review-samples/samples/${assetId}`),
  submitDecision: (assetId, payload) => apiRequest(`/review-samples/samples/${assetId}/decision`, { method: "POST", body: payload }),
  records: (query) => apiRequest("/review-samples/records", { query }),
  samples: (batchId) => apiRequest(`/review-samples/batch/${batchId}/samples`),
  stockIn: (batchId) => apiRequest(`/review-samples/batch/${batchId}/stock-in`, { method: "POST", body: {} }),
  rejectDelete: (batchId, payload) => apiRequest(`/review-samples/batch/${batchId}/reject-delete`, { method: "POST", body: payload }),
};

export const assetApi = {
  list: (query) => apiRequest("/assets", { query }),
  detail: (assetId) => apiRequest(`/assets/${assetId}`),
  update: (assetId, payload) => apiRequest(`/assets/${assetId}`, { method: "PATCH", body: payload }),
  remove: (assetId) => apiRequest(`/assets/${assetId}`, { method: "DELETE" }),
  imageUrl: (assetId) => `/api/v1/assets/${assetId}/image`,
};

export const datasetVersionApi = {
  list: (query) => apiRequest("/dataset-versions", { query }),
  detail: (versionId) => apiRequest(`/dataset-versions/${versionId}`),
  create: (payload) => apiRequest("/dataset-versions", { method: "POST", body: payload }),
  assets: (versionId, query) => apiRequest(`/dataset-versions/${versionId}/assets`, { query }),
  update: (versionId, payload) => apiRequest(`/dataset-versions/${versionId}`, { method: "PATCH", body: payload }),
  remove: (versionId) => apiRequest(`/dataset-versions/${versionId}`, { method: "DELETE" }),
};

export const exportTaskApi = {
  list: (query) => apiRequest("/export-tasks", { query }),
  detail: (taskId) => apiRequest(`/export-tasks/${taskId}`),
  create: (payload) => apiRequest("/export-tasks", { method: "POST", body: payload }),
  assets: (taskId, query) => apiRequest(`/export-tasks/${taskId}/assets`, { query }),
  remove: (taskId) => apiRequest(`/export-tasks/${taskId}`, { method: "DELETE" }),
  downloadUrl: (taskId) => `/api/v1/export-tasks/${taskId}/download`,
};

export const dictionaryApi = {
  classes: () => apiRequest("/dictionaries/classes"),
  attributeSchema: () => apiRequest("/dictionaries/attribute-schema"),
};
