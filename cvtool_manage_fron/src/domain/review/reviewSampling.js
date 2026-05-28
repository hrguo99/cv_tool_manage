export const DEFAULT_REVIEW_SAMPLE_PERCENT = 10;
export const REVIEW_SAMPLE_MIN = 1;

export function nextReviewAssetId(batch, currentAssetId, nextDecision) {
  const samples = batch.sampleAssets || [];
  if (!samples.length) return currentAssetId;
  const decisions = { ...(batch.reviewDecisions || {}), [currentAssetId]: nextDecision };
  const currentIndex = samples.findIndex((asset) => asset.id === currentAssetId);
  const afterCurrent = samples.slice(Math.max(currentIndex + 1, 0)).find((asset) => !decisions[asset.id]);
  if (afterCurrent) return afterCurrent.id;
  const beforeCurrent = samples.slice(0, Math.max(currentIndex, 0)).find((asset) => !decisions[asset.id]);
  if (beforeCurrent) return beforeCurrent.id;
  return null;
}

export function hasMoreReviewSamples(batch, currentAssetId, currentDecision) {
  const samples = batch.sampleAssets || [];
  if (!samples.length) return false;
  const decisions = { ...(batch.reviewDecisions || {}), [currentAssetId]: currentDecision };
  return samples.some((asset) => !decisions[asset.id]);
}