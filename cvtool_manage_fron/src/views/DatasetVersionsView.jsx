import React, { useEffect, useMemo, useRef, useState } from "react";
import { CheckCircle2, Edit3, Save, Trash2, X } from "lucide-react";
import { CLASS_COLORS } from "../utils/parser.js";
import useDismissableLayer from "../shared/hooks/useDismissableLayer.js";
import { deleteDatasetVersionRecord, saveDatasetVersionRecord } from "../repositories/datasetVersionRepository.js";
import { previewDatasetFromBackend, loadAssetsCountFromBackend, loadFilterOptionsFromBackend } from "../services/apiClient.js";
import {
  DEFAULT_SPLIT,
  createDefaultFilters,
  filterValues,
  objectCount,
  uniqueOptions,
} from "../domain/datasets/datasetBuilder.js";

function CompactCard({ title, action, children, className = "" }) {
  return (
    <section className={`dataset-compact-card ${className}`}>
      <div className="dataset-compact-card-head">
        <h2>{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

function MultiSelectFilter({ label, options, value, onChange }) {
  const rootRef = useRef(null);
  const [open, setOpen] = useState(false);
  const availableOptions = uniqueOptions(options);
  const selectedValues = filterValues(value).filter((item) => availableOptions.includes(item));
  const allMode = selectedValues.length === 0;
  const summary = allMode
    ? "全部"
      : selectedValues.length <= 2
        ? selectedValues.join("、")
        : `${selectedValues.slice(0, 2).join("、")} 等 ${selectedValues.length} 项`;

  useDismissableLayer(open, rootRef, () => setOpen(false), { capture: true });

  function toggleOption(option) {
    const next = selectedValues.includes(option)
      ? selectedValues.filter((item) => item !== option)
      : [...selectedValues, option];
    onChange(next);
  }

  return (
    <div className="dataset-multi-filter" ref={rootRef}>
      <span>{label}</span>
      <div className={`dataset-multi-select ${open ? "open" : ""}`}>
        <button className="dataset-multi-trigger" type="button" aria-expanded={open} onClick={() => setOpen((current) => !current)}>
          <strong>{summary}</strong>
          <em>{allMode ? `${availableOptions.length} 项` : `${selectedValues.length}/${availableOptions.length}`}</em>
        </button>
        {open && (
          <div className="dataset-multi-menu">
            <div className="dataset-multi-actions">
              <button type="button" onClick={() => onChange([])}>全部</button>
              <button type="button" onClick={() => onChange(availableOptions)}>全选</button>
              <button type="button" onClick={() => onChange([])}>清空</button>
            </div>
            <div className="dataset-multi-options">
              {availableOptions.map((option) => (
                <label key={option}>
                  <input type="checkbox" checked={selectedValues.includes(option)} onChange={() => toggleOption(option)} />
                  <span>{option}</span>
                </label>
              ))}
              {!availableOptions.length && <div className="dataset-multi-empty">暂无可选项</div>}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function safeDatasetSplitCounts(version = {}) {
  const split = version.splitCounts || {};
  const manifest = version.manifest || {};
  return {
    train: { count: Number(split.train?.count ?? manifest.train_count ?? 0) || 0, objects: Number(split.train?.objects ?? manifest.train_objects ?? 0) || 0 },
    val: { count: Number(split.val?.count ?? manifest.val_count ?? 0) || 0, objects: Number(split.val?.objects ?? manifest.val_objects ?? 0) || 0 },
    test: { count: Number(split.test?.count ?? manifest.test_count ?? 0) || 0, objects: Number(split.test?.objects ?? manifest.test_objects ?? 0) || 0 },
  };
}

export default function DatasetVersionsView({
  stats,
  batches,
  assets,
  datasetVersions = [],
  onSaveVersion,
  onDeleteVersion,
  onOpenExports,
  canManageDatasets = true,
}) {
  const [filterOptions, setFilterOptions] = useState({
    scenes: [],
    weather: [],
    lights: [],
    payloadTypes: [],
    uploaderOrgs: [],
    classes: [],
    qualities: [],
  });

  const classNames = filterOptions.classes || [];

  const [basicInfo, setBasicInfo] = useState({
    name: "训练数据集",
    version: "v1.0.0",
  });
  const [selectedBatchIds, setSelectedBatchIds] = useState([]);
  const [filters, setFilters] = useState(() => createDefaultFilters());
  const [splitEnabled, setSplitEnabled] = useState(false);
  const [splitConfig, setSplitConfig] = useState(DEFAULT_SPLIT);
  const [feedback, setFeedback] = useState("");
  const [editingVersionId, setEditingVersionId] = useState("");
  const [versionEditDraft, setVersionEditDraft] = useState({ status: "已冻结" });
  const [previewData, setPreviewData] = useState(null);

  // Load filter options from backend when selectedBatchIds changes
  const filterOptionsRef = useRef(null);
  useEffect(() => {
    let cancelled = false;
    loadFilterOptionsFromBackend(selectedBatchIds)
      .then((options) => {
        if (!cancelled) {
          filterOptionsRef.current = options;
          setFilterOptions(options);
        }
      })
      .catch((err) => console.error("Failed to load filter options:", err));
    return () => { cancelled = true; };
  }, [selectedBatchIds, loadFilterOptionsFromBackend]);

  const availableBatches = useMemo(() => {
    return batches.map((batch) => {
      const assetItems = assets?.items ?? assets ?? [];
      const related = assetItems.filter((asset) => asset.batchId === batch.id);
      const passCount = related.filter((asset) => asset.quality === "pass").length;
      // Use backend status: in_stock means batch has been stocked
      const isStocked = batch.status === "in_stock" || batch.stockStatus === "已入库";
      return {
        ...batch,
        imageCount: batch.imageCount || related.length,
        objectCount: batch.objectCount || objectCount(related),
        passRate: batch.parsedPassCount != null
          ? Math.round((batch.parsedPassCount / Math.max(batch.imageCount, 1)) * 1000) / 10
          : (related.length ? Math.round((passCount / related.length) * 1000) / 10 : 0),
        inStock: isStocked,
      };
    });
  }, [assets, batches]);

  useEffect(() => {
    setSelectedBatchIds((current) => {
      const valid = new Set(availableBatches.map((batch) => batch.id));
      const next = current.filter((id) => valid.has(id));
      if (next.length) return next;
      return availableBatches.filter((batch) => batch.inStock).map((batch) => batch.id);
    });
  }, [availableBatches]);

  const selectedBatchSet = useMemo(() => new Set(selectedBatchIds), [selectedBatchIds]);
  const selectedBatches = useMemo(() => availableBatches.filter((batch) => selectedBatchSet.has(batch.id)), [availableBatches, selectedBatchSet]);
  const selectedAssetsBeforeFilters = useMemo(() => {
    const assetItems = assets?.items ?? assets ?? [];
    // When no batch is selected, use all assets for computing filter options
    // This prevents filter options from disappearing when selection is empty
    if (selectedBatchIds.length === 0) {
      return assetItems;
    }
    return assetItems.filter((asset) => selectedBatchSet.has(asset.batchId));
  }, [assets, selectedBatchSet, selectedBatchIds]);

  // Use backend filter options directly
  const sceneOptions = filterOptions.scenes || [];
  const weatherOptions = filterOptions.weather || [];
  const lightOptions = filterOptions.lights || [];
  const payloadTypeOptions = filterOptions.payloadTypes || [];
  const uploaderOrgOptions = filterOptions.uploaderOrgs || [];
  const qualityOptions = filterOptions.qualities || ["pass", "warning", "fail"];
  const activeFilters = useMemo(() => ({
    scene: filterValues(filters.scene).filter((item) => sceneOptions.includes(item)),
    className: filterValues(filters.className).filter((item) => classNames.includes(item)),
    uploaderOrg: filterValues(filters.uploaderOrg).filter((item) => uploaderOrgOptions.includes(item)),
    light: filterValues(filters.light).filter((item) => lightOptions.includes(item)),
    weather: filterValues(filters.weather).filter((item) => weatherOptions.includes(item)),
    payloadType: filterValues(filters.payloadType).filter((item) => payloadTypeOptions.includes(item)),
    quality: filterValues(filters.quality).filter((item) => qualityOptions.includes(item)).length > 0
      ? filterValues(filters.quality).filter((item) => qualityOptions.includes(item))
      : ["pass"],
  }), [classNames, filters, lightOptions, payloadTypeOptions, qualityOptions, sceneOptions, uploaderOrgOptions, weatherOptions]);

  const splitCounts = previewData?.splitCounts || { train: { count: 0 }, val: { count: 0 }, test: { count: 0 } };
  const classRows = previewData?.classDistribution || [];
  const sceneRows = previewData?.sceneDistribution || [];
  const projectedAssetsLength = previewData?.imageCount || 0;
  const filteredObjectCount = previewData?.objectCount || 0;
  const assetIds = previewData?.assetIds || [];

  const effectiveSplitCounts = splitEnabled
    ? splitCounts
    : {
      train: { ratio: 100, count: projectedAssetsLength, objects: filteredObjectCount },
      val: { ratio: 0, count: 0, objects: 0 },
      test: { ratio: 0, count: 0, objects: 0 },
    };
  const selectedBaseCount = selectedAssetsBeforeFilters.length;
  const [filterPercent, setFilterPercent] = useState(0);

  useEffect(() => {
    // When no batch selected, pass empty array to backend to get all assets
    Promise.all([
      previewDatasetFromBackend({
        batchIds: selectedBatchIds,
        filters: activeFilters,
        selectedClasses: activeFilters.className.length ? activeFilters.className : classNames,
        splitConfig: splitConfig,
        splitEnabled: splitEnabled,
      }),
      Promise.all(selectedBatchIds.map((batchId) => loadAssetsCountFromBackend({ batchId, quality: "pass" }).catch(() => 0))),
    ]).then(([preview, counts]) => {
      setPreviewData(preview);
      const total = (counts || []).reduce((sum, c) => sum + c, 0);
      setFilterPercent(total ? Math.round(((preview?.imageCount || 0) / total) * 1000) / 10 : 0);
    }).catch((err) => {
      console.error("Failed to preview dataset:", err);
      setPreviewData(null);
      setFilterPercent(0);
    });
  }, [selectedBatchIds, activeFilters, splitConfig, splitEnabled, classNames]);
  const maxClassValue = Math.max(...classRows.map((item) => item.value), 1);
  const maxSceneValue = Math.max(...sceneRows.map((item) => item.value), 1);

  function showFeedback(message) {
    setFeedback(message);
    window.setTimeout(() => setFeedback(""), 2200);
  }

  function updateFilter(field, value) {
    setFilters((current) => ({ ...current, [field]: filterValues(value) }));
  }

  function updateSplit(field, value) {
    setSplitConfig((current) => ({ ...current, [field]: Math.max(0, Math.min(100, Number(value) || 0)) }));
  }

  function toggleBatch(batchId) {
    setSelectedBatchIds((current) => (current.includes(batchId) ? current.filter((id) => id !== batchId) : [...current, batchId]));
  }

  function selectParsedBatches() {
    const parsed = availableBatches.filter((batch) => batch.inStock).map((batch) => batch.id);
    setSelectedBatchIds(parsed);
    showFeedback(`已选择 ${parsed.length} 个已入库批次`);
  }

  function resetBuilder() {
    setSelectedBatchIds(availableBatches.filter((batch) => batch.inStock).map((batch) => batch.id));
    setFilters(createDefaultFilters());
    setSplitEnabled(false);
    setSplitConfig(DEFAULT_SPLIT);
    showFeedback("已恢复默认构建条件");
  }

  function createRecord(status) {
    const normalizedFilters = {
      scene: filterValues(filters.scene),
      className: filterValues(filters.className),
      uploaderOrg: filterValues(filters.uploaderOrg),
      light: filterValues(filters.light),
      weather: filterValues(filters.weather),
      payloadType: filterValues(filters.payloadType),
    };
    const record = {
      id: `DSV-${Date.now().toString(36).toUpperCase()}`,
      name: basicInfo.name.trim() || "训练数据集",
      version: basicInfo.version.trim() || "v1.0.0",
      status,
      imageCount: projectedAssetsLength,
      objectCount: filteredObjectCount,
      batchCount: selectedBatches.length,
      splitEnabled,
      splitCounts: effectiveSplitCounts,
      saved_at: new Date().toLocaleString("zh-CN", { hour12: false }),
      manifest: {
        name: basicInfo.name,
        version: basicInfo.version,
        filters: normalizedFilters,
        split_enabled: splitEnabled,
        split: splitEnabled ? splitConfig : null,
        asset_ids: assetIds,
        selected_image_count: projectedAssetsLength,
        selected_object_count: filteredObjectCount,
        train_count: effectiveSplitCounts.train?.count ?? 0,
        val_count: effectiveSplitCounts.val?.count ?? 0,
        test_count: effectiveSplitCounts.test?.count ?? 0,
        train_objects: effectiveSplitCounts.train?.objects ?? 0,
        val_objects: effectiveSplitCounts.val?.objects ?? 0,
        test_objects: effectiveSplitCounts.test?.objects ?? 0,
      },
    };
    saveDatasetVersionRecord(record);
    onSaveVersion?.(record);
    showFeedback("数据集已保存，可在记录中点击去导出");
    return record;
  }

  function confirmVersion() {
    console.log("confirmVersion called", { projectedAssetsLength: projectedAssetsLength });
    if (!projectedAssetsLength) {
      showFeedback("当前筛选结果为空，不能确认版本");
      return;
    }
    createRecord("已冻结");
  }

  function startEditVersion(version) {
    setEditingVersionId(version.id);
    setVersionEditDraft({
      status: version.status === "停用" ? "停用" : "已冻结",
    });
  }

  function cancelEditVersion() {
    setEditingVersionId("");
    setVersionEditDraft({ status: "已冻结" });
  }

  function saveEditedVersion(version) {
    const next = {
      ...version,
      status: versionEditDraft.status,
      saved_at: new Date().toLocaleString("zh-CN", { hour12: false }),
    };
    saveDatasetVersionRecord(next);
    onSaveVersion?.(next);
    cancelEditVersion();
    showFeedback("数据集版本已更新");
  }

  function removeVersion(versionId) {
    deleteDatasetVersionRecord(versionId);
    onDeleteVersion?.(versionId);
    cancelEditVersion();
  }

  return (
    <div className="dataset-compact-page">
      {feedback && <div className="dataset-compact-feedback" role="status">{feedback}</div>}

      <div className="dataset-compact-metrics">
        {[
          ["已选批次", selectedBatches.length],
          ["筛选后图片", projectedAssetsLength],
          ["标注框", filteredObjectCount],
          ["保留比例", `${filterPercent}%`],
        ].map(([label, value]) => (
          <div key={label}>
            <span>{label}</span>
            <strong>{typeof value === "number" ? value.toLocaleString("zh-CN") : value}</strong>
          </div>
        ))}
      </div>

      <div className="dataset-compact-layout">
        <div className="dataset-compact-main">
          <CompactCard title="基础配置">
            <div className="dataset-compact-form">
              <label>
                <span>数据集名称</span>
                <input value={basicInfo.name} onChange={(event) => setBasicInfo((current) => ({ ...current, name: event.target.value }))} />
              </label>
              <label>
                <span>版本号</span>
                <input value={basicInfo.version} onChange={(event) => setBasicInfo((current) => ({ ...current, version: event.target.value }))} />
              </label>
            </div>
          </CompactCard>

          <CompactCard
            title="选择数据"
            action={(
              <div className="dataset-compact-head-actions">
                <button className="link-button" type="button" onClick={selectParsedBatches}>选择已入库</button>
                <button className="link-button" type="button" onClick={() => setSelectedBatchIds(availableBatches.filter((batch) => batch.inStock).map((batch) => batch.id))}>全选</button>
                <button className="link-button" type="button" onClick={() => setSelectedBatchIds([])}>清空</button>
              </div>
            )}
          >
            <div className="dataset-compact-batch-list">
              {availableBatches.filter((batch) => batch.inStock).map((batch) => (
                <label className={`dataset-compact-batch ${selectedBatchSet.has(batch.id) ? "selected" : ""}`} key={batch.id}>
                  <input type="checkbox" checked={selectedBatchSet.has(batch.id)} onChange={() => toggleBatch(batch.id)} />
                  <div>
                    <strong>{batch.name}</strong>
                    <small>上传单位：{batch.uploaderOrg || "-"} · {batch.inStock ? "已入库" : "未入库"}</small>
                  </div>
                  <span>{batch.imageCount.toLocaleString("zh-CN")} 图</span>
                  <span>{batch.objectCount.toLocaleString("zh-CN")} 框</span>
                  <b>{batch.passRate}%</b>
                </label>
              ))}
              {!availableBatches.length && <div className="dataset-compact-empty">暂无可用导入批次，请先在“导入批次”中上传并解析真实数据。</div>}
            </div>
          </CompactCard>

          <CompactCard title="筛选与构建" className="dataset-filter-builder-card" action={<button className="link-button" type="button" onClick={resetBuilder}>重置</button>}>
            <div className="dataset-compact-filter-grid">
              <MultiSelectFilter label="环境" options={sceneOptions} value={filters.scene} onChange={(value) => updateFilter("scene", value)} />
              <MultiSelectFilter label="类别" options={classNames} value={filters.className} onChange={(value) => updateFilter("className", value)} />
              <MultiSelectFilter label="上传单位" options={uploaderOrgOptions} value={filters.uploaderOrg} onChange={(value) => updateFilter("uploaderOrg", value)} />
              <MultiSelectFilter label="光照" options={lightOptions} value={filters.light} onChange={(value) => updateFilter("light", value)} />
              <MultiSelectFilter label="天气" options={weatherOptions} value={filters.weather} onChange={(value) => updateFilter("weather", value)} />
              <MultiSelectFilter label="载荷类型" options={payloadTypeOptions} value={filters.payloadType} onChange={(value) => updateFilter("payloadType", value)} />
            </div>

            <div className="dataset-split-mode-row">
              <label className={`dataset-split-toggle ${splitEnabled ? "active" : ""}`}>
                <input type="checkbox" checked={splitEnabled} onChange={(event) => setSplitEnabled(event.target.checked)} />
                <span>使用训练集 / 验证集 / 测试集划分</span>
              </label>
              <strong>{splitEnabled ? "导出为 train / val / test 目录" : "导出为单文件夹目录"}</strong>
            </div>

            <div className={`dataset-compact-split ${splitEnabled ? "" : "disabled"}`}>
              {splitEnabled ? [
                ["train", "Train", splitCounts.train],
                ["val", "Val", splitCounts.val],
                ["test", "Test", splitCounts.test],
              ].map(([key, label, item]) => (
                <div className={`dataset-compact-split-card ${key}`} key={key}>
                  <div>
                    <strong>{label}</strong>
                    <span>{item.count.toLocaleString("zh-CN")} 图 / {(item.objects ?? 0).toLocaleString("zh-CN")} 框</span>
                  </div>
                  <label>
                    <input type="number" min="0" max="100" value={splitConfig[key]} onChange={(event) => updateSplit(key, event.target.value)} />
                    <em>%</em>
                  </label>
                </div>
              )) : (
                <div className="dataset-flat-export-card">
                  <strong>单文件夹导出</strong>
                  <span>{projectedAssetsLength.toLocaleString("zh-CN")} 图 / {filteredObjectCount.toLocaleString("zh-CN")} 框，导出后统一放入 images、labels、descriptions 目录。</span>
                </div>
              )}
            </div>
          </CompactCard>
        </div>

        <aside className="dataset-compact-side">
          <CompactCard title="构建摘要">
            <div className="dataset-compact-summary-grid">
              {[
                ["总图片", projectedAssetsLength],
                ["总标注", filteredObjectCount],
                ["类别数", classRows.length],
                ["导出结构", splitEnabled ? "划分" : "单文件夹"],
                ["训练/验证", splitEnabled ? `${splitCounts.train.count} / ${splitCounts.val.count}` : "-"],
                ["测试集", splitEnabled ? splitCounts.test.count : "-"],
              ].map(([label, value]) => (
                <div key={label}>
                  <span>{label}</span>
                  <strong>{typeof value === "number" ? value.toLocaleString("zh-CN") : value}</strong>
                </div>
              ))}
            </div>

            <div className="dataset-compact-section-title">类别分布</div>
            <div className="dataset-compact-bars">
              {classRows.map((item) => (
                <div className="dataset-compact-bar-row" key={item.name}>
                  <div>
                    <i style={{ background: item.color }} />
                    <span>{item.name}</span>
                    <b>{item.value.toLocaleString("zh-CN")}</b>
                    <small>{item.percent}%</small>
                  </div>
                  <em><u style={{ width: `${Math.max((item.value / maxClassValue) * 100, 4)}%`, background: `linear-gradient(90deg, ${item.color}, #93c5fd)` }} /></em>
                </div>
              ))}
              {!classRows.length && <div className="dataset-compact-empty compact">当前筛选结果暂无类别统计。</div>}
            </div>

            <div className="dataset-compact-section-title">环境分布</div>
            <div className="dataset-compact-scene-list">
              {sceneRows.map((item, index) => (
                <div key={item.name}>
                  <span>{item.name}</span>
                  <em><u style={{ width: `${Math.max((item.value / maxSceneValue) * 100, 4)}%`, background: CLASS_COLORS[index % CLASS_COLORS.length] }} /></em>
                  <strong>{item.value.toLocaleString("zh-CN")} · {item.percent}%</strong>
                </div>
              ))}
              {!sceneRows.length && <div className="dataset-compact-empty compact">当前筛选结果暂无环境统计。</div>}
            </div>

            <div className="dataset-compact-side-actions">
              <button className="primary-button" type="button" disabled={!canManageDatasets || !projectedAssetsLength} onClick={confirmVersion}>保存数据集</button>
            </div>
          </CompactCard>
        </aside>
      </div>

      <CompactCard title="已保存版本" className="dataset-compact-records" action={<button className="link-button" type="button" onClick={() => onOpenExports?.("全部")}>查看导出任务</button>}>
        <div className="table-wrap">
          <table className="data-table polished-table">
            <thead>
              <tr>
                <th>版本</th>
                <th>数据量</th>
                <th>划分</th>
                <th>状态</th>
                <th>保存时间</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              {datasetVersions.map((version) => {
                const isEditing = editingVersionId === version.id;
                const versionSplitEnabled = Boolean(version.splitEnabled || version.manifest?.split_enabled || version.manifest?.split);
                const split = safeDatasetSplitCounts(version);
                return (
                  <tr key={version.id}>
                    <td>
                      {isEditing ? (
                        <div className="dataset-compact-version-static">
                          <strong>{version.manifest?.name || version.name}</strong>
                          <small>{version.manifest?.version || version.version || version.id}</small>
                        </div>
                      ) : (
                        <>
                          <strong>{version.manifest?.name || version.name}</strong>
                          <small>{version.manifest?.version || version.version || version.id}</small>
                        </>
                      )}
                    </td>
                    <td>{(version.imageCount ?? version.manifest?.selected_image_count ?? 0).toLocaleString("zh-CN")} 图 / {(version.objectCount ?? version.manifest?.selected_object_count ?? 0).toLocaleString("zh-CN")} 框</td>
                    <td>{versionSplitEnabled ? `${split.train.count} / ${split.val.count} / ${split.test.count}` : "不划分"}</td>
                    <td>
                      {isEditing ? (
                        <select className="dataset-compact-status-select" value={versionEditDraft.status} onChange={(event) => setVersionEditDraft((current) => ({ ...current, status: event.target.value }))}>
                          <option>已冻结</option>
                          <option>停用</option>
                        </select>
                      ) : (
                        <span className={`status-tag ${version.status === "停用" ? "orange" : "green"}`}><CheckCircle2 size={12} />{version.status === "草稿" ? "已冻结" : (version.status || "已冻结")}</span>
                      )}
                    </td>
                    <td>{version.saved_at || version.createdAt || "-"}</td>
                    <td>
                      {isEditing ? (
                        <div className="dataset-compact-row-actions">
                          <button className="link-button" type="button" onClick={() => saveEditedVersion(version)}><Save size={13} />保存</button>
                          <button className="link-button" type="button" onClick={cancelEditVersion}><X size={13} />取消</button>
                        </div>
                      ) : (
                        <div className="dataset-compact-row-actions">
                          {canManageDatasets && <button className="link-button" type="button" onClick={() => startEditVersion(version)}><Edit3 size={13} />编辑</button>}
                          {canManageDatasets && <button className="link-button danger-link" type="button" onClick={() => removeVersion(version.id)}><Trash2 size={13} />删除</button>}
                          <button className="link-button" type="button" onClick={() => onOpenExports?.(version.id)}>去导出</button>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {!datasetVersions.length && <div className="dataset-compact-empty">暂无数据集版本。确认版本后会显示在这里。</div>}
      </CompactCard>
    </div>
  );
}
