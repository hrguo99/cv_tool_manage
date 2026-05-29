import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Cuboid,
  Database,
  Edit3,
  FileJson,
  Image as ImageIcon,
  Save,
  Search,
  ShieldCheck,
  Tag,
  Trash2,
  X,
  XCircle,
} from "lucide-react";
import { sceneFromAttrs, stripHiddenSourceFields, valueFromAttrs } from "../utils/parser.js";
import {
  attributeLabel,
  formatAttributeValue,
  groupAttributeRows,
  isBlankAttributeValue,
} from "../utils/attributeSchema.js";
import {
  ALL_FILTER_VALUE,
  MISSING_ATTRIBUTE_VALUE,
  attrKeyFilterValues,
  attrPairFilterValues,
  boxMatchesAnyClass,
  classFilterValues,
  makeAttrPairKey,
  normalizeFilterList,
  parseAttrPairKey,
} from "../utils/assetFilters.js";
import StatusTag from "../shared/ui/StatusTag.jsx";
import KpiCard from "../shared/ui/KpiCard.jsx";
import useDismissableLayer from "../shared/hooks/useDismissableLayer.js";
import { previewDatasetFromBackend } from "../services/apiClient.js";
import { DEFAULT_SPLIT } from "../domain/datasets/datasetBuilder.js";

const HIDDEN_DISPLAY_ATTR_KEYS = new Set(["upload_unit", "source_description"]);
const ASSET_CHART_COLORS = ["#2563eb", "#0d9488", "#d97706", "#7c3aed", "#dc2626", "#0891b2", "#059669", "#9333ea"];
const HIDDEN_ASSET_FILTER_ATTR_LABELS = new Set([
  "ID",
  "影像ID",
  "图像ID",
  "图片ID",
  "影像名",
  "图片名",
  "文件名",
  "文件类型",
  "文件路径",
  "存储路径",
  "图像长度",
  "图像宽度",
  "图片长度",
  "图片宽度",
  "中心点经度",
  "中心点纬度",
  "中心点高程",
  "中心点网格编码",
  "左下角经度",
  "左下角纬度",
  "右上角经度",
  "右上角纬度",
  "定位精度",
  "图像分辨率",
  "录入单位",
  "录入人员",
  "录入时间",
  "标注状态",
  "备注",
]);
const HIDDEN_ASSET_FILTER_ATTR_KEYS = new Set([
  "id",
  "image",
  "image_id",
  "imageId",
  "image_name",
  "imageName",
  "filename",
  "file_name",
  "fileName",
  "file_type",
  "fileType",
  "path",
  "file_path",
  "storage_path",
  "source_description",
  "upload_unit",
  "备注",
  "remark",
  "remarks",
  "comment",
  "comments",
  "note",
  "notes",
]);

function isBusinessFilterAttrKey(key) {
  const label = attributeLabel(key);
  return !HIDDEN_DISPLAY_ATTR_KEYS.has(key)
    && !HIDDEN_ASSET_FILTER_ATTR_KEYS.has(key)
    && !HIDDEN_ASSET_FILTER_ATTR_LABELS.has(label);
}

function attributeKeyPriority(key) {
  const label = attributeLabel(key);
  if (key === label) return 0;
  if (/^[\u4e00-\u9fa5]/.test(key)) return 1;
  return 2;
}

function uniqueBusinessAttributeKeys(keys = []) {
  const byLabel = new Map();
  keys.forEach((key) => {
    if (!isBusinessFilterAttrKey(key)) return;
    const label = attributeLabel(key);
    const existing = byLabel.get(label);
    if (!existing || attributeKeyPriority(key) < attributeKeyPriority(existing)) {
      byLabel.set(label, key);
    }
  });
  return [...byLabel.entries()]
    .sort(([labelA], [labelB]) => labelA.localeCompare(labelB, "zh-CN"))
    .map(([, key]) => key);
}

