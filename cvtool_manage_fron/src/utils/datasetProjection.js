export function normalizeClassFilter(value) {
  if (Array.isArray(value)) return value.map((item) => `${item || ""}`.trim()).filter(Boolean);
  const text = `${value || ""}`.trim();
  return text ? [text] : [];
}

export function boxMatchesClass(box = {}, selectedClasses = []) {
  if (!selectedClasses.length) return true;
  const candidates = [box.label, box.className, box.class_name, box.classId, box.class_id].map((item) => `${item ?? ""}`);
  return selectedClasses.some((className) => candidates.includes(`${className}`));
}

export function assetClassNames(asset = {}) {
  return [...new Set((asset.boxes || []).map((box) => box.label || `class_${box.classId ?? box.class_id ?? 0}`).filter(Boolean))];
}

function annotationOriginalIndex(row = {}, fallbackIndex = 0) {
  const parsed = Number(row.bbox_index);
  return Number.isFinite(parsed) ? parsed : fallbackIndex;
}

export function projectAssetForClassFilter(asset = {}, classFilter = []) {
  const selectedClasses = normalizeClassFilter(classFilter);
  if (!selectedClasses.length) return asset;

  const retainedBoxes = [];
  const originalToProjectedIndex = new Map();
  (asset.boxes || []).forEach((box, index) => {
    if (!boxMatchesClass(box, selectedClasses)) return;
    originalToProjectedIndex.set(index, retainedBoxes.length);
    retainedBoxes.push(box);
  });

  const projectedAnnotations = (asset.descriptionAnnotations || [])
    .map((row, index) => ({ row, originalIndex: annotationOriginalIndex(row, index) }))
    .filter(({ row, originalIndex }) => originalToProjectedIndex.has(originalIndex) || boxMatchesClass({
      label: row.class_name,
      className: row.className,
      class_name: row.class_name,
      classId: row.class_id,
      class_id: row.class_id,
    }, selectedClasses))
    .map(({ row, originalIndex }, fallbackIndex) => ({
      ...row,
      bbox_index: originalToProjectedIndex.get(originalIndex) ?? fallbackIndex,
    }));

  return {
    ...asset,
    boxes: retainedBoxes,
    descriptionAnnotations: projectedAnnotations,
    descriptionObjectCount: projectedAnnotations.length,
    yoloObjectCount: retainedBoxes.length,
  };
}

export function projectAssetsForClassFilter(assets = [], classFilter = []) {
  const selectedClasses = normalizeClassFilter(classFilter);
  if (!selectedClasses.length) return assets;
  return assets
    .map((asset) => projectAssetForClassFilter(asset, selectedClasses))
    .filter((asset) => (asset.boxes || []).length > 0);
}
