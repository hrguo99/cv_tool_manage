/**
 * Batch utility functions
 * Extracted from App.jsx to reduce code duplication and improve maintainability.
 */

function stripLegacyTaskFields(row = {}) {
  const { taskId, taskName, projectId, projectName, ...rest } = row;
  return rest;
}

export function isBuiltInDemoBatch(batch = {}) {
  const id = `${batch.id || ""}`;
  const name = `${batch.name || ""}`;
  const sourceType = `${batch.sourceType || ""}`;
  return (
    id.startsWith("B-DEMO") ||
    id === "IMP_VEHICLE_DESC_005" ||
    name.startsWith("demo_") ||
    name === "descriptions_5_sample_match" ||
    name === "test_zip_fixed_demo" ||
    sourceType.includes("示例") ||
    sourceType.includes("演示") ||
    sourceType.includes("描述样本匹配")
  );
}

export function isBuiltInDemoAsset(asset = {}) {
  const id = `${asset.id || ""}`;
  const imageUrl = `${asset.imageUrl || ""}`;
  return (
    id.startsWith("IMG-DEMO") ||
    id.startsWith("VEH-DEMO") ||
    imageUrl.startsWith("/vehicle-demo/") ||
    isBuiltInDemoBatch({ id: asset.batchId, name: asset.batchName, sourceType: asset.sourceType })
  );
}

export function isBuiltInDemoVersion(version = {}) {
  const text = JSON.stringify(version).toLowerCase();
  return [
    "b-demo",
    "img-demo",
    "veh-demo",
    "imp_vehicle_desc_005",
    "descriptions_5_sample_match",
    "test_batch_low_quality",
    "test_zip_fixed_demo",
    "mock-low-quality",
  ].some((keyword) => text.includes(keyword));
}

export function realBatches(rows = []) {
  return rows.filter((batch) => !isBuiltInDemoBatch(batch)).map(stripLegacyTaskFields);
}

export function realAssets(rows = []) {
  return rows.filter((asset) => !isBuiltInDemoAsset(asset)).map(stripLegacyTaskFields);
}

export function realDatasetVersions(rows = []) {
  return rows.filter((version) => version?.id && !isBuiltInDemoVersion(version));
}

export function uniqueBatchName(baseName, existingNames = new Set(), seed = "") {
  const cleanBase = `${baseName || "batch"}`.trim() || "batch";
  if (!existingNames.has(cleanBase)) return cleanBase;

  const cleanSeed = `${seed || ""}`.replace(/[^A-Za-z0-9_-]/g, "").slice(-6);
  let index = 2;
  let candidate = cleanSeed ? `${cleanBase}_${cleanSeed}` : `${cleanBase}_${index}`;
  while (existingNames.has(candidate)) {
    candidate = `${cleanBase}_${index}`;
    index += 1;
  }
  return candidate;
}

export function normalizeBatchNameCollisions(batchRows = [], assetRows = []) {
  const usedNames = new Set();
  const renamedById = new Map();
  const batches = batchRows.map((batch) => {
    const nextName = uniqueBatchName(batch.name, usedNames, batch.id);
    usedNames.add(nextName);
    if (nextName !== batch.name) renamedById.set(batch.id, nextName);
    return nextName === batch.name ? batch : { ...batch, name: nextName };
  });

  if (!renamedById.size) return { batches, assets: assetRows };
  return {
    batches,
    assets: assetRows.map((asset) => (
      renamedById.has(asset.batchId) ? { ...asset, batchName: renamedById.get(asset.batchId) } : asset
    )),
  };
}