function MultiSelectDropdown({ label, options, value, onChange, getOptionLabel = (item) => item, disabled = false, emptyLabel = ALL_FILTER_VALUE }) {
  const rootRef = useRef(null);
  const [open, setOpen] = useState(false);
  const selectedValues = normalizeFilterList(value).filter((item) => options.includes(item));
  const selectedSet = new Set(selectedValues);
  const summary = selectedValues.length === 0
    ? emptyLabel
    : selectedValues.length <= 2
      ? selectedValues.map(getOptionLabel).join("、")
      : `${selectedValues.slice(0, 2).map(getOptionLabel).join("、")} 等 ${selectedValues.length} 项`;

  useDismissableLayer(open, rootRef, () => setOpen(false));

  function toggleOption(option) {
    const next = selectedSet.has(option)
      ? selectedValues.filter((item) => item !== option)
      : [...selectedValues, option];
    onChange(next);
  }

  return (
    <div className={`multi-filter ${open ? "open" : ""}`} ref={rootRef}>
      <label>{label}</label>
      <button className="multi-filter-trigger" type="button" disabled={disabled} onClick={() => setOpen((current) => !current)}>
        <span title={summary}>{summary}</span>
      </button>
      {open && !disabled && (
        <div className="multi-filter-menu">
          <button className="multi-filter-clear" type="button" onClick={() => onChange([])}>清空选择</button>
          <div className="multi-filter-options">
            {options.map((option) => (
              <label className="multi-filter-option" key={option}>
                <input type="checkbox" checked={selectedSet.has(option)} onChange={() => toggleOption(option)} />
                <span title={getOptionLabel(option)}>{getOptionLabel(option)}</span>
              </label>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function parseEditableValue(value) {
  const text = `${value ?? ""}`.trim();
  if (!text) return "";
  if (/^[-+]?\d+(\.\d+)?$/.test(text) && !/^0\d/.test(text)) return Number(text);
  if (text === "true") return true;
  if (text === "false") return false;
  if (text === "null") return null;
  if ((text.startsWith("{") && text.endsWith("}")) || (text.startsWith("[") && text.endsWith("]"))) {
    try { return JSON.parse(text); } catch { return value; }
  }
  return value;
}

function displayRowsFromObject(attrs = {}, { hideMeta = true } = {}) {
  const cleaned = { ...stripHiddenSourceFields(attrs) };
  if (cleaned["光照"] && [cleaned.light, cleaned.time_of_day].some((value) => value === cleaned["光照"])) {
    delete cleaned.light;
    delete cleaned.time_of_day;
  }
  if (cleaned["天气"] && cleaned.weather === cleaned["天气"]) delete cleaned.weather;
  return Object.entries(cleaned)
    .filter(([key, value]) => !(hideMeta && HIDDEN_DISPLAY_ATTR_KEYS.has(key)) && !isBlankAttributeValue(value))
    .map(([key, value]) => ({ key, label: attributeLabel(key), value: formatAttributeValue(value) }));
}

function attributeDistributionValue(attrs = {}, key) {
  if (!key) return MISSING_ATTRIBUTE_VALUE;
  const value = attrs?.[key];
  if (isBlankAttributeValue(value)) return MISSING_ATTRIBUTE_VALUE;
  return formatAttributeValue(value);
}

function boxMatchesClass(box, className) {
  if (!className) return false;
  return box.label === className || `${box.classId}` === `${className}` || `${box.class_id}` === `${className}`;
}

function attributePairGroups(pairs = []) {
  const groups = new Map();
  pairs.forEach((pair) => {
    const { key, value } = parseAttrPairKey(pair);
    if (!key) return;
    if (!groups.has(key)) groups.set(key, new Set());
    groups.get(key).add(value);
  });
  return groups;
}

function assetMatchesAttributePairGroups(asset, groups) {
  if (!groups?.size) return true;
  return [...groups.entries()].every(([key, values]) => values.has(attributeDistributionValue(asset.attrs || {}, key)));
}

function formatPercent(value, total) {
  if (!total) return "0%";
  return `${((value / total) * 100).toFixed(1)}%`;
}

function editableRowsFromObject(attrs = {}, { hideMeta = true } = {}) {
  const meta = attrs._meta || {};
  const rows = Object.entries(stripHiddenSourceFields(attrs))
    .filter(([key]) => !(hideMeta && HIDDEN_DISPLAY_ATTR_KEYS.has(key)))
    .map(([key, value]) => ({ id: key, key, value: formatAttributeValue(value) }));
  // Include any extra rows from _meta that don't have matching key entries
  Object.entries(meta).forEach(([id, row]) => {
    if (row && typeof row === "object" && !rows.find((r) => r.id === id)) {
      rows.push({ ...row, id });
    }
  });
  return rows;
}

function objectFromEditableRows(rows = []) {
  return rows.reduce((acc, row) => {
    const key = `${row.key || ""}`.trim();
    if (!key) return acc;
    acc[key] = parseEditableValue(row.value);
    return acc;
  }, {});
}

function editableRowsFromText(text) {
  try {
    return editableRowsFromObject(JSON.parse(text || "{}"));
  } catch {
    return [];
  }
}

function AssetMetaItem({ label, value }) {
  return (
    <div className="asset-meta-item">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

function TargetAttr({ label, value }) {
  return (
    <div className="target-attr">
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

function AttributeGroup({ group, scope = "image" }) {
  return (
    <section className={`attribute-group ${scope}`}>
      <h4>{group.label}</h4>
      <div className={scope === "object" ? "target-attrs-grid" : "asset-meta-grid"}>
        {group.rows.map((row) => (
          scope === "object"
            ? <TargetAttr key={row.key} label={row.label} value={row.value} />
            : <AssetMetaItem key={row.key} label={row.label} value={row.value} />
        ))}
      </div>
    </section>
  );
}

function targetIndexValue(row, index) {
  const parsed = Number(row?.bbox_index);
  return Number.isFinite(parsed) ? parsed : index;
}

function targetBoxFor(asset, row, index) {
  const targetIndex = targetIndexValue(row, index);
  return asset?.boxes?.[targetIndex] || asset?.boxes?.[index] || {};
}

function ReadOnlyAssetDetail({ asset }) {
  const classList = [...new Set((asset.boxes || []).map((box) => box.label))];
  const reviewLabel = asset.reviewStatus === "batch_review_passed"
    ? asset.reviewFixRequired ? "抽检不通过，需手动修改" : asset.sampled ? "已抽检通过" : "批次抽检通过"
    : "未记录人工质检";
  const imageAspect = asset.width && asset.height ? `${asset.width} / ${asset.height}` : "16 / 9";
  const targets = asset.descriptionAnnotations?.length
    ? asset.descriptionAnnotations
    : (asset.boxes || []).map((box, index) => ({
        target_id: `${asset.id}-${index + 1}`,
        bbox_index: index,
        class_name: box.label,
        attributes: box.attributes || {},
        anchor: box.anchor || {
          x1: `${box.x.toFixed(1)}%`,
          y1: `${box.y.toFixed(1)}%`,
          x2: `${(box.x + box.w).toFixed(1)}%`,
          y2: `${(box.y + box.h).toFixed(1)}%`,
        },
      }));
  const imageAttrRows = displayRowsFromObject(asset.attrs);
  const imageAttrGroups = groupAttributeRows(imageAttrRows, "image");

  return (
    <div className="asset-detail-layout">
      <div className="asset-image-area">
        <div className="asset-image-wrapper" style={{ "--image-aspect": imageAspect }}>
          <div className="asset-image-stage">
            {asset.imageUrl ? (
              <img src={asset.imageUrl} alt={asset.fileName} />
            ) : (
              <div className="image-missing">图片缓存未恢复</div>
            )}
            {(asset.boxes || []).map((box, index) => (
              <span
                key={`${asset.id}-${index}`}
                className="bbox"
                style={{
                  left: `${box.x}%`,
                  top: `${box.y}%`,
                  width: `${box.w}%`,
                  height: `${box.h}%`,
                  "--box-color": box.color,
              }}
            >
              <b><span>{index + 1}</span>{box.label}</b>
            </span>
          ))}
          </div>
        </div>
        <div className="asset-meta-grid">
          <AssetMetaItem label="上传单位" value={asset.uploaderOrg} />
          <AssetMetaItem label="批次" value={asset.batchName} />
          <AssetMetaItem label="图像尺寸" value={asset.width && asset.height ? `${asset.width} x ${asset.height}` : "浏览器预览"} />
          <AssetMetaItem label="类别" value={classList.length ? classList.join(", ") : "无标注框"} />
          <AssetMetaItem label="质检状态" value={<StatusTag status={asset.quality} />} />
          <AssetMetaItem label="人工质检" value={asset.reviewStatus === "batch_review_passed" ? <StatusTag status={asset.reviewFixRequired ? "warning" : asset.sampled ? "sampled_pass" : "review_passed"} label={reviewLabel} /> : reviewLabel} />
          <AssetMetaItem label="质检员" value={asset.reviewedBy || "-"} />
          <AssetMetaItem label="质检时间" value={asset.reviewedAt || "-"} />
          <AssetMetaItem label="YOLO 标注" value={asset.labelFile || "同名 txt"} />
          <AssetMetaItem label="YOLO 对象数" value={asset.yoloObjectCount ?? (asset.boxes || []).length} />
          <AssetMetaItem label="描述对象数" value={asset.descriptionObjectCount ?? asset.descriptionAnnotations?.length ?? 0} />
        </div>

        <div className="issue-box">
          <h4>质检问题</h4>
          {(asset.issues || []).length ? (
            (asset.issues || []).map((issue, index) => (
              <div key={`${issue.message}-${index}`} className={`issue-item ${issue.level}`}>
                <AlertTriangle size={14} />{issue.level.toUpperCase()}：{issue.message}
              </div>
            ))
          ) : (
            <div className="issue-item success"><CheckCircle2 size={14} />PASS：未发现解析问题</div>
          )}
        </div>
      </div>

      <div className="asset-side-stack">
        <div className="panel asset-subpanel image-attr-subpanel">
          <div className="asset-section-title">
            <FileJson size={16} color="#2563EB" />
            <h3>图像属性</h3>
          </div>
          <div className="attribute-group-stack">
            {imageAttrGroups.map((group) => <AttributeGroup key={group.key} group={group} />)}
          </div>
          {!imageAttrRows.length && <div className="dynamic-empty">当前属性 JSON 未提供图像属性字段。</div>}
        </div>

        <div className="panel asset-subpanel target-subpanel">
          <div className="asset-section-title">
            <Tag size={16} color="#2563EB" />
            <h3>目标属性（{targets.length} 个）</h3>
          </div>
          <div className="target-list">
            {targets.map((row, index) => {
              const targetAttrRows = displayRowsFromObject(row.attributes || {}, { hideMeta: false });
              const targetAttrGroups = groupAttributeRows(targetAttrRows, "object");
              const targetIndex = targetIndexValue(row, index);
              const targetBox = targetBoxFor(asset, row, index);
              const targetColor = targetBox.color || "#2563EB";
              return (
                <div className="target-row" key={`${row.target_id || row.shape_id || index}`} style={{ "--target-color": targetColor }}>
                  <div>
                    <span className="target-card-title">
                      <span className="target-index-badge">{targetIndex + 1}</span>
                      <span className="class-name">{row.class_name || row.class_id || targetBox.label || "未命名"}</span>
                    </span>
                    <span className="bbox-index">对应框：#{targetIndex + 1}</span>
                  </div>
                  <div className="attribute-group-stack target">
                    {targetAttrGroups.map((group) => <AttributeGroup key={group.key} group={group} scope="object" />)}
                    {!targetAttrRows.length && <TargetAttr label="目标属性" value="未提供" />}
                    <div className="target-attr wide">
                      <dt>anchor</dt>
                      <dd>{row.anchor ? `[${row.anchor.x1 ?? "-"}, ${row.anchor.y1 ?? "-"}, ${row.anchor.x2 ?? "-"}, ${row.anchor.y2 ?? "-"}]` : "未填写"}</dd>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

function EditAssetForm({ draft, setDraft, asset }) {
  const update = (field, value) => setDraft((current) => ({ ...current, [field]: value }));
  const attrRows = draft.attrRows || editableRowsFromText(draft.attrsText);
  const syncAttrRows = (rows) => {
    setDraft((current) => ({
      ...current,
      attrRows: rows,
      attrsText: JSON.stringify(objectFromEditableRows(rows), null, 2),
    }));
  };
  const updateAttrRow = (index, field, value) => {
    const next = attrRows.map((row, rowIndex) => (rowIndex === index ? { ...row, [field]: value } : row));
    syncAttrRows(next);
  };
  const addAttrRow = () => syncAttrRows([...attrRows, { id: `attr-${Date.now()}`, key: "", value: "" }]);
  const removeAttrRow = (index) => syncAttrRows(attrRows.filter((_, rowIndex) => rowIndex !== index));
  const updateAttrsText = (value) => {
    setDraft((current) => {
      const next = { ...current, attrsText: value };
      try { next.attrRows = editableRowsFromObject(JSON.parse(value || "{}")); } catch { /* keep current rows while JSON is being edited */ }
      return next;
    });
  };

  const updateTargetAttributes = (index, rows) => {
    // Preserve rows with empty keys by storing them separately in _meta
    const metaMap = {};
    const cleanAttrs = {};
    rows.forEach((row) => {
      if (row.id) {
        metaMap[row.id] = row;
      }
      if (row.key) {
        cleanAttrs[row.key] = parseEditableValue(row.value);
      }
    });
    cleanAttrs._meta = metaMap;
    setDraft((current) => ({
      ...current,
      targetEdits: current.targetEdits.map((target, targetIndex) =>
        targetIndex === index ? { ...target, attributes: cleanAttrs } : target,
      ),
    }));
  };
  const updateTargetRow = (targetIndex, rowIndex, field, value) => {
    const target = (draft.targetEdits || [])[targetIndex];
    const rows = editableRowsFromObject(target.attributes || {}, { hideMeta: false });
    updateTargetAttributes(targetIndex, rows.map((row, index) => (index === rowIndex ? { ...row, [field]: value } : row)));
  };
  const addTargetRow = (targetIndex) => {
    const target = (draft.targetEdits || [])[targetIndex];
    const rows = editableRowsFromObject(target.attributes || {}, { hideMeta: false });
    updateTargetAttributes(targetIndex, [...rows, { id: `target-attr-${Date.now()}`, key: "", value: "" }]);
  };
  const removeTargetRow = (targetIndex, rowIndex) => {
    const target = (draft.targetEdits || [])[targetIndex];
    const rows = editableRowsFromObject(target.attributes || {}, { hideMeta: false });
    updateTargetAttributes(targetIndex, rows.filter((_, index) => index !== rowIndex));
  };

  return (
    <div className="asset-detail-layout asset-edit-layout">
      <div className="edit-section asset-edit-main">
        <h3>基本信息</h3>
        <div className="form-grid-2">
          <div className="form-field"><label>文件名</label><input value={draft.fileName} onChange={(event) => update("fileName", event.target.value)} /></div>
          <div className="form-field"><label>上传单位</label><input value={asset?.uploaderOrg || ""} readOnly /></div>
        </div>
        <h3>图像属性</h3>
        <div className="dynamic-attr-editor">
          {attrRows.map((row, index) => (
            <div className="dynamic-attr-row" key={row.id || index}>
              <input aria-label="属性字段名" placeholder="字段名" value={row.key} onChange={(event) => updateAttrRow(index, "key", event.target.value)} />
              <input aria-label="属性字段值" placeholder="字段值" value={row.value} onChange={(event) => updateAttrRow(index, "value", event.target.value)} />
              <button className="danger-icon-button" type="button" onClick={() => removeAttrRow(index)}><Trash2 size={13} /></button>
            </div>
          ))}
          <button className="secondary-button" type="button" onClick={addAttrRow}>新增属性字段</button>
        </div>
        <div className="form-field asset-raw-json-field">
          <label>原始属性 JSON</label>
          <textarea value={draft.attrsText} onChange={(event) => updateAttrsText(event.target.value)} />
        </div>
      </div>

      <div className="edit-section target-edit-section">
        <h3>目标属性编辑</h3>
        <div className="target-edit-list">
          {((draft.targetEdits) || []).map((target, index) => {
            const targetIndex = targetIndexValue(target, index);
            const targetBox = targetBoxFor(asset, target, index);
            const targetColor = targetBox.color || "#2563EB";
            return (
            <div key={`${target.target_id || index}`} className="panel target-edit-card" style={{ "--target-color": targetColor }}>
              <div className="target-edit-title">
                <span className="target-index-badge">{targetIndex + 1}</span>
                <strong>{target.class_name || target.class_id || targetBox.label || `目标 ${index + 1}`}</strong>
                <small>对应框：#{targetIndex + 1}</small>
              </div>
              <div className="dynamic-attr-editor compact">
                {editableRowsFromObject(target.attributes || {}, { hideMeta: false }).map((row, rowIndex) => (
                  <div className="dynamic-attr-row" key={row.id || rowIndex}>
                    <input aria-label="目标属性字段名" placeholder="字段名" value={row.key} onChange={(event) => updateTargetRow(index, rowIndex, "key", event.target.value)} />
                    <input aria-label="目标属性字段值" placeholder="字段值" value={row.value} onChange={(event) => updateTargetRow(index, rowIndex, "value", event.target.value)} />
                    <button className="danger-icon-button" type="button" onClick={() => removeTargetRow(index, rowIndex)}><Trash2 size={13} /></button>
                  </div>
                ))}
                <button className="secondary-button" type="button" onClick={() => addTargetRow(index)}>新增目标属性</button>
              </div>
            </div>
          );})}
        </div>
      </div>
    </div>
  );
}

function AssetDetailDrawer({ asset, open, editing, draft, setDraft, startEdit, saveEdit, cancelEdit, deleteAsset, onClose, canEditAsset, canDeleteAsset }) {
  if (!asset) return null;
  return (
    <div className={`drawer-overlay ${open ? "open" : ""}`} aria-hidden={!open}>
      <button className="drawer-backdrop" type="button" aria-label="关闭详情" onClick={onClose} />
      <aside className="asset-drawer" role="dialog" aria-modal="true" aria-label={`${asset.fileName} 详情`}>
        <div className="drawer-header">
          <div>
            <span className="page-kicker">{asset.id}</span>
            <h2>{asset.fileName}</h2>
          </div>
          <div className="drawer-actions">
            {!editing ? (
              <>
                {canEditAsset && <button className="secondary-button" type="button" onClick={() => startEdit(asset)}><Edit3 size={14} />编辑</button>}
                {canDeleteAsset && <button className="danger-button" type="button" onClick={() => deleteAsset(asset.id)}><Trash2 size={14} />删除</button>}
              </>
            ) : (
              <>
                <button className="ghost-button" type="button" onClick={cancelEdit}><X size={14} />取消</button>
                {canEditAsset && <button className="primary-button" type="button" onClick={saveEdit}><Save size={14} />保存</button>}
              </>
            )}
            <button className="close-button" type="button" onClick={onClose}><X size={16} /></button>
          </div>
        </div>
        <div className="drawer-body">
          {editing ? <EditAssetForm draft={draft} setDraft={setDraft} asset={asset} /> : <ReadOnlyAssetDetail asset={asset} />}
        </div>
      </aside>
    </div>
  );
}

export default function AssetsView({
  filters,
  setFilters,
  assetPage,
  setAssetPage,
  stats,
  batches,
  allAssets,
  assets,
  selectedAsset,
  openAssetDetail,
  drawerOpen,
  editing,
  draft,
  setDraft,
  startEdit,
  saveEdit,
  cancelEdit,
  deleteAsset,
  closeAssetDetail,
  canEditAsset = true,
  canDeleteAsset = true,
  onLoadAssets,
}) {
  const assetItems = assets?.items ?? assets ?? [];

  const [matchingStats, setMatchingStats] = useState({ totalImages: 0, totalTargets: 0 });

  const [distributionPreview, setDistributionPreview] = useState(null);
  const optionAssets = allAssets?.length ? allAssets : assetItems;
  const allClasses = [...new Set(optionAssets.flatMap((asset) => (asset.boxes || []).map((box) => box.label)))];
  const filteredClasses = [...new Set(assetItems.flatMap((asset) => (asset.boxes || []).map((box) => box.label)))];
  const batchNames = [...new Set((batches || []).map((batch) => batch.name))];
  const orgNames = [...new Set(optionAssets.map((asset) => asset.uploaderOrg).filter(Boolean))];
  const attrKeys = uniqueBusinessAttributeKeys([...new Set(optionAssets.flatMap((asset) => Object.keys(stripHiddenSourceFields(asset.attrs || {}))))]);
  const filteredAttrKeys = uniqueBusinessAttributeKeys([...new Set(assetItems.flatMap((asset) => Object.keys(stripHiddenSourceFields(asset.attrs || {}))))]);
  const selectedClasses = classFilterValues(filters).filter((name) => allClasses.includes(name));
  const selectedAttrKeys = attrKeyFilterValues(filters).filter((key) => attrKeys.includes(key));
  const selectedAttrPairs = attrPairFilterValues(filters);

  const distributionMetric = filters.distributionMetric === "images" ? "images" : "targets";
  const distributionMetricLabel = distributionMetric === "images" ? "图片" : "目标";

  // Fetch matching stats from backend when filters change
  useEffect(() => {
    const actualClasses = filters.classes.filter(c => c && c !== "全部");
    const attrKeyFilter = filters.attrKeys || [];
    const attrPairFilter = filters.attrPairs || [];
    previewDatasetFromBackend({
      batchIds: [],
      filters: {
        scene: filters.scene && filters.scene !== "全部" ? [filters.scene] : [],
        className: actualClasses,
        uploaderOrg: filters.org && filters.org !== "全部" ? [filters.org] : [],
        light: filters.light && filters.light !== "全部" ? [filters.light] : [],
        weather: filters.weather && filters.weather !== "全部" ? [filters.weather] : [],
        payloadType: filters.payloadType && filters.payloadType !== "全部" ? [filters.payloadType] : [],
        attrKeys: attrKeyFilter,
        attrPairs: attrPairFilter,
      },
      selectedClasses: selectedClasses.length ? selectedClasses : [],
      splitConfig: DEFAULT_SPLIT,
      splitEnabled: false,
      distributionMetric: distributionMetric,
    }).then((data) => {
      setMatchingStats({
        totalImages: data.imageCount || 0,
        totalTargets: data.objectCount || 0,
      });
      setDistributionPreview({ ...data, targetCount: data.objectCount || 0 });
    }).catch(() => {
      setMatchingStats({ totalImages: 0, totalTargets: 0 });
      setDistributionPreview(null);
    });
  }, [filters, selectedClasses.join("\u0001"), distributionMetric]);
  const attrPairOptions = useMemo(() => {
    const keys = selectedAttrKeys.length ? selectedAttrKeys : [];
    const rows = new Map();
    optionAssets.forEach((asset) => {
      keys.forEach((key) => {
        const value = attributeDistributionValue(asset.attrs || {}, key);
        const pairKey = makeAttrPairKey(key, value);
        if (!rows.has(pairKey)) rows.set(pairKey, { key, value, label: `${attributeLabel(key)}：${value}` });
      });
    });
    return [...rows.values()].sort((a, b) => attributeLabel(a.key).localeCompare(attributeLabel(b.key), "zh-CN") || a.value.localeCompare(b.value, "zh-CN"));
  }, [attrKeys, optionAssets, selectedAttrKeys.join("\u0001")]);
  const attrPairOptionKeys = attrPairOptions.map((item) => item.key ? makeAttrPairKey(item.key, item.value) : "");
  const attrPairLabelByKey = new Map(attrPairOptions.map((item) => [makeAttrPairKey(item.key, item.value), item.label]));
  const distributionAttrKeys = uniqueBusinessAttributeKeys([
    ...["环境", "载荷类型", "天气", "光照", "传感器型号"].filter((key) => filteredAttrKeys.includes(key) || attrKeys.includes(key)),
    ...filteredAttrKeys,
    ...attrKeys,
  ]);
  useEffect(() => {
    if (onLoadAssets) onLoadAssets(assetPage);
  }, [assetPage, onLoadAssets]);
  useEffect(() => {
    const validClasses = classFilterValues(filters).filter((name) => allClasses.includes(name));
    const validAttrKeys = attrKeyFilterValues(filters).filter((key) => attrKeys.includes(key));
    const validPairKeys = attrPairFilterValues(filters).filter((pair) => {
      const { key } = parseAttrPairKey(pair);
      return attrKeys.includes(key) && validAttrKeys.includes(key);
    });
    if (
      validClasses.length !== classFilterValues(filters).length ||
      validAttrKeys.length !== attrKeyFilterValues(filters).length ||
      validPairKeys.length !== attrPairFilterValues(filters).length ||
      filters.class !== "全部" ||
      filters.attrKey !== "全部" ||
      filters.attrValue !== "全部"
    ) {
      setFilters((current) => ({
        ...current,
        class: "全部",
        classes: validClasses,
        attrKey: "全部",
        attrKeys: validAttrKeys,
        attrValue: "全部",
        attrPairs: validPairKeys,
      }));
    }
  }, [allClasses.join("\u0001"), attrKeys.join("\u0001"), filters, setFilters]);
  const distributionClasses = selectedClasses.length ? selectedClasses : (filteredClasses.length ? filteredClasses : allClasses);
  const distributionKeys = selectedAttrKeys.length
    ? selectedAttrKeys.filter((key) => distributionAttrKeys.includes(key))
    : [];
  const analysisKeys = distributionKeys.slice(0, 2);
  const rankingKeys = distributionKeys.length > 2 ? distributionKeys : analysisKeys;
  const distributionMode = analysisKeys.length === 0 ? "class" : analysisKeys.length === 1 ? "single" : "matrix";
  const selectedPairGroups = useMemo(() => attributePairGroups(selectedAttrPairs), [selectedAttrPairs.join("\u0001")]);
  const classAttributeDistribution = useMemo(() => {
    // Use backend preview data for simple class mode when available
    if (distributionMode === "class" && distributionPreview?.classDistribution?.length) {
      const classDist = distributionPreview.classDistribution;
      const totalMetric = distributionMetric === "images"
        ? (distributionPreview.imageCount || 0)
        : (distributionPreview.objectCount || 0);
      const rows = classDist.map((item) => {
        const imgCount = item.imageCount || 0;
        const tgtCount = item.value || 0;
        const metricCount = distributionMetric === "targets" ? tgtCount : imgCount;
        const totalImages = distributionPreview.imageCount || 0;
        const totalTargets = distributionPreview.objectCount || 0;
        const percent = distributionMetric === "targets"
          ? (totalTargets ? (tgtCount / totalTargets) * 100 : 0)
          : (totalImages ? (imgCount / totalImages) * 100 : 0);
        return {
          className: item.name,
          attrValues: [],
          attrKey: "",
          value: "",
          imageCount: imgCount,
          targetCount: tgtCount,
          metricCount,
          percent,
          assetIds: distributionPreview.assetIds || [],
          batchNames: [],
        };
      });
      return { rows, matrix: null, stacks: [], totalTargets: distributionPreview.objectCount || 0, totalImages: distributionPreview.imageCount || 0, totalMetric };
    }

    const records = [];
    const buckets = new Map();
    let totalTargets = 0;
    const totalImageIds = new Set();

    if (!distributionClasses.length) {
      return {
        rows: [],
        matrix: null,
        stacks: [],
        totalTargets: 0,
        totalImages: 0,
        totalMetric: 0,
      };
    }

    assetItems.forEach((asset) => {
      if (!assetMatchesAttributePairGroups(asset, selectedPairGroups)) return;
      const valueByKey = distributionKeys.reduce((acc, key) => {
        acc[key] = attributeDistributionValue(asset.attrs || {}, key);
        return acc;
      }, {});
      distributionClasses.forEach((className) => {
        const matchedBoxes = (asset.boxes || []).filter((box) => boxMatchesAnyClass(box, [className]));
        if (!matchedBoxes.length) return;
        const targetCount = matchedBoxes.length;
        records.push({ asset, assetId: asset.id, batchName: asset.batchName, className, targetCount, valueByKey });
        totalTargets += targetCount;
        totalImageIds.add(asset.id);
      });
    });

    function addBucket(bucketKey, seed, record) {
      if (!buckets.has(bucketKey)) {
        buckets.set(bucketKey, { ...seed, imageIds: new Set(), targetCount: 0, batchNames: new Set() });
      }
      const row = buckets.get(bucketKey);
      row.imageIds.add(record.assetId);
      row.targetCount += record.targetCount;
      if (record.batchName) row.batchNames.add(record.batchName);
    }

    const bucketKeys = rankingKeys.length ? rankingKeys : [];
    records.forEach((record) => {
      const attrValues = bucketKeys.map((key) => ({ key, value: record.valueByKey[key] || MISSING_ATTRIBUTE_VALUE }));
      const bucketKey = [record.className, ...attrValues.map((item) => `${item.key}:${item.value}`)].join("\u0001");
      addBucket(bucketKey, { className: record.className, attrValues }, record);
    });

    const rows = [...buckets.values()].map((row) => {
      const imageCount = row.imageIds.size;
      return {
        className: row.className,
        attrValues: row.attrValues || [],
        attrKey: row.attrValues?.[0]?.key || "",
        value: row.attrValues?.[0]?.value || "",
        imageCount,
        targetCount: row.targetCount,
        metricCount: distributionMetric === "images" ? imageCount : row.targetCount,
        assetIds: [...row.imageIds],
        batchNames: [...row.batchNames],
      };
    });
    const totalMetric = rows.reduce((sum, row) => sum + row.metricCount, 0);
    rows.forEach((row) => { row.percent = totalMetric ? (row.metricCount / totalMetric) * 100 : 0; });
    rows.sort((a, b) => b.metricCount - a.metricCount || b.targetCount - a.targetCount || a.className.localeCompare(b.className, "zh-CN"));

    function summarizeCell(recordsForCell, rowValue = "", colValue = "") {
      const imageIds = new Set(recordsForCell.map((record) => record.assetId));
      const targetCount = recordsForCell.reduce((sum, record) => sum + record.targetCount, 0);
      const imageCount = imageIds.size;
      const metricCount = distributionMetric === "images" ? imageCount : targetCount;
      return { rowValue, colValue, imageCount, targetCount, metricCount, assetIds: [...imageIds] };
    }

    let matrix = null;
    const stacks = [];
    if (analysisKeys.length >= 2) {
      const [rowKey, colKey] = analysisKeys;
      const rowTotals = new Map();
      const colTotals = new Map();
      const cellRecords = new Map();
      records.forEach((record) => {
        const rowValue = record.valueByKey[rowKey] || MISSING_ATTRIBUTE_VALUE;
        const colValue = record.valueByKey[colKey] || MISSING_ATTRIBUTE_VALUE;
        rowTotals.set(rowValue, (rowTotals.get(rowValue) || 0) + record.targetCount);
        colTotals.set(colValue, (colTotals.get(colValue) || 0) + record.targetCount);
        const cellKey = `${rowValue}\u0001${colValue}`;
        if (!cellRecords.has(cellKey)) cellRecords.set(cellKey, []);
        cellRecords.get(cellKey).push(record);
      });
      const rowValues = [...rowTotals.keys()].sort((a, b) => (rowTotals.get(b) || 0) - (rowTotals.get(a) || 0) || a.localeCompare(b, "zh-CN"));
      const colValues = [...colTotals.keys()].sort((a, b) => (colTotals.get(b) || 0) - (colTotals.get(a) || 0) || a.localeCompare(b, "zh-CN"));
      const matrixTotal = records.reduce((sum, record) => sum + (distributionMetric === "images" ? 1 : record.targetCount), 0);
      matrix = {
        rowKey,
        colKey,
        rowValues,
        colValues,
        rows: rowValues.map((rowValue) => ({
          value: rowValue,
          cells: colValues.map((colValue) => summarizeCell(cellRecords.get(`${rowValue}\u0001${colValue}`) || [], rowValue, colValue)),
        })),
        totalMetric: Math.max(matrixTotal, 1),
      };

      function buildStack(primaryKey, secondaryKey) {
        const groupRecords = new Map();
        records.forEach((record) => {
          const primaryValue = record.valueByKey[primaryKey] || MISSING_ATTRIBUTE_VALUE;
          const secondaryValue = record.valueByKey[secondaryKey] || MISSING_ATTRIBUTE_VALUE;
          if (!groupRecords.has(primaryValue)) groupRecords.set(primaryValue, new Map());
          const segments = groupRecords.get(primaryValue);
          if (!segments.has(secondaryValue)) segments.set(secondaryValue, []);
          segments.get(secondaryValue).push(record);
        });
        const rows = [...groupRecords.entries()].map(([value, segments]) => {
          const segmentRows = [...segments.entries()].map(([segmentValue, segmentRecords], index) => ({
            value: segmentValue,
            color: ASSET_CHART_COLORS[index % ASSET_CHART_COLORS.length],
            ...summarizeCell(segmentRecords),
          }));
          const total = segmentRows.reduce((sum, segment) => sum + segment.metricCount, 0);
          return { value, total, segments: segmentRows.sort((a, b) => b.metricCount - a.metricCount || a.value.localeCompare(b.value, "zh-CN")) };
        }).sort((a, b) => b.total - a.total || a.value.localeCompare(b.value, "zh-CN"));
        return { primaryKey, secondaryKey, rows };
      }
      stacks.push(buildStack(rowKey, colKey), buildStack(colKey, rowKey));
    }

    return { rows, matrix, stacks, totalTargets, totalImages: totalImageIds.size, totalMetric };
  }, [assets, distributionClasses.join("\u0001"), distributionKeys.join("\u0001"), distributionMetric, selectedAttrPairs.join("\u0001"), distributionPreview]);
  const distributionChartRows = classAttributeDistribution.rows.slice(0, 24);
  const maxDistributionMetricCount = Math.max(...distributionChartRows.map((row) => row.metricCount), 1);
  const distributionPreviewAssets = useMemo(() => {
    if (!distributionPreview?.assetIds?.length) return [];
    const idSet = new Set(distributionPreview.assetIds);
    return optionAssets.filter((asset) => idSet.has(asset.id));
  }, [distributionPreview, optionAssets]);

  return (
    <div className="assets-page">
      <div className="kpi-grid assets-kpis">
        <KpiCard icon={ImageIcon} label="可训练样本" value={stats?.totalImages || 0} tone="blue" />
        <KpiCard icon={ShieldCheck} label="待复核样本" value={stats?.qualityCounts?.warning || 0} tone="purple" />
        <KpiCard icon={AlertTriangle} label="困难样本" value={stats?.qualityCounts?.fail || 0} tone="amber" />
        <KpiCard icon={Cuboid} label="可用于导出" value={Math.max((stats?.totalImages || 0) - (stats?.qualityCounts?.fail || 0), 0)} tone="green" />
      </div>

      <div className="asset-control-panel">
        <div className="search-input assets-search">
          <Search size={15} />
          <input placeholder="搜索文件名、ID、批次、上传单位、类别、属性" value={filters.query} onChange={(event) => setFilters((current) => ({ ...current, query: event.target.value }))} />
        </div>
        <div className="asset-filter-grid">
          <div className="filter-item">
            <label>上传单位</label>
            <select value={filters.org} onChange={(event) => setFilters((current) => ({ ...current, org: event.target.value }))}>
              <option key="all">全部</option>{orgNames.map((org, i) => <option key={`org-${i}`}>{org}</option>)}
            </select>
          </div>
          <div className="filter-item">
            <label>批次</label>
            <select value={filters.batch} onChange={(event) => setFilters((current) => ({ ...current, batch: event.target.value }))}>
              <option key="all">全部</option>{batchNames.map((batch, i) => <option key={`batch-${i}`}>{batch}</option>)}
            </select>
          </div>
          <MultiSelectDropdown
            label="类别"
            options={allClasses}
            value={selectedClasses}
            onChange={(next) => setFilters((current) => ({ ...current, class: "全部", classes: next }))}
          />
          <MultiSelectDropdown
            label="属性字段"
            options={attrKeys}
            value={selectedAttrKeys}
            getOptionLabel={attributeLabel}
            onChange={(next) => setFilters((current) => {
              const nextSet = new Set(next);
              const attrPairs = attrPairFilterValues(current).filter((pair) => {
                const { key } = parseAttrPairKey(pair);
                return next.length > 0 && nextSet.has(key);
              });
              return { ...current, attrKey: "全部", attrKeys: next, attrValue: "全部", attrPairs };
            })}
            emptyLabel="不选择"
          />
          <div className="filter-item asset-metric-filter">
            <label>统计口径</label>
            <div className="asset-metric-toggle" role="group" aria-label="统计口径">
              <button
                className={distributionMetric === "targets" ? "active" : ""}
                type="button"
                onClick={() => setFilters((current) => ({ ...current, distributionMetric: "targets" }))}
              >
                按目标数
              </button>
              <button
                className={distributionMetric === "images" ? "active" : ""}
                type="button"
                onClick={() => setFilters((current) => ({ ...current, distributionMetric: "images" }))}
              >
                按图片数
              </button>
            </div>
          </div>
          <MultiSelectDropdown
            label="属性值筛选"
            options={attrPairOptionKeys}
            value={selectedAttrPairs}
            getOptionLabel={(pair) => attrPairLabelByKey.get(pair) || pair}
            onChange={(next) => setFilters((current) => ({ ...current, attrValue: "全部", attrPairs: next }))}
            disabled={!attrPairOptionKeys.length}
            emptyLabel="不选择"
          />
        </div>
      </div>

      <div className="panel asset-distribution-panel">
        <div className="asset-distribution-titlebar">
          <h2>类别属性分布</h2>
          <div className="distribution-context">
            <span>类别：{selectedClasses.length ? `${selectedClasses.length} 项` : "全部"}</span>
            <span>维度：{analysisKeys.length ? analysisKeys.map(attributeLabel).join(" × ") : "类别整体"}</span>
            <span>口径：按{distributionMetricLabel}数</span>
            {selectedAttrPairs.length ? <span>属性值筛选：{selectedAttrPairs.length} 项</span> : null}
          </div>
        </div>
        <div className="panel-body asset-distribution-body">
          <div className="asset-distribution-summary">
            <div>
              <span>匹配图片</span>
              <strong>{matchingStats.totalImages.toLocaleString("zh-CN")}</strong>
            </div>
            <div>
              <span>匹配目标</span>
              <strong>{matchingStats.totalTargets.toLocaleString("zh-CN")}</strong>
            </div>
            <div>
              <span>统计口径</span>
              <strong>按{distributionMetricLabel}数</strong>
            </div>
            <div>
              <span>分析维度</span>
              <strong>{analysisKeys.length ? `${analysisKeys.length} 个字段` : "类别"}</strong>
            </div>
            <div>
              <span>分布项</span>
              <strong>{classAttributeDistribution.rows.length.toLocaleString("zh-CN")}</strong>
            </div>
          </div>
          <div className="asset-distribution-workbench">
            {distributionMode !== "matrix" ? (
              <div className="asset-distribution-chart-wrap">
                <div className="asset-distribution-chart-head">
                  <span>{distributionMode === "single" ? `${attributeLabel(analysisKeys[0])} 分布` : "类别分布"}</span>
                  <span>图片</span>
                  <span>目标</span>
                  <span>占比</span>
                  <span>操作</span>
                </div>
                <div className="asset-distribution-chart-list">
                  {distributionChartRows.map((row, index) => {
                    const color = ASSET_CHART_COLORS[index % ASSET_CHART_COLORS.length];
                    const width = Math.max((row.metricCount / maxDistributionMetricCount) * 100, 3);
                    const comboLabel = row.attrValues.length
                      ? row.attrValues.map((item) => `${attributeLabel(item.key)}：${item.value}`).join(" / ")
                      : "类别整体";
                    return (
                      <div className={`asset-distribution-chart-row ${distributionMode === "class" ? "class-only" : ""}`} key={`${row.className}-${comboLabel || "class"}`}>
                        <div className="distribution-chart-main">
                          <div className="distribution-chart-title">
                            <span className="distribution-class-dot" style={{ background: color }} />
                            <strong title={row.className}>{row.className}</strong>
                            {row.attrValues.length ? <b title={comboLabel}>{comboLabel}</b> : null}
                          </div>
                          <div className="distribution-chart-track">
                            <i style={{ width: `${width}%`, background: `linear-gradient(90deg, ${color}, #60a5fa)` }} />
                          </div>
                          <small title={row.batchNames.join("、")}>{row.batchNames.join("、") || "-"}</small>
                        </div>
                        <div className="distribution-chart-number">{row.imageCount.toLocaleString("zh-CN")}</div>
                        <div className="distribution-chart-number strong">{row.targetCount.toLocaleString("zh-CN")}</div>
                        <div className="distribution-chart-percent">{row.percent.toFixed(1)}%</div>
                        <div className="distribution-chart-action">
                          <button className="link-button" type="button" onClick={() => setDistributionPreview({ ...row, comboLabel })}>查看数据</button>
                        </div>
                      </div>
                    );
                  })}
                </div>
                {!classAttributeDistribution.rows.length && (
                  <div className="empty-state compact"><Database size={28} /><p>当前类别和属性字段暂无可统计数据。</p></div>
                )}
              </div>
            ) : (
              <>
                <div className="asset-matrix-card">
                  <div className="asset-analysis-card-head">
                    <strong>交叉矩阵</strong>
                    <span>{attributeLabel(classAttributeDistribution.matrix.rowKey)} × {attributeLabel(classAttributeDistribution.matrix.colKey)}</span>
                  </div>
                  <div className="asset-matrix-scroll">
                    <table className="asset-cross-matrix">
                      <thead>
                        <tr>
                          <th>{attributeLabel(classAttributeDistribution.matrix.rowKey)} / {attributeLabel(classAttributeDistribution.matrix.colKey)}</th>
                          {classAttributeDistribution.matrix.colValues.map((value) => <th key={value}>{value}</th>)}
                        </tr>
                      </thead>
                      <tbody>
                        {classAttributeDistribution.matrix.rows.map((row) => (
                          <tr key={row.value}>
                            <th>{row.value}</th>
                            {row.cells.map((cell) => {
                              const percent = cell.metricCount / classAttributeDistribution.matrix.totalMetric * 100;
                              const cellClass = cell.metricCount === 0 ? "empty" : percent < 5 ? "low" : "";
                              return (
                                <td className={cellClass} key={`${row.value}-${cell.colValue}`}>
                                  <strong>{cell.metricCount.toLocaleString("zh-CN")}</strong>
                                  <span>{formatPercent(cell.metricCount, classAttributeDistribution.matrix.totalMetric)}</span>
                                </td>
                              );
                            })}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
                <div className="asset-stack-grid">
                  {classAttributeDistribution.stacks.map((stack) => (
                    <div className="asset-stack-card" key={`${stack.primaryKey}-${stack.secondaryKey}`}>
                      <div className="asset-analysis-card-head">
                        <strong>按{attributeLabel(stack.primaryKey)}看{attributeLabel(stack.secondaryKey)}分布</strong>
                        <span>{distributionMetricLabel}数</span>
                      </div>
                      <div className="asset-stack-list">
                        {stack.rows.slice(0, 8).map((row) => (
                          <div className="asset-stack-row" key={row.value}>
                            <div className="asset-stack-row-head">
                              <span>{row.value}</span>
                              <strong>{row.total.toLocaleString("zh-CN")}</strong>
                            </div>
                            <div className="asset-stack-track">
                              {row.segments.map((segment) => (
                                <i
                                  key={segment.value}
                                  style={{ width: `${row.total ? Math.max((segment.metricCount / row.total) * 100, 4) : 0}%`, background: segment.color }}
                                  title={`${segment.value}：${segment.metricCount.toLocaleString("zh-CN")}`}
                                />
                              ))}
                            </div>
                            <small>{row.segments.slice(0, 5).map((segment) => `${segment.value} ${formatPercent(segment.metricCount, row.total)}`).join("，")}</small>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}

            {distributionKeys.length > 2 && (
              <div className="asset-combo-note">
                前 2 个属性字段用于交叉矩阵，其余字段进入组合排行；选择具体属性值后会作为过滤条件。
              </div>
            )}

            {distributionMode === "matrix" && (
              <div className="asset-combo-rank-card">
                <div className="asset-analysis-card-head">
                  <strong>组合排行</strong>
                  <span>{classAttributeDistribution.rows.length.toLocaleString("zh-CN")} 项</span>
                </div>
                <div className="asset-distribution-table-wrap">
                  <table className="data-table asset-distribution-table">
                    <thead>
                      <tr>
                        <th>类别</th>
                        <th>属性组合</th>
                        <th>图片</th>
                        <th>目标</th>
                        <th>占比</th>
                        <th>涉及批次</th>
                        <th>操作</th>
                      </tr>
                    </thead>
                    <tbody>
                      {classAttributeDistribution.rows.slice(0, 80).map((row) => {
                        const comboLabel = row.attrValues.length
                          ? row.attrValues.map((item) => `${attributeLabel(item.key)}：${item.value}`).join(" / ")
                          : "类别整体";
                        return (
                          <tr key={`${row.className}-${comboLabel}`}>
                            <td><strong>{row.className}</strong></td>
                            <td><span className="table-main-text" title={comboLabel}>{comboLabel}</span></td>
                            <td>{row.imageCount.toLocaleString("zh-CN")}</td>
                            <td>{row.targetCount.toLocaleString("zh-CN")}</td>
                            <td>
                              <div className="distribution-ratio-cell">
                                <span>{row.percent.toFixed(1)}%</span>
                                <i style={{ width: `${Math.max(row.percent, row.metricCount ? 3 : 0)}%` }} />
                              </div>
                            </td>
                            <td><span className="table-muted-text" title={row.batchNames.join("、")}>{row.batchNames.join("、") || "-"}</span></td>
                            <td><button className="link-button" type="button" onClick={() => setDistributionPreview({ ...row, comboLabel })}>查看数据</button></td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                  {!classAttributeDistribution.rows.length && (
                    <div className="empty-state compact"><Database size={28} /><p>当前筛选下暂无分布数据。</p></div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="panel">
        <div className="panel-header">
          <div><h2>图像资产列表</h2></div>
        </div>
        <div className="panel-body no-padding">
          <div className="table-wrap assets-table-wrap">
            <table className="data-table assets-table">
              <thead>
                <tr>
                  <th className="thumb-col">缩略图</th>
                  <th>文件名 / ID</th>
                  <th>来源</th>
                  <th>类别 / 对象</th>
                  <th>环境属性</th>
                  <th>质检状态</th>
                  <th className="action-col">操作</th>
                </tr>
              </thead>
              <tbody>
                {assetItems.map((asset) => {
                  const classList = [...new Set((asset.boxes || []).map((box) => box.label))];
                  const environment = sceneFromAttrs(asset.attrs || {}) || "-";
                  const light = valueFromAttrs(asset.attrs, ["光照", "light", "time_of_day"], "-");
                  const reviewLabel = asset.reviewStatus === "batch_review_passed"
                    ? asset.reviewFixRequired ? "需手动修改" : asset.sampled ? "已抽检通过" : "批次抽检通过"
                    : "未记录人工质检";
                  return (
                    <tr key={asset.id} onClick={() => openAssetDetail(asset.id)}>
                      <td>
                        <div className="asset-thumb">
                          {asset.imageUrl ? <img src={asset.imageUrl} alt="" loading="lazy" /> : <Database size={18} />}
                        </div>
                      </td>
                      <td className="asset-name-cell"><strong title={asset.fileName}>{asset.fileName}</strong><small>{asset.id}</small></td>
                      <td><strong className="table-main-text">{asset.batchName}</strong><small>{asset.uploaderOrg}</small><small>{reviewLabel}</small></td>
                      <td><span className="class-list-text" title={classList.join("、")}>{classList.join("、") || "-"}</span><small>{(asset.boxes || []).length} 个对象</small></td>
                      <td>
                        <div className="asset-attr-pills">
                          <span title={`环境：${environment}`}>环境：{environment}</span>
                          <span title={`光照：${light}`}>光照：{light}</span>
                        </div>
                      </td>
                      <td><StatusTag status={asset.quality} /></td>
                      <td className="action-col"><button className="link-button" type="button" onClick={(event) => { event.stopPropagation(); openAssetDetail(asset.id); }}>查看详情</button></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="pagination-bar">
            <span className="pagination-info">第 {assetPage} 页，每页 {assets?.pageSize || 20} 条，共 {assets?.total || 0} 条</span>
            <button className="pagination-btn" disabled={assetPage <= 1} onClick={() => setAssetPage((p) => Math.max(1, p - 1))}>上一页</button>
            <input
              type="number"
              className="pagination-input"
              value={assetPage}
              min={1}
              max={assets?.total ? Math.ceil(assets.total / (assets.pageSize || 20)) : 1}
              onChange={(e) => {
                const val = parseInt(e.target.value, 10);
                if (!isNaN(val) && val >= 1) setAssetPage(val);
              }}
            />
            <button className="pagination-btn" disabled={!assets?.hasMore} onClick={() => setAssetPage((p) => p + 1)}>下一页</button>
          </div>
          {assetItems.length === 0 && (
            <div className="empty-state"><Database size={40} /><p>暂无数据资产</p></div>
          )}
        </div>
      </div>

      {distributionPreview && (
        <div className="asset-preview-backdrop" role="presentation">
          <div className="asset-preview-modal" role="dialog" aria-modal="true" aria-label="分布数据预览">
            <div className="asset-preview-modal-head">
              <div>
                <span>{distributionPreview.className}</span>
                <h2>{distributionPreview.comboLabel}</h2>
              </div>
              <button className="icon-button" type="button" aria-label="关闭" onClick={() => setDistributionPreview(null)}><X size={16} /></button>
            </div>
            <div className="asset-preview-summary">
              <span>图片 {(distributionPreview.imageCount || 0).toLocaleString("zh-CN")}</span>
              <span>目标 {(distributionPreview.targetCount || 0).toLocaleString("zh-CN")}</span>
            </div>
            <div className="asset-preview-grid">
              {distributionPreviewAssets.map((asset) => (
                <button
                  className="asset-preview-card"
                  type="button"
                  key={asset.id}
                  onClick={() => {
                    setDistributionPreview(null);
                    openAssetDetail(asset.id);
                  }}
                >
                  <span className="asset-preview-image">
                    {asset.imageUrl ? <img src={asset.imageUrl} alt="" loading="lazy" /> : <Database size={18} />}
                  </span>
                  <strong title={asset.fileName}>{asset.fileName}</strong>
                  <small>{asset.batchName}</small>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      <AssetDetailDrawer
        asset={selectedAsset}
        open={drawerOpen}
        editing={editing}
        draft={draft}
        setDraft={setDraft}
        startEdit={startEdit}
        saveEdit={saveEdit}
        cancelEdit={cancelEdit}
        deleteAsset={deleteAsset}
        onClose={closeAssetDetail}
        canEditAsset={canEditAsset}
        canDeleteAsset={canDeleteAsset}
      />
    </div>
  );
}
