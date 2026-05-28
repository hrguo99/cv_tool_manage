import React, { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Download,
  Eye,
  FileArchive,
  FileJson,
  Image as ImageIcon,
  Tag,
  Trash2,
  X,
} from "lucide-react";
import { } from "../utils/parser.js";
import { assetClassNames, normalizeClassFilter, projectAssetForClassFilter, projectAssetsForClassFilter } from "../utils/datasetProjection.js";
import StatusTag from "../shared/ui/StatusTag.jsx";

function ExportMetric({ label, value, helper }) {
  return (
    <div className="export-metric-card">
      <span>{label}</span>
      <strong>{typeof value === "number" ? value.toLocaleString("zh-CN") : value}</strong>
      {helper ? <small>{helper}</small> : null}
    </div>
  );
}

function versionLabel(version) {
  if (!version) return "未选择";
  return `${version.manifest?.name || version.name || "数据集"} ${version.manifest?.version || version.version || version.id}`.trim();
}

function splitCountsFromVersion(version) {
  const split = version?.splitCounts || {};
  const manifest = version?.manifest || {};
  return {
    train: { count: Number(split.train?.count ?? manifest.train_count ?? 0) || 0 },
    val: { count: Number(split.val?.count ?? manifest.val_count ?? 0) || 0 },
    test: { count: Number(split.test?.count ?? manifest.test_count ?? 0) || 0 },
  };
}

function splitEnabledFor(source) {
  return Boolean(source?.splitEnabled || source?.manifest?.split_enabled || source?.manifest?.split);
}

function structureLabel(source) {
  return splitEnabledFor(source) ? "训练 / 验证 / 测试" : "单文件夹";
}

