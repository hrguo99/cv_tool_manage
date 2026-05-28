export const IMAGE_EXTENSIONS = [".jpg", ".jpeg", ".png", ".bmp", ".webp"];
export const FIXED_UPLOAD_UNIT = "单位1";
export const CLASS_COLORS = ["#2563EB", "#0D9488", "#D97706", "#7C3AED", "#DC2626", "#059669", "#0891B2", "#4D7C0F"];

export const nowText = () => new Date().toLocaleString("zh-CN", { hour12: false });

export function fileNameFromPath(path) {
  return path.split(/[\\/]/).pop() || path;
}

export function baseNameFromPath(path) {
  return fileNameFromPath(path).replace(/\.[^.]+$/, "").toLowerCase();
}

export function dataStemFromPath(path) {
  return baseNameFromPath(path).replace(/_desc$/i, "");
}

export function isDescriptionJsonPath(path) {
  const normalized = `${path || ""}`.replace(/\\/g, "/").toLowerCase();
  if (!normalized.endsWith(".json")) return false;
  return (
    normalized.includes("/descriptions/")
    || normalized.includes("/attrs/")
    || normalized.includes("/attributes/")
    || baseNameFromPath(normalized).endsWith("_desc")
  );
}

export function hasImageExtension(path) {
  return IMAGE_EXTENSIONS.some((extension) => path.toLowerCase().endsWith(extension));
}

export function readImageSize(url) {
  return new Promise((resolve) => {
    const image = new Image();
    image.onload = () => resolve({ width: image.naturalWidth, height: image.naturalHeight });
    image.onerror = () => resolve({ width: 0, height: 0 });
    image.src = url;
  });
}

