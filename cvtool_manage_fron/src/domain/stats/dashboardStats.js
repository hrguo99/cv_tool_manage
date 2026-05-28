import { sceneFromAttrs } from "../../utils/parser.js";

function validDate(value) {
  const date = value instanceof Date ? value : new Date(value || Date.now());
  return Number.isNaN(date.getTime()) ? new Date() : date;
}

export function localDayKey(value) {
  const date = validDate(value);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

export function localShortDay(value) {
  const date = validDate(value);
  return `${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

export function getAssetScene(asset = {}) {
  return sceneFromAttrs(asset.attrs || {});
}

export function computeStats(assets, batches, manifest, classOverrides = []) {
  // Handle backend response format (PageResponse with items array and total)
  const assetArray = assets?.items ?? (Array.isArray(assets) ? assets : []);
  const totalImages = (assets && typeof assets === 'object' && 'total' in assets) ? assets.total : assetArray.length;
  const countMap = (items, getName) => {
    const map = new Map();
    items.forEach((item) => {
      const name = getName(item) || "未填写";
      map.set(name, (map.get(name) || 0) + 1);
    });
    return Array.from(map.entries()).map(([name, value]) => ({ name, value }));
  };
  const classMap = new Map();
  assetArray.forEach((asset) => {
    (asset.boxes || []).forEach((box) => {
      classMap.set(box.label, (classMap.get(box.label) || 0) + 1);
    });
  });
  const qualityCounts = assetArray.reduce((acc, asset) => {
    acc[asset.quality] = (acc[asset.quality] || 0) + 1;
    return acc;
  }, { pass: 0, warning: 0, fail: 0 });
  const totalObjects = assetArray.reduce((sum, asset) => sum + (asset.boxes?.length || 0), 0);
  const classStats = classOverrides?.length
    ? classOverrides.map((item, index) => ({ id: item.id ?? index, name: item.name, object_count: classMap.get(item.name) ?? item.object_count ?? 0 }))
    : manifest?.classes?.map((item) => ({ id: item.id, name: item.name, object_count: item.object_count }))
      || Array.from(classMap.entries()).map(([name, value], id) => ({ id, name, object_count: value }));
  const passRate = totalImages ? Math.round((qualityCounts.pass / totalImages) * 1000) / 10 : 0;
  const orgs = [...new Set(assetArray.map((asset) => asset.uploaderOrg).filter(Boolean))];
  const scenes = [...new Set(assetArray.map((asset) => getAssetScene(asset)).filter(Boolean))];

  return {
    totalImages,
    totalObjects,
    fullImages: manifest?.full_counts?.images ?? totalImages,
    fullLabels: manifest?.full_counts?.yolo_labels ?? totalImages,
    fullObjects: manifest?.full_counts?.yolo_objects ?? totalObjects,
    descriptionJson: manifest?.full_counts?.description_json ?? 0,
    emptyLabelFiles: manifest?.full_counts?.empty_label_files ?? 0,
    descriptionMatched: manifest?.sample_counts?.matched ?? assetArray.filter((asset) => asset.matchStatus === "matched").length,
    classStats,
    passRate,
    batchCount: (batches?.items ?? batches ?? []).length,
    orgs,
    scenes,
    qualityCounts,
    orgDistribution: countMap(assetArray, (asset) => asset.uploaderOrg),
    sceneDistribution: countMap(assetArray, (asset) => getAssetScene(asset)),
    classDistribution: classStats.map((item) => ({ name: item.name, value: item.object_count })),
    batches: batches?.items ?? batches ?? [],
  };
}