export default function ExportTasksView({
  assets,
  units = [],
  datasetVersions = [],
  selectedDatasetVersionId = "",
  onSelectDatasetVersion,
  exportTasks,
  exporting,
  exportConfig,
  setExportConfig,
  onExportYolo,
  onExportManifest,
  onExportAttributes,
  onDeleteTask,
  canExport = true,
}) {
  const assetItems = assets?.items ?? assets ?? [];

  const [selectedTaskId, setSelectedTaskId] = useState(exportTasks[0]?.id || "");
  const [previewTaskId, setPreviewTaskId] = useState("");

  useEffect(() => {
    if (!selectedDatasetVersionId && datasetVersions[0]) {
      onSelectDatasetVersion?.(datasetVersions[0].id);
    }
  }, [datasetVersions, selectedDatasetVersionId, onSelectDatasetVersion]);

  useEffect(() => {
    if (selectedTaskId && exportTasks.some((task) => task.id === selectedTaskId)) return;
    setSelectedTaskId(exportTasks[0]?.id || "");
  }, [exportTasks, selectedTaskId]);

  const assetById = useMemo(() => new Map(assetItems.map((asset) => [asset.id, asset])), [assetItems]);
  const selectedDatasetVersion = useMemo(
    () => datasetVersions.find((version) => version.id === selectedDatasetVersionId) || datasetVersions[0] || null,
    [datasetVersions, selectedDatasetVersionId],
  );
  const sourceAssetIds = selectedDatasetVersion?.manifest?.asset_ids || [];
  const datasetClassFilter = selectedDatasetVersion?.manifest?.filters?.className || [];
  const sourceAssets = useMemo(() => {
    const rawAssets = sourceAssetIds.map((id) => assetById.get(id)).filter(Boolean);
    return projectAssetsForClassFilter(rawAssets, datasetClassFilter);
  }, [assetById, datasetClassFilter, sourceAssetIds]);
  const objectCount = sourceAssets.reduce((sum, asset) => sum + (asset.boxes?.length || 0), 0);
  const sourceClasses = useMemo(() => [...new Set(sourceAssets.flatMap(assetClassNames))], [sourceAssets]);
  const sourceUnits = useMemo(() => [...new Set(sourceAssets.map((asset) => asset.uploaderOrg).filter(Boolean))], [sourceAssets]);
  const selectedTask = exportTasks.find((task) => task.id === selectedTaskId) || exportTasks[0] || null;
  const previewTask = exportTasks.find((task) => task.id === previewTaskId) || null;
  const splitCounts = splitCountsFromVersion(selectedDatasetVersion);
  const exportReady = canExport && Boolean(selectedDatasetVersion) && (sourceAssets.length > 0 || selectedDatasetVersion?.id) && exportConfig.uploadUnit && exportConfig.exportTime && exportConfig.exporter.trim();

  const unitOptions = useMemo(() => {
    const names = [...units.map((unit) => unit.name), ...sourceUnits].filter(Boolean);
    return [...new Set(names.length ? names : [])];
  }, [sourceUnits, units]);

  const previewRows = useMemo(() => {
    if (!previewTask) return [];
    const previewClassFilter = normalizeClassFilter(previewTask.filters?.className || []);
    return (previewTask.dataPreview || []).map((item) => {
      const asset = assetById.get(item.id);
      const projectedAsset = asset ? projectAssetForClassFilter(asset, previewClassFilter) : null;
      const cachedClasses = item.classes || [];
      const classes = previewClassFilter.length
        ? (projectedAsset ? assetClassNames(projectedAsset) : cachedClasses.filter((name) => previewClassFilter.includes(name)))
        : (cachedClasses.length ? cachedClasses : assetClassNames(projectedAsset || asset || {}));
      return {
        ...item,
        imageUrl: item.imageUrl || projectedAsset?.imageUrl || "",
        classes,
        objectCount: previewClassFilter.length ? (projectedAsset?.boxes?.length ?? item.objectCount ?? 0) : (item.objectCount ?? projectedAsset?.boxes?.length ?? 0),
      };
    });
  }, [assetById, previewTask]);

  const updateConfig = (field, value) => setExportConfig((current) => ({ ...current, [field]: value }));
  const buildMeta = (format) => ({
    exportUnit: exportConfig.uploadUnit || "",
    exportTime: exportConfig.exportTime,
    exporter: exportConfig.exporter.trim(),
    filters: selectedDatasetVersion?.manifest?.filters || {},
    exportFormat: format,
    datasetVersionId: selectedDatasetVersion?.id || "",
    datasetVersionName: versionLabel(selectedDatasetVersion),
    splitEnabled: splitEnabledFor(selectedDatasetVersion),
    splitCounts,
    uploadUnit: sourceUnits.length === 1 ? sourceUnits[0] : "全部上传单位",
  });

  const exportActions = [
    { id: "yolo", icon: FileArchive, label: "导出 YOLO ZIP", busyLabel: "正在打包...", desc: splitEnabledFor(selectedDatasetVersion) ? "按 train / val / test 目录打包" : "按单文件夹目录打包", onClick: () => onExportYolo(sourceAssets, buildMeta("YOLO ZIP")), primary: true, busy: exporting === "yolo" },
    { id: "manifest", icon: FileJson, label: "导出 Manifest", busyLabel: "正在导出...", desc: "导出版本来源、样本清单、类别索引和目录结构", onClick: () => onExportManifest(sourceAssets, buildMeta("Manifest JSON")), busy: exporting === "manifest" },
    { id: "attrs", icon: Tag, label: "导出属性 JSON", busyLabel: "正在导出...", desc: "导出图像属性、目标属性和对象索引", onClick: () => onExportAttributes(sourceAssets, buildMeta("属性 JSON")), busy: exporting === "attributes" },
  ];

  return (
    <div className="export-page">
      <div className="export-workspace redesigned dataset-export-workspace">
        <div className="export-main-column">
          <section className="panel export-section export-config-section">
            <div className="panel-header export-step-header">
              <div className="export-step-title">
                <span className="export-step-badge">01</span>
                <div><h2>填写导出信息</h2></div>
              </div>
              <StatusTag status={exportReady ? "complete" : "editing"} label={exportReady ? "可导出" : canExport ? "待填写" : "无导出权限"} />
            </div>
            <div className="panel-body">
              <div className="export-config-grid dataset-export-config-grid">
                <div className="form-field">
                  <label>数据集版本</label>
                  <select value={selectedDatasetVersion?.id || ""} onChange={(event) => onSelectDatasetVersion?.(event.target.value)}>
                    {!datasetVersions.length && <option value="">暂无已保存数据集</option>}
                    {datasetVersions.map((version) => <option value={version.id} key={version.id}>{versionLabel(version)}</option>)}
                  </select>
                </div>
                <div className="form-field"><label>导出单位</label><select value={exportConfig.uploadUnit} onChange={(event) => updateConfig("uploadUnit", event.target.value)}><option value="">请选择导出单位</option>{unitOptions.map((unit) => <option key={unit}>{unit}</option>)}</select></div>
                <div className="form-field"><label>导出时间</label><input type="datetime-local" value={exportConfig.exportTime} onChange={(event) => updateConfig("exportTime", event.target.value)} /></div>
                <div className="form-field"><label>导出人员</label><input value={exportConfig.exporter} onChange={(event) => updateConfig("exporter", event.target.value)} placeholder="请输入导出人员" /></div>
              </div>
              {!exportReady && <div className="export-hint"><AlertTriangle size={14} />{canExport ? "请先在数据集版本中保存构建结果，并填写导出单位、导出时间和导出人员。" : "当前账号没有执行导出权限，只能查看导出任务记录。"}</div>}
              <div className="export-preview-count export-preview-bar">
                <span>当前数据集</span>
                <strong>{sourceAssets.length.toLocaleString("zh-CN")}</strong>
                <em>张图片</em>
                <strong>{objectCount.toLocaleString("zh-CN")}</strong>
                <em>个标注框</em>
                <span>{structureLabel(selectedDatasetVersion)}</span>
              </div>
              <div className="export-action-card-grid">
                {exportActions.map((action) => {
                  const Icon = action.icon;
                  return (
                    <button key={action.id} className={`export-action-card ${action.primary ? "primary" : ""}`} type="button" onClick={action.onClick} disabled={!exportReady || Boolean(exporting)}>
                      <span><Icon size={20} /></span>
                      <strong>{action.busy ? action.busyLabel : action.label}</strong>
                      <small>{action.desc}</small>
                    </button>
                  );
                })}
              </div>
              <div className="export-content-brief">
                <div>
                  <strong>未划分</strong>
                  <span>images、labels、descriptions 三个目录直接存放全部样本</span>
                </div>
                <div>
                  <strong>已划分</strong>
                  <span>images/train、images/val、images/test 与 labels、descriptions 同步划分</span>
                </div>
                <div>
                  <strong>任务记录</strong>
                  <span>导出完成后记录版本来源、导出人、文件、数据量和样本清单</span>
                </div>
              </div>
            </div>
          </section>

          <section className="panel export-record-panel">
            <div className="panel-header">
              <div><span className="page-kicker">{exportTasks.length} 个任务</span><h2>导出任务记录</h2></div>
            </div>
            <div className="panel-body no-padding">
              <div className="table-wrap">
                <table className="data-table polished-table export-task-table">
                  <thead><tr><th>任务 ID</th><th>类型</th><th>数据集</th><th>导出单位</th><th>导出人员</th><th>数据量</th><th>结构</th><th>状态</th><th>导出时间</th><th>操作</th></tr></thead>
                  <tbody>
                    {exportTasks.map((task) => (
                      <tr key={task.id} className={selectedTask?.id === task.id ? "selected-row" : ""} onClick={() => setSelectedTaskId(task.id)} style={{cursor:"pointer"}}>
                        <td><strong>{task.id}</strong><small>{task.createdAt}</small></td>
                        <td>{task.exportType || task.type}</td>
                        <td>{task.datasetVersionName || "-"}</td>
                        <td>{task.exportUnit || "-"}</td>
                        <td>{task.exporterName || "-"}</td>
                        <td>{(task.assetCount ?? 0).toLocaleString("zh-CN")} 图 / {(task.objectCount ?? 0).toLocaleString("zh-CN")} 框</td>
                        <td>{task.splitEnabled ? "划分" : "单文件夹"}</td>
                        <td><StatusTag status="complete" label={task.status} /></td>
                        <td>{task.exportTime || task.createdAt}</td>
                        <td>
                          <div className="export-row-actions">
                            <button className="link-button" type="button" onClick={() => { setSelectedTaskId(task.id); setPreviewTaskId(task.id); }}><Eye size={13} />查看数据</button>
                            <button className="link-button danger-link" type="button" onClick={() => onDeleteTask?.(task.id)}><Trash2 size={13} />删除</button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {!exportTasks.length && <div className="empty-state compact"><Download size={30} /><p>暂无导出任务，完成数据集导出后生成。</p></div>}
            </div>
          </section>
        </div>

        <aside className="export-side-panel">
          <section className="panel export-summary-panel">
            <div className="panel-header"><div><span className="page-kicker">实时摘要</span><h2>当前导出任务</h2></div></div>
            <div className="panel-body export-summary-grid">
              <ExportMetric label="数据集版本" value={selectedDatasetVersion ? (selectedDatasetVersion.manifest?.version || selectedDatasetVersion.version || selectedDatasetVersion.id) : "-"} helper={selectedDatasetVersion ? (selectedDatasetVersion.manifest?.name || selectedDatasetVersion.name) : "未选择"} />
              <ExportMetric label="图片数" value={sourceAssets.length} helper="当前版本" />
              <ExportMetric label="标注框" value={objectCount} helper="当前版本" />
              <ExportMetric label="类别数" value={sourceClasses.length} helper="当前版本" />
              <ExportMetric label="导出结构" value={structureLabel(selectedDatasetVersion)} helper={splitEnabledFor(selectedDatasetVersion) ? `${splitCounts.train.count}/${splitCounts.val.count}/${splitCounts.test.count}` : "不使用划分"} />
              <ExportMetric label="上传单位" value={sourceUnits.length || 0} helper={sourceUnits.join("、") || "-"} />
            </div>
          </section>

          <section className="panel export-task-detail">
            <div className="panel-header">
              <div><span className="page-kicker">任务明细</span><h2>{selectedTask?.id || "未选择任务"}</h2></div>
            </div>
            {selectedTask ? (
              <div className="panel-body">
                <div className="export-detail-meta">
                  <div><span>数据集版本</span><strong>{selectedTask.datasetVersionName || "-"}</strong></div>
                  <div><span>导出单位</span><strong>{selectedTask.exportUnit || "-"}</strong></div>
                  <div><span>导出人员</span><strong>{selectedTask.exporterName || "-"}</strong></div>
                  <div><span>导出时间</span><strong>{selectedTask.exportTime || selectedTask.createdAt}</strong></div>
                  <div><span>导出结构</span><strong>{selectedTask.splitEnabled ? "训练 / 验证 / 测试" : "单文件夹"}</strong></div>
                  <div><span>图片 / 标注</span><strong>{(selectedTask.assetCount ?? 0).toLocaleString("zh-CN")} / {(selectedTask.objectCount ?? 0).toLocaleString("zh-CN")}</strong></div>
                  <div><span>说明</span><strong>{selectedTask.description || "-"}</strong></div>
                </div>
              </div>
            ) : (
              <div className="empty-state compact"><FileArchive size={30} /><p>选择导出任务后查看明细。</p></div>
            )}
          </section>
        </aside>
      </div>

      {previewTask && (
        <div className="modal-backdrop export-preview-backdrop" role="presentation" onClick={() => setPreviewTaskId("")}>
          <div className="export-preview-modal" role="dialog" aria-modal="true" aria-label={`${previewTask.id} 导出数据`} onClick={(event) => event.stopPropagation()}>
            <div className="export-preview-modal-head">
              <div>
                <span className="page-kicker">{previewRows.length.toLocaleString("zh-CN")} 张图片</span>
                <h2>{previewTask.id} 导出数据</h2>
              </div>
              <button className="icon-button" type="button" onClick={() => setPreviewTaskId("")}><X size={16} /></button>
            </div>
            <div className="export-preview-thumb-grid">
              {previewRows.map((asset) => (
                <div className="export-preview-thumb-card" key={asset.id}>
                  <div className="export-preview-thumb-image">
                    {asset.imageUrl ? <img src={asset.imageUrl} alt={asset.fileName} /> : <ImageIcon size={26} />}
                  </div>
                  <strong>{asset.fileName}</strong>
                  <small>{asset.batchName || "-"} · {asset.uploaderOrg || "-"}</small>
                  <span>{asset.classes?.join("、") || "-"} · {asset.objectCount} 框</span>
                </div>
              ))}
              {!previewRows.length && <div className="empty-state compact"><ImageIcon size={30} /><p>该任务没有可展示的导出样本。</p></div>}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
