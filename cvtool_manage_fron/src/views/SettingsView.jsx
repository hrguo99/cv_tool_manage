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

function SettingsView({
  units,
  unitDraft,
  setUnitDraft,
  onAddUnit,
  onDeleteUnit,
  users,
  userDraft,
  setUserDraft,
  onAddUser,
  onUpdateUserRole,
  onUpdateUserUnit,
  onDeleteUser,
  rolePermissions,
  permissionLabels,
}) {
  const updateUserDraft = (field, value) => setUserDraft((current) => ({ ...current, [field]: value }));
  return (
    <div className="settings-page">
      <section className="panel settings-unit-panel">
        <div className="panel-header">
          <div>
            <span className="page-kicker">系统设置</span>
            <h2>单位管理</h2>
            <div className="subtitle">支持一级到四级单位录入；业务模块显示最后一级单位名称。</div>
          </div>
          <StatusTag status="parsed" label={`${units.length} 个单位`} />
        </div>
        <div className="panel-body settings-unit-grid">
          <div className="settings-unit-form">
            <div className="settings-form-title">
              <Building2 size={18} />
              <strong>新增上传单位</strong>
            </div>
            <div className="form-field">
              <label>一级单位</label>
              <input maxLength={24} value={unitDraft.level1 || ""} onChange={(event) => setUnitDraft((current) => ({ ...current, level1: event.target.value }))} placeholder="例如：集团 / 总队" />
            </div>
            <div className="form-field">
              <label>二级单位</label>
              <input maxLength={24} value={unitDraft.level2 || ""} onChange={(event) => setUnitDraft((current) => ({ ...current, level2: event.target.value }))} placeholder="例如：事业部 / 支队" />
            </div>
            <div className="form-field">
              <label>三级单位</label>
              <input maxLength={24} value={unitDraft.level3 || ""} onChange={(event) => setUnitDraft((current) => ({ ...current, level3: event.target.value }))} placeholder="例如：单位2" />
            </div>
            <div className="form-field">
              <label>四级单位</label>
              <input maxLength={24} value={unitDraft.level4 || ""} onChange={(event) => setUnitDraft((current) => ({ ...current, level4: event.target.value }))} placeholder="例如：分队 / 小组" />
            </div>
            <div className="form-field">
              <label>联系人 / 备注</label>
              <input maxLength={40} value={unitDraft.contact} onChange={(event) => setUnitDraft((current) => ({ ...current, contact: event.target.value }))} placeholder="数据负责人" />
            </div>
            <div className="form-field">
              <label>说明</label>
            <textarea maxLength={120} value={unitDraft.description} onChange={(event) => setUnitDraft((current) => ({ ...current, description: event.target.value }))} placeholder="用于记录上传单位来源和说明" />
            </div>
            <button className="primary-button" type="button" onClick={onAddUnit}><Plus size={14} />新增单位</button>
          </div>

          <div className="settings-unit-table">
            <div className="table-wrap">
              <table className="data-table polished-table">
                <thead><tr><th>显示单位</th><th>单位层级</th><th>联系人</th><th>状态</th><th>说明</th><th>操作</th></tr></thead>
                <tbody>
                  {units.map((unit) => (
                    <tr key={unit.id}>
                      <td><strong>{unit.name}</strong><small>{unit.id}</small></td>
                      <td>{unit.fullName || [unit.level1, unit.level2, unit.level3, unit.level4].filter(Boolean).join(" / ") || unit.name}</td>
                      <td>{unit.contact}</td>
                      <td><span className="status-tag green"><CheckCircle2 size={12} />{unit.status}</span></td>
                      <td>{unit.description}</td>
                      <td><button className="danger-icon-button" type="button" onClick={() => onDeleteUnit(unit.id)}><Trash2 size={14} /></button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </section>
      <section className="panel settings-permission-panel">
        <div className="panel-header">
          <div>
            <span className="page-kicker">权限管理</span>
            <h2>角色权限矩阵</h2>
            <div className="subtitle">本地演示版按角色控制菜单、按钮和关键操作；正式系统需要后端鉴权。</div>
          </div>
        </div>
        <div className="panel-body">
          <div className="permission-matrix">
            {ROLE_OPTIONS.map((role) => (
              <div className="permission-role-card" key={role}>
                <h3>{role}</h3>
                <div>
                  {Object.entries(permissionLabels).map(([key, label]) => (
                    <span className={rolePermissions[role]?.includes(key) ? "allowed" : ""} key={key}>
                      {rolePermissions[role]?.includes(key) ? <CheckCircle2 size={12} /> : <XCircle size={12} />}
                      {label}
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>
      <section className="panel settings-account-panel">
        <div className="panel-header">
          <div>
            <span className="page-kicker">{users.length} 个账号</span>
            <h2>账号与权限分配</h2>
            <div className="subtitle">管理员可以直接创建、删除账号，并通过角色分配功能权限；演示数据保存在当前浏览器。</div>
          </div>
        </div>
        <div className="panel-body settings-user-grid">
          <div className="settings-user-form">
            <div className="settings-form-title">
              <UserPlus size={18} />
              <strong>创建本地账号</strong>
            </div>
            <div className="form-field">
              <label>账号</label>
              <input value={userDraft.username} onChange={(event) => updateUserDraft("username", event.target.value)} placeholder="例如：operator01" />
            </div>
            <div className="form-field">
              <label>密码</label>
              <input type="password" value={userDraft.password} onChange={(event) => updateUserDraft("password", event.target.value)} placeholder="设置登录密码" />
            </div>
            <div className="form-field">
              <label>姓名</label>
              <input value={userDraft.name} onChange={(event) => updateUserDraft("name", event.target.value)} placeholder="展示姓名" />
            </div>
            <div className="form-field">
              <label>角色</label>
              <select value={userDraft.role} onChange={(event) => updateUserDraft("role", event.target.value)}>
                {ROLE_OPTIONS.map((role) => <option value={role} key={role}>{role}</option>)}
              </select>
            </div>
            <div className="form-field">
              <label>关联单位</label>
              <select value={userDraft.unitName || ""} onChange={(event) => updateUserDraft("unitName", event.target.value)}>
                {units.length ? units.map((unit) => <option value={unit.name} key={unit.id || unit.name}>{unit.name}</option>) : <option value="">请先添加单位</option>}
              </select>
            </div>
            <button className="primary-button" type="button" onClick={onAddUser}><UserPlus size={14} />创建账号</button>
          </div>

          <div className="settings-user-table">
            <div className="table-wrap">
              <table className="data-table polished-table">
                <thead><tr><th>姓名</th><th>账号</th><th>角色 / 权限</th><th>关联单位</th><th>创建时间</th><th>操作</th></tr></thead>
                <tbody>
                  {users.map((user) => (
                    <tr key={user.id}>
                      <td><strong>{user.name}</strong><small>{user.id}</small></td>
                      <td>{user.username}</td>
                      <td>
                        <select className="inline-role-select" value={user.role} onChange={(event) => onUpdateUserRole(user.id, event.target.value)}>
                          {ROLE_OPTIONS.map((role) => <option value={role} key={role}>{role}</option>)}
                        </select>
                        <small>{(rolePermissions[user.role] || []).length} 项权限</small>
                      </td>
                      <td>
                        <select className="inline-role-select" value={user.unitName || ""} onChange={(event) => { console.log("UNIT CHANGE:", user.id, event.target.value); onUpdateUserUnit(user.id, event.target.value); }}>
                          {units.length ? units.map((unit) => <option value={unit.name} key={unit.id || unit.name}>{unit.name}</option>) : <option value="">-</option>}
                        </select>
                      </td>
                      <td>{user.createdAt || "-"}</td>
                      <td><button className="danger-icon-button" type="button" onClick={() => onDeleteUser(user.id)}><Trash2 size={14} /></button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}

export default SettingsView;