export function parseClasses(text) {
  return text
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

export function parseYolo(text, classNames) {
  const issues = [];
  const boxes = [];
  const clean = (text || "").replace(/^\uFEFF/, "").trim();

  if (!clean) {
    issues.push({ level: "warning", message: "标注文件为空，已按负样本/待复核处理" });
    return { boxes, issues };
  }

  clean.split(/\r?\n/).forEach((line, index) => {
    const parts = line.trim().split(/\s+/);
    if (!line.trim()) return;

    if (parts.length < 5) {
      issues.push({ level: "fail", message: `第 ${index + 1} 行 YOLO 字段不足` });
      return;
    }

    const [rawClassId, rawX, rawY, rawW, rawH] = parts;
    const classId = Number(rawClassId);
    const xCenter = Number(rawX);
    const yCenter = Number(rawY);
    const width = Number(rawW);
    const height = Number(rawH);

    if (![classId, xCenter, yCenter, width, height].every(Number.isFinite)) {
      issues.push({ level: "fail", message: `第 ${index + 1} 行存在非数字字段` });
      return;
    }

    if (xCenter < 0 || xCenter > 1 || yCenter < 0 || yCenter > 1 || width <= 0 || height <= 0 || width > 1 || height > 1) {
      issues.push({ level: "fail", message: `第 ${index + 1} 行 bbox 坐标越界` });
    }

    // Validate bbox doesn't exceed image boundaries
    const xMin = (xCenter - width / 2) * 100;
    const yMin = (yCenter - height / 2) * 100;
    const xMax = xMin + width * 100;
    const yMax = yMin + height * 100;
    if (xMin < -0.01 || yMin < -0.01 || xMax > 100.01 || yMax > 100.01) {
      issues.push({ level: "warning", message: `第 ${index + 1} 行 bbox 轻微越界，已自动裁剪` });
    }

    if (classNames.length && !classNames[classId]) {
      issues.push({ level: "fail", message: `第 ${index + 1} 行 class_id=${classId} 不在 classes.txt 中` });
    }

    const x = Math.max(0, (xCenter - width / 2) * 100);
    const y = Math.max(0, (yCenter - height / 2) * 100);
    const w = Math.min(100 - x, width * 100);
    const h = Math.min(100 - y, height * 100);
    const label = classNames[classId] || `class_${classId}`;

    boxes.push({
      label,
      classId,
      x,
      y,
      w,
      h,
      color: CLASS_COLORS[Math.abs(classId) % CLASS_COLORS.length],
      yolo: {
        class_id: classId,
        x_center: xCenter,
        y_center: yCenter,
        width,
        height,
      },
    });
  });

  return { boxes, issues };
}

export function valueFromAttrs(attrs, keys, fallback = "未填写") {
  for (const key of keys) {
    if (attrs?.[key] !== undefined && attrs?.[key] !== null && `${attrs[key]}`.trim() !== "") return attrs[key];
  }
  return fallback;
}

const SCENE_KEYS = [
  "环境",
  "environment",
];

const SCENE_KEY_SET = new Set(SCENE_KEYS.map((key) => key.toLowerCase()));

function collectSceneCandidates(value, results = []) {
  if (!value || typeof value !== "object") return results;
  Object.entries(value).forEach(([key, item]) => {
    const normalizedKey = `${key}`.toLowerCase();
    if (SCENE_KEY_SET.has(normalizedKey)) results.push(item);
    if (item && typeof item === "object") collectSceneCandidates(item, results);
  });
  return results;
}

export function normalizeSceneValue(value) {
  if (Array.isArray(value)) {
    return value.map((item) => normalizeSceneValue(item)).find(Boolean) || "";
  }
  if (value && typeof value === "object") return "";
  const text = `${value ?? ""}`.trim();
  if (!text || text === "未填写") return "";
  return text;
}

export function sceneFromAttrs(attrs = {}) {
  const direct = valueFromAttrs(attrs, SCENE_KEYS, "");
  const imageAttrs = attrs?.image_attributes && typeof attrs.image_attributes === "object" ? valueFromAttrs(attrs.image_attributes, SCENE_KEYS, "") : "";
  const metadata = attrs?.metadata && typeof attrs.metadata === "object" ? valueFromAttrs(attrs.metadata, SCENE_KEYS, "") : "";
  const candidates = [direct, imageAttrs, metadata, ...collectSceneCandidates(attrs)];
  for (const candidate of candidates) {
    const scene = normalizeSceneValue(candidate);
    if (scene) return scene;
  }
  return "";
}

export function getQuality(issues) {
  if (issues.some((issue) => issue.level === "fail")) return "fail";
  if (issues.some((issue) => issue.level === "warning")) return "warning";
  return "pass";
}

export function stripHiddenSourceFields(attrs = {}) {
  const hidden = new Set([
    "camera_id",
    "camera",
    "摄像头",
    "vendor",
    "supplier",
    "source",
    "供应商",
    "altitude",
    "main_scene",
    "scene",
    "scene_type",
    "image_scene",
    "场景",
    "主场景",
    "图像场景",
    "高度",
    "拍摄高度",
    "view",
    "view_angle",
    "视角",
    "sub_scene",
    "子场景",
    "blur",
    "模糊",
    "occlusion_level",
    "遮挡程度",
    "business_tags",
    "业务标签",
    "status",
    "occlusion",
    "clarity",
    "pose",
  ]);
  return Object.fromEntries(Object.entries(attrs || {}).filter(([key]) => !hidden.has(key)));
}

const DESCRIPTION_ONLY_KEYS = new Set(["annotations", "objects", "targets", "shapes", "description_objects", "image_attributes", "image", "version"]);

function cleanImageAttributeFields(attrs = {}) {
  return Object.fromEntries(
    Object.entries(stripHiddenSourceFields(attrs)).filter(([key]) => !DESCRIPTION_ONLY_KEYS.has(key)),
  );
}

function setNonEmptyAttr(target, key, value) {
  if (value === undefined || value === null) return;
  const text = typeof value === "string" ? value.trim() : value;
  if (text === "" || text === "未填写") return;
  target[key] = value;
}

export function normalizeImageAttributes(data = {}, sourcePath = "") {
  const nested = data?.image_attributes;
  const source = nested && typeof nested === "object" && !Array.isArray(nested) ? nested : data;
  const normalized = { ...cleanImageAttributeFields(source) };

  setNonEmptyAttr(normalized, "环境", valueFromAttrs(source, ["环境", "environment"], valueFromAttrs(data, ["环境", "environment"], "")));
  setNonEmptyAttr(normalized, "天气", valueFromAttrs(source, ["天气", "weather"], valueFromAttrs(data, ["天气", "weather"], "")));
  setNonEmptyAttr(normalized, "光照", valueFromAttrs(source, ["光照", "light", "time_of_day"], valueFromAttrs(data, ["光照", "light", "time_of_day"], "")));
  normalized.upload_unit = "";
  normalized.source_description = sourcePath ? fileNameFromPath(sourcePath) : "同名描述 JSON";
  return normalized;
}

export function normalizeDescriptionAnnotations(data) {
  const candidates = data?.annotations || data?.objects || data?.targets || data?.shapes || data?.description_objects || [];
  if (!Array.isArray(candidates)) return [];

  return candidates.map((item, index) => ({
    shape_id: item.shape_id || item.id || `target-${index + 1}`,
    target_id: item.target_id || item.id || `target-${index + 1}`,
    bbox_index: item.bbox_index ?? index,
    class_id: item.class_id ?? item.className ?? item.label ?? "",
    class_name: item.class_name || item.className || item.label || item.class_id || "未命名目标",
    description: item.description || "",
    attributes: item.attributes || item.attrs || {},
    anchor: item.anchor || item.bbox || item.box || {},
  }));
}

export function publicAssetAttrs(asset) {
  return {
    ...stripHiddenSourceFields(asset.attrs || {}),
    upload_unit: asset.uploaderOrg || "",
  };
}
