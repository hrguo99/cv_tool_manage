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

function AuthView({ authForm, setAuthForm, onLogin }) {
  const [showPassword, setShowPassword] = useState(false);
  const update = (field, value) => setAuthForm((current) => ({ ...current, [field]: value }));
  return (
    <main className="auth-page">
      <section className="auth-stage" aria-label="登录">
        <div className="auth-visual">
          <div className="auth-visual-copy">
            <h2>CV训练数据管理平台</h2>
            <p>数据导入、人工质检、资产管理、数据集构建与导出任务的一体化工作台。</p>
          </div>
          <div className="auth-holo-frame">
            <div className="auth-cube-scene">
              <div className="auth-cube">
                <i className="face front" />
                <i className="face back" />
                <i className="face right" />
                <i className="face left" />
                <i className="face top" />
                <i className="face bottom" />
              </div>
            </div>
            <div className="auth-holo-lines">
              <span />
              <span />
              <span />
              <span />
            </div>
          </div>
        </div>

        <section className="auth-card">
          <div className="auth-heading">
            <h1>账号登录</h1>
          </div>
          <form className="auth-form" onSubmit={(event) => { event.preventDefault(); onLogin(); }}>
            <div className="form-field">
              <label>账号</label>
              <input value={authForm.username} onChange={(event) => update("username", event.target.value)} placeholder="请输入账号" autoComplete="username" />
            </div>
            <div className="form-field">
              <label>密码</label>
              <div className="auth-password-field">
                <input type={showPassword ? "text" : "password"} value={authForm.password} onChange={(event) => update("password", event.target.value)} placeholder="请输入密码" autoComplete="current-password" />
                <button type="button" aria-label={showPassword ? "隐藏密码" : "显示密码"} onClick={() => setShowPassword((current) => !current)}>
                  {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                </button>
              </div>
            </div>
            <button className="primary-button auth-submit" type="submit">
              <LogIn size={15} />
              登录
            </button>
          </form>
        </section>
      </section>
    </main>
  );
}

export default AuthView;
