import { CLASS_COLORS, sceneFromAttrs, valueFromAttrs } from "../../utils/parser.js";

export const ALL = "全部";
export const DEFAULT_SPLIT = { train: 80, val: 10, test: 10 };
export const FILTER_FIELDS = ["scene", "className", "uploaderOrg", "light", "weather", "payloadType", "quality"];

export function createDefaultFilters() {
  return {
    scene: [],
    className: [],
    uploaderOrg: [],
    light: [],
    weather: [],
    payloadType: [],
    quality: ["pass"],
  };
}

export function filterValues(value) {
  if (Array.isArray(value)) return value.filter((item) => item && item !== ALL);
  if (!value || value === ALL) return [];
  return [value];
}

export function normalizeFilters(filters = {}) {
  return FILTER_FIELDS.reduce((result, field) => ({ ...result, [field]: filterValues(filters[field]) }), {});
}

export function uniqueOptions(options = []) {
  return [...new Set(options.filter((option) => option && option !== ALL))];
}

export function objectCount(items) {
  return items.reduce((sum, asset) => sum + (asset.boxes?.length || 0), 0);
}

export function assetScene(asset) {
  return sceneFromAttrs(asset.attrs || {}) || "未填写";
}

export function assetClasses(asset) {
  return (asset.boxes || []).map((box) => box.label || `class_${box.classId ?? 0}`).filter(Boolean);
}

export function assetLight(asset) {
  return valueFromAttrs(asset.attrs || {}, ["光照", "light", "time_of_day"], "未填写");
}

export function assetWeather(asset) {
  return valueFromAttrs(asset.attrs || {}, ["天气", "weather"], "未填写");
}

export function assetPayloadType(asset) {
  return valueFromAttrs(asset.attrs || {}, ["载荷类型", "payload_type", "load_type", "sensor_type"], "未填写");
}
