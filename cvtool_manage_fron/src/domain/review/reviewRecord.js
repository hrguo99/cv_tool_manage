import { nowText } from "../../utils/parser.js";

export function buildReviewRecord({ batch, relatedAssets, status, sampleAssets, reviewer, reviewerRole, extra = {} }) {
  const decisions = batch.reviewDecisions || {};
  const sampleIds = new Set(sampleAssets.map((asset) => asset.id));
  const passCount = sampleAssets.filter((asset) => decisions[asset.id] === "pass").length;
  const failCount = sampleAssets.filter((asset) => decisions[asset.id] === "fail").length;
  const reviewedCount = passCount + failCount;
  const passRate = sampleAssets.length ? Math.round((passCount / sampleAssets.length) * 1000) / 10 : 0;
  const issueMessages = relatedAssets
    .flatMap((asset) => (asset.issues || []).map((issue) => `${asset.fileName}: ${issue.message}`))
    .slice(0, 8);

  return {
    id: `QC-${Date.now().toString(36).toUpperCase()}`,
    batchId: batch.id,
    batchName: batch.name,
    uploaderOrg: batch.uploaderOrg,
    sourceType: batch.sourceType,
    imageCount: relatedAssets.length,
    objectCount: relatedAssets.reduce((sum, asset) => sum + (asset.boxes || []).length, 0),
    sampleCount: sampleAssets.length,
    reviewedCount,
    passCount,
    failCount,
    passRate,
    sampleAssetIds: sampleAssets.map((asset) => asset.id),
    sampleFiles: sampleAssets.map((asset) => asset.fileName),
    sampleDecisions: Object.fromEntries(Object.entries(decisions).filter(([assetId]) => sampleIds.has(assetId))),
    reviewer: reviewer || "未登录用户",
    reviewerRole: reviewerRole || "",
    status,
    issueMessages,
    reviewedAt: nowText(),
    ...extra,
  };
}
