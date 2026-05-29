const STORAGE_KEY = "cv-dataops-demo-state-v2";
const DB_NAME = "cv-dataops-demo";
const STORE_NAME = "asset-blobs";

function canUseBrowserStorage() {
  return typeof window !== "undefined" && typeof window.localStorage !== "undefined";
}

function sanitizeAssetForStorage(asset) {
  const next = { ...asset };
  if (next.imageUrl?.startsWith("blob:")) {
    next.imageUrl = "";
  }
  return next;
}

function openDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB unavailable"));
      return;
    }
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(STORE_NAME);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function transact(mode, callback) {
  return openDb().then(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, mode);
        const store = tx.objectStore(STORE_NAME);
        callback(store);
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onerror = () => {
          db.close();
          reject(tx.error);
        };
      }),
  );
}

function getBlob(blobKey) {
  return openDb().then(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, "readonly");
        const request = tx.objectStore(STORE_NAME).get(blobKey);
        request.onsuccess = () => resolve(request.result || null);
        request.onerror = () => reject(request.error);
        tx.oncomplete = () => db.close();
      }),
  );
}

function deleteBlob(blobKey) {
  return transact("readwrite", (store) => store.delete(blobKey));
}

export function loadPersistedState() {
  if (!canUseBrowserStorage()) return null;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function savePersistedState(state) {
  if (!canUseBrowserStorage()) return;
  try {
    const payload = {
      ...state,
      assets: (state.assets || []).map(sanitizeAssetForStorage),
      pendingAssets: (state.pendingAssets || []).map(sanitizeAssetForStorage),
      savedAt: new Date().toISOString(),
    };
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // localStorage quota is best-effort; failed saves should not break the UI.
  }
}

export async function deleteAssetBlob(blobKey) {
  if (!blobKey) return;
  try {
    await deleteBlob(blobKey);
  } catch {
    // Failed blob cleanup should not block review rejection or UI state updates.
  }
}

export async function saveAssetBlob(blobKey, blob) {
  try {
    await transact("readwrite", (store) => store.put(blob, blobKey));
  } catch {
    // The UI can still preview the current blob URL in this session.
  }
}

export async function restoreAssetBlobUrls(assets) {
  if (!assets?.length) return assets;
  const restored = [];
  try {
    const db = await openDb();
    const tx = db.transaction(STORE_NAME, "readonly");
    const store = tx.objectStore(STORE_NAME);
    const results = await new Promise((resolve, reject) => {
      const assetResults = [];
      let completed = 0;
      for (const asset of assets) {
        if (!asset.blobKey || asset.imageUrl) {
          assetResults.push(asset);
          completed++;
          if (completed === assets.length) resolve(assetResults);
          continue;
        }
        const request = store.get(asset.blobKey);
        request.onsuccess = () => {
          const blob = request.result;
          assetResults.push(blob ? { ...asset, imageUrl: URL.createObjectURL(blob) } : asset);
          completed++;
          if (completed === assets.length) resolve(assetResults);
        };
        request.onerror = () => {
          assetResults.push(asset);
          completed++;
          if (completed === assets.length) resolve(assetResults);
        };
      }
      tx.oncomplete = () => db.close();
      tx.onerror = () => { db.close(); reject(tx.error); };
    });
    return results;
  } catch {
    return assets;
  }
}
