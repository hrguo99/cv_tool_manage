export const DATASET_VERSION_STORAGE_KEY = "cv_dataset_version_records";
const MAX_DATASET_VERSION_RECORDS = 20;

export function loadDatasetVersionRecords() {
  if (typeof window === "undefined") return [];
  try {
    return JSON.parse(window.localStorage.getItem(DATASET_VERSION_STORAGE_KEY) || "[]");
  } catch {
    return [];
  }
}

export function saveDatasetVersionRecord(record) {
  console.log("saveDatasetVersionRecord called", record);
  if (typeof window === "undefined") return;
  const current = loadDatasetVersionRecords();
  const next = [record, ...current.filter((item) => item.id !== record.id)].slice(0, MAX_DATASET_VERSION_RECORDS);
  window.localStorage.setItem(DATASET_VERSION_STORAGE_KEY, JSON.stringify(next));
}

export function deleteDatasetVersionRecord(versionId) {
  if (typeof window === "undefined") return;
  const current = loadDatasetVersionRecords();
  window.localStorage.setItem(DATASET_VERSION_STORAGE_KEY, JSON.stringify(current.filter((item) => item.id !== versionId)));
}
