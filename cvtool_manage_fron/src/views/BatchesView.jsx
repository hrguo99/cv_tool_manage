import React, { useMemo, useState } from "react";
import {
  AlertTriangle, Building2, CheckCircle2, Cuboid, Database, Download, Eye, EyeOff, FileArchive, FileJson, Files,
  FolderOpen, Image as ImageIcon, LogIn, Plus, Search, ShieldCheck, Tag, Trash2, UploadCloud, UserPlus, X, XCircle,
} from "lucide-react";
import {
  Bar, BarChart, CartesianGrid, Cell, Legend, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";
import { CLASS_COLORS, sceneFromAttrs, stripHiddenSourceFields, valueFromAttrs } from "../utils/parser.js";
import StatusTag from "../shared/ui/StatusTag.jsx";
import KpiCard from "../shared/ui/KpiCard.jsx";
import { ROLE_OPTIONS } from "../domain/auth/permissions.js";
import { localDayKey } from "../domain/stats/dashboardStats.js";
import { DEFAULT_REVIEW_SAMPLE_PERCENT, nextReviewAssetId, hasMoreReviewSamples } from "../domain/review/reviewSampling.js";
import {
  ReviewAttributeGroup,
  ReviewMetaItem,
  ReviewTargetAttr,
  displayReviewRowsFromObject,
  groupAttributeRows,
  reviewAnchorText,
  reviewTargetBoxFor,
  reviewTargetIndexValue,
  reviewTargetsFor,
} from "../features/manual-review/reviewAssetDisplay.jsx";

function BatchesView({
  batches,
  assets,
  pendingBatches = [],
  pendingAssets = [],
  reviewRecords = [],
  updatePendingReviewRatio,
  startReviewSampling,
  loadBatchPendingAssets,
  markReviewSample,
  approvePendingBatch,
  rejectPendingBatch,
  deleteBatch,
  canDeleteBatch,
  canReviewBatch,
}) {
  const [batchFilters, setBatchFilters] = useState({ unit: "全部", status: "全部", query: "" });
  const [activeReviewBatchId, setActiveReviewBatchId] = useState("");
  const [inspectAssetId, setInspectAssetId] = useState("");
  const unitNames = [...new Set([...batches, ...pendingBatches].map((batch) => batch.uploaderOrg).filter(Boolean))];
  const pendingRows = pendingBatches.map((batch) => {
    const pendingAssetItems = pendingAssets?.items ?? pendingAssets ?? [];
    const related = pendingAssetItems.filter((asset) => asset.batchId === batch.id);
    const sampleAssetIds = batch.reviewSampleAssetIds?.length ? batch.reviewSampleAssetIds : [];
    const sampleAssetIdSet = new Set(sampleAssetIds);
    // 抽检样本：通过 reviewSampleAssetIds 过滤
    const sampledAssets = sampleAssetIds.length ? related.filter((asset) => sampleAssetIdSet.has(asset.id)) : [];
    // 所有待质检资产（用于查看样本）
    const allReviewAssets = related;
    const decisions = batch.reviewDecisions || {};
    const reviewedCount = sampledAssets.filter((asset) => decisions[asset.id]).length;
    const reviewPassCount = sampledAssets.filter((asset) => decisions[asset.id] === "pass").length;
    const reviewFailCount = sampledAssets.filter((asset) => decisions[asset.id] === "fail").length;
    const reviewPassRate = sampledAssets.length ? Math.round((reviewPassCount / sampledAssets.length) * 1000) / 10 : 0;
    const reviewComplete = sampledAssets.length > 0 && reviewedCount === sampledAssets.length;
    const objectCount = batch.objectCount ?? 0;
    const passCount = batch.parsedPassCount ?? related.filter((asset) => asset.quality === "pass").length;
    const warningCount = batch.parsedWarningCount ?? related.filter((asset) => asset.quality === "warning").length;
    const failCount = batch.parsedFailCount ?? related.filter((asset) => asset.quality === "fail").length;
    return { ...batch, relatedAssets: related, imageCount: batch.imageCount ?? related.length, objectCount, passCount, warningCount, failCount, sampleAssets: allReviewAssets, decisions, reviewedCount, reviewPassCount, reviewFailCount, reviewPassRate, reviewComplete };
  });
  const listedBatches = [
    ...pendingBatches.map((batch) => ({ ...batch, listStatus: "未入库", listReview: batch.reviewSampleAssetIds?.length && Object.keys(batch.reviewDecisions || {}).length === batch.reviewSampleAssetIds.length ? "已质检" : "未质检", listPending: true })),
    ...batches.filter((batch) => !pendingBatches.some((pb) => pb.id === batch.id)).map((batch) => ({ ...batch, listStatus: "已入库", listReview: batch.reviewStatus === "已质检" || batch.reviewStatus === "已质检" ? "已质检" : "未质检", listPending: false })),
  ];
  const batchRows = listedBatches.map((batch) => {
    const rowAssets = batch.listPending ? (pendingAssets?.items ?? pendingAssets ?? []) : (assets?.items ?? assets ?? []);
    const related = rowAssets.filter((asset) => asset.batchId === batch.id);
    // Use backend values directly
    const imageCount = batch.imageCount ?? related.length;
    const objectCount = batch.objectCount ?? 0;
    const passCount = batch.parsedPassCount ?? related.filter((asset) => asset.quality === "pass").length;
    const warningCount = batch.parsedWarningCount ?? related.filter((asset) => asset.quality === "warning").length;
    const failCount = batch.parsedFailCount ?? related.filter((asset) => asset.quality === "fail").length;
    const classCount = batch.classCount ?? 0;
    const passRate = imageCount ? Math.round((passCount / imageCount) * 10000) / 100 : 0;
    return { ...batch, imageCount, objectCount, passRate, warningCount, failCount, classCount };
  }).filter((batch) => {
    const query = batchFilters.query.trim().toLowerCase();
    const unitMatch = batchFilters.unit === "全部" || batch.uploaderOrg === batchFilters.unit;
    const statusMatch = batchFilters.status === "全部" || batch.listStatus === batchFilters.status;
    const queryMatch = !query || [batch.name, batch.id, batch.uploaderOrg, batch.sourceType].join(" ").toLowerCase().includes(query);
    return unitMatch && statusMatch && queryMatch;
  });
  const latest = batchRows[0];
  const activeReviewBatch = pendingRows.find((batch) => batch.id === activeReviewBatchId) || pendingRows[0] || null;
  const inspectAsset = activeReviewBatch?.sampleAssets.find((asset) => asset.id === inspectAssetId) || null;
  const reviewAttributeSummary = (asset = {}) => {
    const missing = [];
    const scene = sceneFromAttrs(asset.attrs || {});
    const light = valueFromAttrs(asset.attrs || {}, ["光照", "light", "time_of_day"], "");
    const weather = valueFromAttrs(asset.attrs || {}, ["天气", "weather"], "");
    if (!scene) missing.push("环境");
    if (!light || light === "未填写") missing.push("光照");
    if (!weather || weather === "未填写") missing.push("天气");
    const targets = asset.descriptionAnnotations || [];
    const missingTargetAttrs = targets.filter((target) => !Object.keys(stripHiddenSourceFields(target.attributes || {})).length).length;
    if (missingTargetAttrs) missing.push(`${missingTargetAttrs} 个目标属性`);
    return {
      scene: scene || "未填写",
      light: light || "未填写",
      weather: weather || "未填写",
      targetCount: targets.length,
      missing,
      ok: missing.length === 0,
    };
  };
  const inspectClasses = inspectAsset ? [...new Set((inspectAsset.boxes || []).map((box) => box.label).filter(Boolean))] : [];
  const inspectAttr = inspectAsset ? reviewAttributeSummary(inspectAsset) : null;
  const inspectTargets = inspectAsset ? reviewTargetsFor(inspectAsset) : [];
  const inspectImageAspect = inspectAsset?.width && inspectAsset?.height ? `${inspectAsset.width} / ${inspectAsset.height}` : "16 / 9";
  const inspectImageAttrRows = inspectAsset ? displayReviewRowsFromObject(inspectAsset.attrs) : [];
  const inspectImageAttrGroups = groupAttributeRows(inspectImageAttrRows, "image");
  const selectReviewAsset = (assetId) => setInspectAssetId(assetId);
  const markReviewAndAdvance = (decision) => {
    if (!activeReviewBatch || !inspectAsset) return;
    markReviewSample(activeReviewBatch.id, inspectAsset.id, decision);
    if (!hasMoreReviewSamples(activeReviewBatch, inspectAsset.id, decision)) {
      alert("所有样本已检查完毕");
      return;
    }
    const nextAssetId = nextReviewAssetId(activeReviewBatch, inspectAsset.id, decision);
    if (nextAssetId) setInspectAssetId(nextAssetId);
  };
  return (
    <div className="batch-board">
      <div className="panel review-pending-panel">
        <div className="panel-header">
          <div>
            <span className="page-kicker">{pendingRows.length} 个待处理</span>
            <h2>人工质检待入库</h2>
          </div>
          <StatusTag status={pendingRows.length ? "pending_review" : "parsed"} label={pendingRows.length ? "等待抽检" : "暂无待质检"} />
        </div>
        <div className="panel-body no-padding">
          <div className="review-queue">
            <div className="review-queue-header">
              <span>批次</span>
              <span>上传单位</span>
              <span>数据概况</span>
              <span>抽检比例</span>
              <span>抽检记录</span>
              <span>人工质检</span>
              <span>状态</span>
              <span>操作</span>
            </div>
            <div className="review-queue-body">
              {pendingRows.map((batch) => (
                <div className="review-queue-row" key={batch.id}>
                  <div className="review-queue-main">
                    <strong>{batch.name}</strong>
                    <small>{batch.id}</small>
                  </div>
                  <div className="review-queue-unit">
                    <strong>{batch.uploaderOrg}</strong>
                  </div>
                  <div className="review-queue-summary">
                    <strong>{batch.imageCount.toLocaleString("zh-CN")} 图 / {batch.objectCount.toLocaleString("zh-CN")} 框</strong>
                    <small>抽检 {batch.sampleAssets.length || 0} 张</small>
                  </div>
                  <div className="review-ratio-control">
                    <input
                      type="number"
                      min="1"
                      max="100"
                      value={batch.reviewRatio || DEFAULT_REVIEW_SAMPLE_PERCENT}
                      disabled={!canReviewBatch}
                      onChange={(event) => updatePendingReviewRatio(batch.id, event.target.value)}
                    />
                    <span>%</span>
                    <button
                      className="secondary-button compact-button"
                      type="button"
                      disabled={!canReviewBatch}
                      onClick={() => {
                        startReviewSampling(batch.id);
                        setActiveReviewBatchId(batch.id);
                        setInspectAssetId("");
                      }}
                    >
                      开始抽检
                    </button>
                  </div>
                  <div className="review-record-metrics">
                    <strong>{batch.reviewedCount} / {batch.sampleAssets.length || 0}</strong>
                    <span>通过 {batch.reviewPassCount} · {batch.reviewPassRate}%</span>
                    <span>不通过 {batch.reviewFailCount}</span>
                  </div>
                  <div><StatusTag status={batch.reviewComplete ? "review_passed" : "pending_review"} label={batch.reviewComplete ? "已质检" : "未质检"} /></div>
                  <div><StatusTag status="pending_review" label="未入库" /></div>
                  <div>
                    {canReviewBatch ? (
                      <div className="review-action-stack">
                        <button className="link-button" type="button" onClick={() => { setActiveReviewBatchId(batch.id); setInspectAssetId(""); loadBatchPendingAssets(batch.id); }}>查看样本</button>
                        <button className="primary-button compact-button" type="button" disabled={!batch.reviewComplete} onClick={() => approvePendingBatch(batch.id)}><CheckCircle2 size={13} />入库</button>
                        <button className="danger-button compact-button" type="button" disabled={!batch.reviewComplete} onClick={() => rejectPendingBatch(batch.id)}><XCircle size={13} />删除</button>
                      </div>
                    ) : <span className="muted-text">等待质检员</span>}
                  </div>
                </div>
              ))}
            </div>
          </div>
          {!pendingRows.length && <div className="empty-state compact"><ShieldCheck size={28} /><p>暂无待人工质检批次。新上传数据解析后会先出现在这里。</p></div>}
          {activeReviewBatch?.sampleAssets.length > 0 && (
            <div className="review-sample-workbench">
              <div className="review-sample-table">
                <div className="panel-header compact-header">
                  <div><span className="page-kicker">{activeReviewBatch.sampleAssets.length} 张抽检样本</span><h2>{activeReviewBatch.name}</h2></div>
                  {activeReviewBatch.reviewFailCount > 0 && <StatusTag status="warning" label="入库后需手动修改" />}
                </div>
                <div className="table-wrap">
                  <table className="data-table assets-table review-assets-table">
                    <thead><tr><th>样本</th><th>标注类别</th><th>属性检查</th><th>解析质量</th><th>检查结论</th><th>操作</th></tr></thead>
                    <tbody>
                      {activeReviewBatch.sampleAssets.map((asset) => {
                        const classList = [...new Set((asset.boxes || []).map((box) => box.label))];
                        const attrSummary = reviewAttributeSummary(asset);
                        const decision = activeReviewBatch.decisions[asset.id];
                        return (
                          <tr
                            key={asset.id}
                            className={inspectAsset?.id === asset.id ? "selected-row" : ""}
                            onClick={() => selectReviewAsset(asset.id)}
                            onKeyDown={(event) => {
                              if (event.key === "Enter" || event.key === " ") {
                                event.preventDefault();
                                selectReviewAsset(asset.id);
                              }
                            }}
                            role="button"
                            tabIndex={0}
                          >
                            <td>
                              <div className="review-sample-asset-cell">
                                <div className="asset-thumb">{asset.imageUrl ? <img src={asset.imageUrl} alt="" loading="lazy" /> : <Database size={18} />}</div>
                                <div><strong title={asset.fileName}>{asset.fileName}</strong><small>{asset.id}</small></div>
                              </div>
                            </td>
                            <td><span className="class-list-text" title={classList.join("、")}>{classList.join("、") || "-"}</span><small>{(asset.boxes || []).length} 个对象</small></td>
                            <td>
                              <div className="review-attr-summary">
                                <strong className={attrSummary.ok ? "ok" : "warn"}>{attrSummary.ok ? "属性完整" : "需复核"}</strong>
                                <small>{attrSummary.missing.length ? `缺：${attrSummary.missing.join("、")}` : `${attrSummary.scene} / ${attrSummary.light} / ${attrSummary.weather}`}</small>
                              </div>
                            </td>
                            <td><StatusTag status={asset.quality} /></td>
                            <td>{decision ? <StatusTag status={decision === "pass" ? "pass" : "fail"} label={decision === "pass" ? "通过" : "不通过"} /> : <span className="muted-text">未检查</span>}</td>
                            <td><button className="link-button" type="button" onClick={(event) => { event.stopPropagation(); selectReviewAsset(asset.id); }}>检查</button></td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
              {inspectAsset && (
                <div className="review-inspector-overlay open">
                  <button className="review-inspector-backdrop" type="button" aria-label="关闭检查详情" onClick={() => setInspectAssetId("")} />
                  <aside className="review-inspector-drawer" role="dialog" aria-modal="true" aria-label={`${inspectAsset.fileName} 抽检详情`}>
                    <div className="drawer-header review-drawer-header">
                      <div>
                        <span className="page-kicker">{inspectAsset.id}</span>
                        <h2>检查样本</h2>
                      </div>
                      <div className="drawer-actions">
                        <StatusTag status={inspectAsset.quality} />
                        <button className="close-button" type="button" onClick={() => setInspectAssetId("")}><X size={16} /></button>
                      </div>
                    </div>
                  <div className="review-inspector-body">
                    <div className="asset-image-wrapper review-asset-image-wrapper" style={{ "--image-aspect": inspectImageAspect }}>
                      <div className="asset-image-stage">
                        {inspectAsset.imageUrl ? <img src={inspectAsset.imageUrl} alt={inspectAsset.fileName} /> : <div className="image-missing">图片缓存未恢复</div>}
                        {(inspectAsset.boxes || []).map((box, index) => {
                          const boxColor = box.color || CLASS_COLORS[index % CLASS_COLORS.length];
                          // Use anchor if available, otherwise use x/y/w/h
                          let left = box.x, top = box.y, width = box.w, height = box.h;
                          if (box.anchor && Object.keys(box.anchor).length) {
                            const imgWidth = inspectAsset.width || 1;
                            const imgHeight = inspectAsset.height || 1;
                            left = (box.anchor.x1 / imgWidth) * 100;
                            top = (box.anchor.y1 / imgHeight) * 100;
                            width = ((box.anchor.x2 - box.anchor.x1) / imgWidth) * 100;
                            height = ((box.anchor.y2 - box.anchor.y1) / imgHeight) * 100;
                          }
                          return (
                            <span
                              key={`${inspectAsset.id}-${index}`}
                              className="bbox"
                              style={{ left: `${left}%`, top: `${top}%`, width: `${width}%`, height: `${height}%`, "--box-color": boxColor, "--target-color": boxColor }}
                            >
                              <b><span>{index + 1}</span>{box.label}</b>
                            </span>
                          );
                        })}
                      </div>
                    </div>
                    <div className="review-inspector-meta">
                      <strong>{inspectAsset.fileName}</strong>
                      <div className="asset-meta-grid review-meta-grid">
                        <ReviewMetaItem label="框位置" value={`${(inspectAsset.boxes || []).length} 个框，请核对位置和大小`} />
                        <ReviewMetaItem label="类别" value={inspectClasses.join("、") || "-"} />
                        <ReviewMetaItem label="图像尺寸" value={inspectAsset.width && inspectAsset.height ? `${inspectAsset.width} x ${inspectAsset.height}` : "浏览器预览"} />
                        <ReviewMetaItem label="目标属性" value={inspectAttr.targetCount ? `${inspectAttr.targetCount} 个目标属性` : "未提供"} />
                      </div>
                      {inspectAttr.missing.length > 0 && <small>属性需复核：缺少 {inspectAttr.missing.join("、")}</small>}
                      {(inspectAsset.issues || []).slice(0, 4).map((issue, index) => <small key={`${issue.message}-${index}`}>{issue.level.toUpperCase()}：{issue.message}</small>)}
                      {!(inspectAsset.issues || []).length && <small>未发现解析问题</small>}
                    </div>
                    <div className="review-detail-section">
                      <div className="asset-section-title">
                        <FileJson size={16} color="#2563EB" />
                        <h3>图像属性</h3>
                      </div>
                      <div className="attribute-group-stack review-attribute-groups">
                        {inspectImageAttrGroups.map((group) => <ReviewAttributeGroup key={group.key} group={group} />)}
                      </div>
                      {!inspectImageAttrRows.length && <div className="dynamic-empty">未提供图像属性</div>}
                    </div>
                    <div className="review-detail-section">
                      <div className="asset-section-title">
                        <Tag size={16} color="#2563EB" />
                        <h3>目标属性（{inspectTargets.length} 个）</h3>
                      </div>
                      <div className="target-list review-target-list">
                        {inspectTargets.map((row, index) => {
                          const targetAttrRows = displayReviewRowsFromObject(row.attributes || {}, { hideMeta: false });
                          const targetAttrGroups = groupAttributeRows(targetAttrRows, "object");
                          const targetIndex = reviewTargetIndexValue(row, index);
                          const targetBox = reviewTargetBoxFor(inspectAsset, row, index);
                          const targetColor = targetBox.color || CLASS_COLORS[index % CLASS_COLORS.length];
                          return (
                            <div className="target-row review-target-row" key={`${row.target_id || row.shape_id || index}`} style={{ "--target-color": targetColor }}>
                              <div>
                                <span className="target-card-title">
                                  <span className="target-index-badge">{targetIndex + 1}</span>
                                  <span className="class-name">{row.class_name || row.class_id || targetBox.label || "未命名目标"}</span>
                                </span>
                                <span className="bbox-index">对应框：#{targetIndex + 1}</span>
                              </div>
                              <div className="attribute-group-stack target">
                                {targetAttrGroups.map((group) => <ReviewAttributeGroup key={group.key} group={group} scope="object" />)}
                                {!targetAttrRows.length && <ReviewTargetAttr label="目标属性" value="未提供" />}
                                <div className="target-attr wide">
                                  <dt>anchor</dt>
                                  <dd>{reviewAnchorText(row, targetBox)}</dd>
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                    <div className="review-inspector-actions">
                      <button className="primary-button" type="button" onClick={() => markReviewAndAdvance("pass")}><CheckCircle2 size={14} />通过</button>
                      <button className="danger-button" type="button" onClick={() => markReviewAndAdvance("fail")}><XCircle size={14} />不通过</button>
                    </div>
                  </div>
                  </aside>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      <div className="filter-bar management-filter">
        <div className="filter-item"><label>上传单位</label><select value={batchFilters.unit} onChange={(event) => setBatchFilters((current) => ({ ...current, unit: event.target.value }))}><option>全部</option>{unitNames.map((unit) => <option key={unit}>{unit}</option>)}</select></div>
        <div className="filter-item"><label>状态</label><select value={batchFilters.status} onChange={(event) => setBatchFilters((current) => ({ ...current, status: event.target.value }))}><option>全部</option><option value="未入库">未入库</option><option value="已入库">已入库</option></select></div>
        <div className="search-input assets-search"><Search size={14} /><input placeholder="搜索批次名称、ID、上传单位" value={batchFilters.query} onChange={(event) => setBatchFilters((current) => ({ ...current, query: event.target.value }))} /></div>
      </div>

      <div className="batch-grid">
        <div className="panel">
          <div className="panel-header">
            <div><span className="page-kicker">{batchRows.length} 个批次</span><h2>导入批次列表</h2></div>
          </div>
          <div className="panel-body no-padding">
            <div className="table-wrap">
              <table className="data-table polished-table batch-list-table">
                <thead><tr><th>批次名称</th><th>上传单位</th><th>图片数</th><th>标注框</th><th>类别数</th><th>解析通过率</th><th>人工质检</th><th>状态</th><th>导入时间</th><th>操作</th></tr></thead>
                <tbody>
                  {batchRows.map((batch) => (
                    <tr key={batch.id}>
                      <td><strong>{batch.name}</strong><small>{batch.id}</small></td>
                      <td>{batch.uploaderOrg}</td>
                      <td>{batch.imageCount.toLocaleString("zh-CN")}</td>
                      <td>{batch.objectCount.toLocaleString("zh-CN")}</td>
                      <td>{batch.classCount}</td>
                      <td>
                        <div className="batch-quality">
                          <strong>{batch.passRate}%</strong>
                          <span className="quality-meter"><i style={{ width: `${batch.passRate}%` }} /></span>
                        </div>
                      </td>
                      <td>
                        <div className="review-badge-stack">
                          <StatusTag status={batch.listReview === "已质检" ? "review_passed" : "pending_review"} label={batch.listReview} />
                          <small>{batch.reviewedBy ? `${batch.reviewedBy} · 抽检 ${batch.reviewSampleCount || batch.reviewSampleAssetIds?.length || 0} 张` : "未记录"}</small>
                        </div>
                      </td>
                      <td><StatusTag status={batch.listStatus === "已入库" ? "stocked" : "pending_review"} label={batch.listStatus} /></td>
                      <td>{batch.createdAt}</td>
                      <td>{batch.listPending ? <span className="muted-text">待质检</span> : canDeleteBatch ? <button className="danger-icon-button" type="button" onClick={() => deleteBatch(batch.id)}><Trash2 size={14} /></button> : <span className="muted-text">无权限</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {!batchRows.length && <div className="empty-state compact"><Database size={28} /><p>暂无导入批次</p></div>}
          </div>
        </div>

        <div className="management-side">
          <div className="panel side-card">
            <div className="panel-header"><h2>最新解析批次</h2></div>
            <div className="panel-body">
              <div className="side-metric-list">
                <div><span>批次</span><strong>{latest?.name || "-"}</strong></div>
                <div><span>上传单位</span><strong>{latest?.uploaderOrg || "-"}</strong></div>
                <div><span>图片数</span><strong>{latest?.imageCount?.toLocaleString("zh-CN") || 0}</strong></div>
                <div><span>标注框</span><strong>{latest?.objectCount?.toLocaleString("zh-CN") || 0}</strong></div>
              </div>
            </div>
          </div>
          <div className="panel side-card review-audit-card">
            <div className="panel-header"><h2>质检审计记录</h2></div>
            <div className="panel-body">
              <div className="review-record-list">
                {reviewRecords.slice(0, 5).map((record) => (
                  <div key={record.id} className="review-record-item">
                    <strong>{record.batchName}</strong>
                    <span>{record.status} · {record.reviewer}</span>
                    <small>{record.reviewedAt} · 抽检 {record.sampleCount} / {record.imageCount} 张</small>
                    <small>{record.conclusion}</small>
                  </div>
                ))}
                {!reviewRecords.length && <div className="muted-text">暂无人工质检记录</div>}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default BatchesView;
