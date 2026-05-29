import React, { useMemo, useState } from "react";
import {
  AlertTriangle, Building2, CheckCircle2, Cuboid, Database, Download, Eye, EyeOff, FileArchive, FileJson, Files,
  FolderOpen, Image as ImageIcon, LogIn, Plus, Search, ShieldCheck, Tag, Trash2, UploadCloud, UserPlus, X, XCircle,
} from "lucide-react";
import {
  Bar, BarChart, CartesianGrid, Cell, Legend, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";
import { CLASS_COLORS, sceneFromAttrs, valueFromAttrs } from "../utils/parser.js";
import StatusTag from "../shared/ui/StatusTag.jsx";
import KpiCard from "../shared/ui/KpiCard.jsx";
import { ROLE_OPTIONS } from "../domain/auth/permissions.js";
import { localDayKey } from "../domain/stats/dashboardStats.js";
import { DEFAULT_REVIEW_SAMPLE_PERCENT, nextReviewAssetId } from "../domain/review/reviewSampling.js";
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

function IngestView({ importForm, updateImportField, zipInputRef, folderInputRef, handleZipUpload, handleFolderUpload, handleFolderPick, parseState, stats, units, pendingBatchCount, canImport, currentUser }) {
  const parseSteps = [
    { label: "读取压缩包", done: parseState.progress >= 8 },
    { label: "匹配图片/标注/描述", done: parseState.progress >= 18 },
    { label: "解析 YOLO", done: parseState.progress >= 45 },
    { label: "写入待质检暂存区", done: parseState.progress >= 95 },
  ];
  return (
    <div className="ingest-workspace">
      <div className="kpi-grid management-kpis">
        <KpiCard icon={FolderOpen} label="待质检批次" value={(stats.pendingBatchCount || 0) + (parseState.status === "running" ? 1 : 0)} delta="解析后暂存，抽检通过才入库" tone="blue" />
        <KpiCard icon={Database} label="已入库批次" value={stats.inStockBatchCount || 0} delta="质检通过后可用" tone="green" />
        <KpiCard icon={ImageIcon} label="当前图片量" value={stats.totalImages || 0} delta={`源目录 ${stats.fullImages || 0}`} tone="purple" />
        <KpiCard icon={ShieldCheck} label="质检通过率" value={`${stats.passRate || 0}%`} delta="导入后自动统计" tone="teal" />
      </div>

      <div className="ingest-grid">
        <div className="panel ingest-upload-card">
          <div className="panel-header">
            <div><span className="page-kicker">创建批次</span><h2>填写来源信息</h2></div>
            <StatusTag status={parseState.status === "failed" ? "fail" : parseState.status === "success" ? "pass" : "editing"} label={parseState.status === "running" ? "解析中" : undefined} />
          </div>
          <div className="panel-body">
            <div className="form-grid-2">
              <div className="form-field"><label>批次名称</label><input value={importForm.batchName} onChange={(e) => updateImportField("batchName", e.target.value)} /></div>
              <div className="form-field">
                <label>上传单位</label>
                <select value={importForm.uploaderOrg} onChange={(e) => updateImportField("uploaderOrg", e.target.value)} disabled={currentUser?.role === "上传员" || !units.length}>
                  {units.map((unit) => <option key={unit.id || unit.name} value={unit.name}>{unit.name}</option>)}
                </select>
              </div>
            </div>
            <div className="upload-action-grid">
              <button className="upload-action-card primary" type="button" disabled={!canImport || !importForm.uploaderOrg} onClick={() => zipInputRef.current?.click()}>
                <span><FileArchive size={22} /></span>
                <strong>上传 zip</strong>
                <small>推荐上传方式，自动读取 images / labels / descriptions</small>
              </button>
              <button className="upload-action-card" type="button" disabled={!canImport || !importForm.uploaderOrg} onClick={handleFolderPick}>
                <span><FolderOpen size={22} /></span>
                <strong>选择文件夹</strong>
                <small>系统目录读取，保留本地目录结构</small>
              </button>
            </div>
            {!importForm.uploaderOrg && <div className="permission-hint"><AlertTriangle size={14} />请先选择上传单位</div>}
            {!canImport && <div className="permission-hint"><AlertTriangle size={14} />当前账号只有查看权限，不能导入解析数据。</div>}
            <input type="file" accept=".zip" ref={zipInputRef} onChange={(e) => handleZipUpload(e, importForm.uploaderOrg)} style={{ display: "none" }} />
            <input type="file" webkitdirectory="" directory="" ref={folderInputRef} onChange={handleFolderUpload} style={{ display: "none" }} />
            <div className="parse-progress-card">
              <div className="progress-title">
                <div>
                  <span>解析进度</span>
                  <strong>{parseState.message}</strong>
                </div>
                <b>{parseState.progress}%</b>
              </div>
              <div className="progress-track"><div className="progress-fill" style={{ width: `${parseState.progress}%` }} /></div>
              <div className="parse-step-row">
                {parseSteps.map((step, index) => (
                  <span className={step.done ? "done" : ""} key={step.label}>
                    <i>{index + 1}</i>
                    <em>{step.label}</em>
                    <CheckCircle2 size={13} />
                  </span>
                ))}
              </div>
            </div>
          </div>
        </div>

        <div className="panel structure-card">
          <div className="panel-header">
            <div><span className="page-kicker">目录要求</span><h2>可解析的数据结构</h2></div>
            <Files size={18} color="#94A3B8" />
          </div>
          <div className="panel-body">
            <div className="json-box"><pre>{`dataset.zip
├─ images/
│  ├─ 000001.jpg
│  └─ 000002.jpg
├─ labels/
│  ├─ classes.txt
│  ├─ 000001.txt
│  └─ 000002.txt
└─ descriptions/
│  ├─ 000001_desc.json
│  └─ 000002_desc.json`}</pre></div>
            <div className="structure-checks">
              <span><CheckCircle2 size={14} />图片、txt、_desc.json 按同名主文件名匹配</span>
              <span><CheckCircle2 size={14} />YOLO 格式：class_id x_center y_center width height</span>
              <span><CheckCircle2 size={14} />JSON 支持 image_attributes、annotations 与目标 attributes</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default IngestView;
