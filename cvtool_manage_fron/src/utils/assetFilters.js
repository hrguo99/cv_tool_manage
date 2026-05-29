import { formatAttributeValue, isBlankAttributeValue } from "./attributeSchema.js";
import { stripHiddenSourceFields } from "./parser.js";

export const ALL_FILTER_VALUE = "全部";
export const MISSING_ATTRIBUTE_VALUE = "未填写";

export function normalizeFilterList(value) {
  if (Array.isArray(value)) {
    return [...new Set(value.map((item) => `${item ?? ""}`.trim()).filter((item) => item && item !== ALL_FILTER_VALUE))];
  }
  const text = `${value ?? ""}`.trim();
  return text && text !== ALL_FILTER_VALUE ? [text] : [];
}

export function classFilterValues(filters = {}) {
  return normalizeFilterList(filters.classes ?? filters.className ?? filters.class);
}

export function attrKeyFilterValues(filters = {}) {
  return normalizeFilterList(filters.attrKeys ?? filters.attrKey);
}

export function attrPairFilterValues(filters = {}) {
  return normalizeFilterList(filters.attrPairs);
}

export function makeAttrPairKey(key, value) {
  return `${encodeURIComponent(key)}=${encodeURIComponent(value)}`;
}

export function parseAttrPairKey(pairKey) {
  const text = `${pairKey ?? ""}`;
  const index = text.indexOf("=");
  if (index < 0) return { key: "", value: text };
  return {
    key: decodeURIComponent(text.slice(0, index)),
    value: decodeURIComponent(text.slice(index + 1)),
  };
}

export function assetAttributeValue(asset = {}, key) {
  if (!key) return undefined;
  const attrs = stripHiddenSourceFields(asset.attrs || {});
  return attrs[key];
}

export function assetAttributeValueText(asset = {}, key) {
  const value = assetAttributeValue(asset, key);
  if (isBlankAttributeValue(value)) return MISSING_ATTRIBUTE_VALUE;
  return formatAttributeValue(value);
}

export function assetHasAttributeKey(asset = {}, key) {
  const value = assetAttributeValue(asset, key);
  return value !== undefined && !isBlankAttributeValue(value);
}

export function boxMatchesAnyClass(box = {}, selectedClasses = []) {
  if (!selectedClasses.length) return true;
  const candidates = [box.label, box.className, box.class_name, box.classId, box.class_id].map((item) => `${item ?? ""}`);
  return selectedClasses.some((className) => candidates.includes(`${className}`));
}

export function assetMatchesClassFilters(asset = {}, filters = {}) {
  const selectedClasses = Array.isArray(filters) ? normalizeFilterList(filters) : classFilterValues(filters);
  if (!selectedClasses.length) return true;
  return (asset.boxes || []).some((box) => boxMatchesAnyClass(box, selectedClasses));
}

export function assetMatchesAttributeFilters(asset = {}, filters = {}) {
  const selectedKeys = attrKeyFilterValues(filters);
  const selectedPairs = attrPairFilterValues(filters);
  const legacyValues = normalizeFilterList(filters.attrValue);

  if (!selectedKeys.length && !selectedPairs.length && !legacyValues.length) return true;

  if (selectedPairs.length) {
    const groups = new Map();
    selectedPairs.forEach((pair) => {
      const { key, value } = parseAttrPairKey(pair);
      if (!key) return;
      if (selectedKeys.length && !selectedKeys.includes(key)) return;
      if (!groups.has(key)) groups.set(key, new Set());
      groups.get(key).add(value);
    });
    if (!groups.size) return true;
    return [...groups.entries()].every(([key, values]) => values.has(assetAttributeValueText(asset, key)));
  }

  if (legacyValues.length && selectedKeys.length) {
    return selectedKeys.some((key) => legacyValues.includes(assetAttributeValueText(asset, key)));
  }

  if (selectedKeys.length) {
    return selectedKeys.some((key) => assetHasAttributeKey(asset, key));
  }

  return true;
}
