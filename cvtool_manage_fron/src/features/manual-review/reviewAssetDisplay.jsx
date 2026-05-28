import React from "react";
import {
  attributeLabel,
  formatAttributeValue,
  groupAttributeRows,
  isBlankAttributeValue,
} from "../../utils/attributeSchema.js";
import { stripHiddenSourceFields } from "../../utils/parser.js";

const REVIEW_HIDDEN_DISPLAY_ATTR_KEYS = new Set(["upload_unit", "source_description"]);

export function displayReviewRowsFromObject(attrs = {}, { hideMeta = true } = {}) {
  const cleaned = { ...stripHiddenSourceFields(attrs || {}) };
  if (cleaned["光照"] && [cleaned.light, cleaned.time_of_day].some((value) => value === cleaned["光照"])) {
    delete cleaned.light;
    delete cleaned.time_of_day;
  }
  if (cleaned["天气"] && cleaned.weather === cleaned["天气"]) delete cleaned.weather;
  return Object.entries(cleaned)
    .filter(([key, value]) => !(hideMeta && REVIEW_HIDDEN_DISPLAY_ATTR_KEYS.has(key)) && !isBlankAttributeValue(value))
    .map(([key, value]) => ({ key, label: attributeLabel(key), value: formatAttributeValue(value) }));
}

export function ReviewMetaItem({ label, value }) {
  return (
    <div className="asset-meta-item">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

export function ReviewTargetAttr({ label, value }) {
  return (
    <div className="target-attr">
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

export function ReviewAttributeGroup({ group, scope = "image" }) {
  return (
    <section className={`attribute-group ${scope}`}>
      <h4>{group.label}</h4>
      <div className={scope === "object" ? "target-attrs-grid" : "asset-meta-grid"}>
        {group.rows.map((row) => (
          scope === "object"
            ? <ReviewTargetAttr key={row.key} label={row.label} value={row.value} />
            : <ReviewMetaItem key={row.key} label={row.label} value={row.value} />
        ))}
      </div>
    </section>
  );
}

export function reviewTargetIndexValue(row, index) {
  const parsed = Number(row?.bbox_index);
  return Number.isFinite(parsed) ? parsed : index;
}

export function reviewTargetBoxFor(asset, row, index) {
  const targetIndex = reviewTargetIndexValue(row, index);
  return asset?.boxes?.[targetIndex] || asset?.boxes?.[index] || {};
}

export function reviewTargetsFor(asset) {
  if (!asset) return [];
  if (asset.descriptionAnnotations?.length) return asset.descriptionAnnotations;
  return (asset.boxes || []).map((box, index) => ({
      target_id: `${asset.id}-${index + 1}`,
      bbox_index: index,
      class_name: box.label,
      attributes: box.attributes || {},
      anchor: (box.anchor && Object.keys(box.anchor).length > 0 && (box.anchor.x1 !== undefined || box.anchor.x2 !== undefined))
        ? {
            x1: typeof box.anchor.x1 === "number" ? `${box.anchor.x1.toFixed(1)}%` : (box.anchor.x1 || "-"),
            y1: typeof box.anchor.y1 === "number" ? `${box.anchor.y1.toFixed(1)}%` : (box.anchor.y1 || "-"),
            x2: typeof box.anchor.x2 === "number" ? `${box.anchor.x2.toFixed(1)}%` : (box.anchor.x2 || "-"),
            y2: typeof box.anchor.y2 === "number" ? `${box.anchor.y2.toFixed(1)}%` : (box.anchor.y2 || "-"),
          }
        : {
            x1: `${box.x.toFixed(1)}%`,
            y1: `${box.y.toFixed(1)}%`,
            x2: `${(box.x + box.w).toFixed(1)}%`,
            y2: `${(box.y + box.h).toFixed(1)}%`,
          },
    }));
}

export function reviewAnchorText(row, targetBox = {}) {
  if (row?.anchor && Object.keys(row.anchor).length) {
    const anchor = row.anchor;
    return `[${anchor.x1 ?? "-"}, ${anchor.y1 ?? "-"}, ${anchor.x2 ?? "-"}, ${anchor.y2 ?? "-"}]`;
  }
  if ([targetBox.x, targetBox.y, targetBox.w, targetBox.h].every((value) => Number.isFinite(Number(value)))) {
    return `[${targetBox.x.toFixed(1)}%, ${targetBox.y.toFixed(1)}%, ${(targetBox.x + targetBox.w).toFixed(1)}%, ${(targetBox.y + targetBox.h).toFixed(1)}%]`;
  }
  return "未填写";
}

export { groupAttributeRows };
