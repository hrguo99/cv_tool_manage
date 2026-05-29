import { useCallback } from "react";
import JSZip from "jszip";
import { useAuthContext } from "../contexts/AuthContext.jsx";
import { useDataContext } from "../contexts/DataContext.jsx";
import { useUIContext } from "../contexts/UIContext.jsx";
import {
  isBackendEnabled,
  createBatchInBackend,
  getApiToken,
  getApiBaseUrl,
  parseBatchFiles,
  loadBatchesFromBackend,
  loadStatsFromBackend,
} from "../services/apiClient.js";
import {
  dataStemFromPath,
  fileNameFromPath,
  getQuality,
  hasImageExtension,
  isDescriptionJsonPath,
  normalizeImageAttributes,
  normalizeDescriptionAnnotations,
  parseClasses,
  parseYolo,
  publicAssetAttrs,
  readImageSize,
  stripHiddenSourceFields,
} from "../utils/parser.js";
import { saveAssetBlob } from "../utils/persistence.js";
import { uniqueBatchName } from "../utils/batchUtils.js";
import { nowText } from "../utils/parser.js";

const DEFAULT_REVIEW_SAMPLE_PERCENT = 10;

export function useImportWorkflow() {
  const { currentUser } = useAuthContext();
  const { batches, pendingBatches, units, addBatch, addPendingBatch, addPendingAssets, setBatches, setPendingBatches, setAssets, addAsset, assets } = useDataContext();
  const { parseState, setParseState, notify, changeView } = useUIContext();

  const collectDirectoryEntries = useCallback(async (directoryHandle, parentPath = "") => {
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
  }, []);

  const importZipBlob = useCallback(async (blob, sourceType, sourceName, uploaderOrg) => {
    const usingBackend = isBackendEnabled();
    if (!usingBackend) return;

    setParseState({ status: "running", message: "正在创建批次...", progress: 10 });
    try {
      const batchName = uniqueBatchName(
        sourceName,
        new Set([...batches, ...pendingBatches].map((b) => b.name)),
        ""
      );
      const batchPayload = {
        batchName,
        uploaderOrg: uploaderOrg || (currentUser?.role === "上传员" ? (currentUser.unitName || "") : (units[0]?.name || "")),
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

      const [batchesRes, pendingBatchesRes, statsRes] = await Promise.all([
        loadBatchesFromBackend({ page: 1 }),
        loadBatchesFromBackend({ page: 1, stockStatus: "未入库" }),
        loadStatsFromBackend(),
      ]);
      if (batchesRes.items?.length) setBatches(batchesRes.items);
      if (pendingBatchesRes.items?.length) setPendingBatches(pendingBatchesRes.items);
    } catch (err) {
      setParseState({ status: "failed", message: `导入失败：${err.message}`, progress: 0 });
    }
  }, [batches, pendingBatches, currentUser, units, setParseState, notify, setBatches, setPendingBatches]);

  const handleZipUpload = useCallback(async (e, uploaderOrg) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setParseState({ status: "running", message: `正在读取 zip：${file.name}`, progress: 8 });
    try {
      await importZipBlob(file, "zip 上传", file.name, uploaderOrg);
    } catch (err) {
      setParseState({ status: "failed", message: `zip 解析失败：${err.message}`, progress: 0 });
    }
  }, [importZipBlob, setParseState]);

  const handleFolderUpload = useCallback(async (e) => {
    const files = Array.from(e.target.files || []);
    e.target.value = "";
    if (!files.length) return;
    setParseState({ status: "running", message: `正在读取 ${files.length} 个本地文件`, progress: 8 });
    const entries = files.map((f) => ({
      path: f.webkitRelativePath || f.name,
      getText: () => f.text(),
      getBlob: () => Promise.resolve(f),
    }));
    await importEntries(entries, "文件夹/多文件", `${files.length} files`);
  }, [setParseState]);

  const handleFolderPick = useCallback(async (folderInputRef) => {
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
  }, [collectDirectoryEntries, setParseState]);

  const importEntries = useCallback(async (entries, sourceType, sourceName) => {
    const imageEntries = entries.filter((e) => hasImageExtension(e.path));
    if (!imageEntries.length) {
      setParseState({ status: "failed", message: "没有找到图片文件，支持 jpg/jpeg/png/bmp/webp", progress: 0 });
      return;
    }
    const classesEntry = entries.find((e) => fileNameFromPath(e.path).toLowerCase() === "classes.txt");
    const classes = classesEntry ? parseClasses(await classesEntry.getText()) : [];
    setParseState({ status: "running", message: "正在读取 YOLO 标注和描述 JSON", progress: 18 });

    const labels = new Map();
    const attrs = new Map();
    for (const entry of entries) {
      const lower = entry.path.toLowerCase();
      const fname = fileNameFromPath(lower);
      const key = dataStemFromPath(entry.path);
      if (lower.endsWith(".txt") && fname !== "classes.txt") {
        labels.set(key, await entry.getText());
      }
      if (isDescriptionJsonPath(entry.path)) {
        const attrKey = dataStemFromPath(entry.path);
        try {
          const raw = (await entry.getText()).replace(/^\uFEFF/, "");
          attrs.set(attrKey, { data: JSON.parse(raw), error: null, source: entry.path });
        } catch (err) {
          attrs.set(attrKey, { data: {}, error: err.message, source: entry.path });
        }
      }
    }

    const batchName = uniqueBatchName(
      sourceName,
      new Set([...batches, ...pendingBatches].map((item) => item.name)),
      ""
    );
    const usingBackend = isBackendEnabled();

    if (usingBackend) {
      try {
        setParseState({ status: "running", message: "正在创建批次...", progress: 18 });
        const batchPayload = {
          batchName,
          uploaderOrg: currentUser?.role === "上传员" ? (currentUser.unitName || "") : (units[0]?.name || ""),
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

        const [batchesRes, pendingBatchesRes, statsRes] = await Promise.all([
          loadBatchesFromBackend({ page: 1 }),
          loadBatchesFromBackend({ page: 1, stockStatus: "未入库" }),
          loadStatsFromBackend(),
        ]);
        if (batchesRes.items?.length) setBatches(batchesRes.items);
        if (pendingBatchesRes.items?.length) setPendingBatches(pendingBatchesRes.items);
      } catch (err) {
        console.error('Backend import failed:', err);
        setParseState({ status: "failed", message: `后端导入失败：${err.message}`, progress: 0 });
      }
      return;
    }

    // Local mode import
    const batchId = `B-${new Date().toISOString().slice(0, 10).replaceAll("-", "")}-${String(Date.now()).slice(-5)}`;
    const batch = {
      id: batchId,
      name: batchName,
      uploaderOrg: currentUser?.role === "上传员" ? (currentUser.unitName || "") : (units[0]?.name || ""),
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
        id: assetId,
        batchId,
        batchName: batch.name,
        fileName: fileNameFromPath(entry.path),
        path: entry.path,
        uploaderOrg: batch.uploaderOrg,
        createdBy: currentUser?.name || "未登录用户",
        imageUrl,
        blobKey,
        width: size.width,
        height: size.height,
        boxes: parsedLabel.boxes,
        attrs: normalizeImageAttributes(attrData, attrResult?.source),
        descriptionAnnotations,
        descriptionObjectCount: descriptionAnnotations.length,
        yoloObjectCount: parsedLabel.boxes?.length || 0,
        matchStatus: descriptionAnnotations.length === (parsedLabel.boxes?.length || 0) ? "matched" : "uploaded",
        quality,
        issues,
        createdAt: nowText(),
      });
      const progress = 25 + Math.round(((i + 1) / imageEntries.length) * 70);
      setParseState({ status: "running", message: `正在解析图片 ${i + 1}/${imageEntries.length}`, progress });
    }
    setPendingBatches((current) => [batch, ...current]);
    addPendingAssets(newAssets);
    changeView("ingest");
    setParseState({ status: "success", message: `已解析 ${newAssets.length} 张图片，已进入待人工质检暂存区，抽检通过后才会入库`, progress: 100 });
    notify(`导入完成：${batch.uploaderOrg} 上传的 ${newAssets.length} 张图片等待质检员抽检`);
  }, [batches, pendingBatches, currentUser, units, setParseState, notify, setPendingBatches, addPendingAssets, changeView]);

  return {
    handleZipUpload,
    handleFolderUpload,
    handleFolderPick,
    importEntries,
    importZipBlob,
  };
}