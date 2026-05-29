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

function OverviewView({ stats, batches, assets, datasetVersions, exportTasks, trendData, trendByUnitData, envDistribution, classImageDistribution, setActiveView }) {
  const [trendRange, setTrendRange] = useState(30);
  const [trendMode, setTrendMode] = useState("dailyByUnit");
  const [categoryMetric, setCategoryMetric] = useState("images");
  const [categoryTop, setCategoryTop] = useState(10);
  const [environmentMetric, setEnvironmentMetric] = useState("environment");

  const assetItems = assets?.items ?? assets ?? [];

  const recentBatches = batches.slice(0, 5).map((b) => {
    // Use backend data directly - imageCount from batch, pass rate from review sampling
    const imageCount = b.imageCount ?? 0;
    // Use review sampling results for pass rate (passedSampleCount / sampleCount)
    const passCount = b.passedSampleCount ?? b.parsedPassCount ?? 0;
    const sampleCount = b.sampleCount ?? 0;
    const passRateValue = sampleCount > 0
      ? Math.round((passCount / sampleCount) * 10000) / 100
      : (imageCount > 0 ? Math.round((passCount / imageCount) * 10000) / 100 : 0);
    return { ...b, imageCount, passRate: imageCount ? `${passRateValue}%` : "-", passRateValue };
  });

  const abnormalCount = ((stats?.qualityCounts?.warning || 0) + (stats?.qualityCounts?.fail || 0));

  // Backend trend-by-unit data for dailyByUnit and unitTotal modes
  const trendByUnitUnits = trendByUnitData?.units || [];
  const trendByUnitRows = trendByUnitData?.data || [];
  const visibleTrendByUnit = trendByUnitRows.slice(-trendRange);

  // Build legend items from backend units (not derived from assetItems)
  const trendLegendItems = trendByUnitUnits.map((name, index) => ({
    name,
    key: `unit_${index}`,
    color: CLASS_COLORS[index % CLASS_COLORS.length],
  }));

  // For selectedRangeTotal and chart data, use appropriate data source based on mode
  const backendTrendForTotal = trendData.slice(-trendRange);
  const selectedRangeTotal = trendMode === "dailyTotal"
    ? backendTrendForTotal.reduce((sum, row) => sum + (row.total || 0), 0)
    : visibleTrendByUnit.reduce((sum, row) => sum + (row.total || 0), 0);

  // Chart rows depend on mode
  const trendChartRows = trendMode === "dailyTotal"
    ? backendTrendForTotal.filter((row) => row.total > 0).length
      ? backendTrendForTotal.filter((row) => row.total > 0)
      : backendTrendForTotal
    : (trendMode === "dailyByUnit"
      ? visibleTrendByUnit
      : visibleTrendByUnit); // unitTotal uses same data, just aggregated differently

  // Legend items that have data
  const activeTrendLegendItems = trendLegendItems.filter((item) =>
    visibleTrendByUnit.some((row) => Number(row[item.key]) > 0)
  );

  // Active trend rows (days with imports) for summary
  const activeTrendRows = visibleTrendByUnit.filter((row) => row.total > 0);

  // Unit summary for unitTotal mode - sum up from backend data
  const trendUnitSummaryRows = trendByUnitUnits
    .map((name, index) => ({
      name,
      value: visibleTrendByUnit.reduce((sum, row) => sum + (Number(row[`unit_${index}`]) || 0), 0),
      color: CLASS_COLORS[index % CLASS_COLORS.length],
    }))
    .filter((item) => item.value > 0);

  const topTrendUnit = trendUnitSummaryRows[0];

  const trendSubtitle = trendMode === "dailyTotal"
    ? "只展示有导入记录的日期，统计每天一共导入多少张"
    : trendMode === "unitTotal"
      ? "统计当前时间范围内每个单位一共导入多少张"
      : "只展示有导入记录的日期，按上传单位并列比较";
  const environmentOptions = [
    { id: "environment", label: "环境", keys: ["环境", "environment"] },
    { id: "weather", label: "天气", keys: ["weather", "天气"] },
    { id: "time_of_day", label: "光照", keys: ["光照", "time_of_day", "light"] },
  ];
  const activeEnvironment = environmentOptions.find((item) => item.id === environmentMetric) || environmentOptions[0];

  // Use backend distribution if available, otherwise fallback to local computation
  const backendEnvRows = envDistribution?.[environmentMetric];
  const environmentMap = backendEnvRows
    ? new Map(backendEnvRows.map((item) => [item.name, item.value]))
    : new Map();
  if (!backendEnvRows) {
    // Fallback: compute from local assets
    assetItems.forEach((asset) => {
      const attrs = asset.attrs || {};
      const nested = attrs.image_attributes && typeof attrs.image_attributes === "object" ? attrs.image_attributes : {};
      const value = valueFromAttrs(attrs, activeEnvironment.keys, valueFromAttrs(nested, activeEnvironment.keys, "")) || "未填写";
      environmentMap.set(value, (environmentMap.get(value) || 0) + 1);
    });
  }
  const environmentTotal = Array.from(environmentMap.values()).reduce((sum, value) => sum + value, 0);
  const environmentPercentBase = Math.max(environmentTotal, 1);
  const environmentRows = Array.from(environmentMap.entries()).map(([name, value], index) => ({
    name,
    value,
    percent: Math.round((value / environmentPercentBase) * 10000) / 100,
    color: CLASS_COLORS[index % CLASS_COLORS.length],
  })).sort((a, b) => b.value - a.value);
  // Always show "未填写" as its own row, not grouped into "其他"
  const unfilledRow = environmentRows.find((r) => r.name === "未填写");
  const filledRows = environmentRows.filter((r) => r.name !== "未填写");
  const visibleFilledRows = filledRows.slice(0, 5);
  const hiddenFilledCount = filledRows.slice(5).reduce((sum, item) => sum + item.value, 0);
  const visibleEnvironmentRows = unfilledRow
    ? [...visibleFilledRows, unfilledRow]
    : visibleFilledRows;
  const hiddenEnvironmentCount = hiddenFilledCount;
  if (hiddenEnvironmentCount > 0) {
    visibleEnvironmentRows.push({
      name: "其他",
      value: hiddenEnvironmentCount,
      percent: Math.round((hiddenEnvironmentCount / environmentPercentBase) * 10000) / 100,
      color: CLASS_COLORS[visibleEnvironmentRows.length % CLASS_COLORS.length],
    });
  }

  // Use backend class image distribution if available
  const classImageRows = classImageDistribution
    ? classImageDistribution.map((item) => ({ name: item.name, value: item.value }))
    : [];
  const classObjectRows = (stats?.classDistribution || []).map((item) => ({ name: item.name, value: item.value }));
  const rawCategoryRows = (categoryMetric === "images" ? classImageRows : classObjectRows).sort((a, b) => b.value - a.value);
  const categoryTotal = Math.max(rawCategoryRows.reduce((sum, item) => sum + item.value, 0), 1);
  const categoryRows = rawCategoryRows.map((item, index) => ({
    ...item,
    percent: Math.round((item.value / categoryTotal) * 10000) / 100,
    color: CLASS_COLORS[index % CLASS_COLORS.length],
  }));
  const maxCategoryValue = Math.max(...categoryRows.map((item) => item.value), 1);
  const qualityRows = [
    { name: "通过", value: stats?.qualityCounts?.pass || 0, color: "#10B981" },
    { name: "待复核", value: stats?.qualityCounts?.warning || 0, color: "#F59E0B" },
    { name: "失败", value: stats?.qualityCounts?.fail || 0, color: "#EF4444" },
  ];
  const qualityTotal = Math.max(qualityRows.reduce((sum, item) => sum + item.value, 0), 1);
  const unitRows = [...(stats?.orgDistribution || [])].sort((a, b) => b.value - a.value).map((item, index) => ({
    ...item,
    color: CLASS_COLORS[index % CLASS_COLORS.length],
    percent: Math.round((item.value / Math.max(stats?.totalImages || 1, 1)) * 10000) / 100,
  }));
  const maxUnitValue = Math.max(...unitRows.map((item) => item.value), 1);
  const kpiCards = [
    { icon: ImageIcon, label: "总图片量", value: stats?.totalImages || 0, delta: "来自真实导入资产", tone: "blue" },
    { icon: Tag, label: "标注框", value: stats?.totalObjects || 0, delta: `${stats?.classStats?.length || 0} 个类别`, tone: "purple" },
    { icon: Database, label: "导入批次", value: stats?.batchCount || 0, delta: "本地持久化批次", tone: "green" },
    { icon: Cuboid, label: "数据集版本", value: datasetVersions.length || 0, delta: "保留构建入口", tone: "amber" },
    { icon: Download, label: "导出任务", value: exportTasks.length || 0, delta: "可查看导出明细", tone: "teal" },
    { icon: ShieldCheck, label: "质检异常", value: abnormalCount || 0, delta: `通过率 ${stats?.passRate || 0}%`, tone: "red" },
  ];
  const quickActions = [
    { icon: UploadCloud, title: "导入数据", desc: "上传图片 / ZIP", view: "ingest", tone: "blue" },
    { icon: Database, title: "查看资产", desc: "筛选图像与属性", view: "assets", tone: "green" },
    { icon: Download, title: "导出数据", desc: "导出 YOLO / JSON", view: "exports", tone: "purple" },
    { icon: FileJson, title: "查看版本", desc: "构建训练集", view: "datasets", tone: "cyan" },
  ];
  const activityStorageKey = "cv_dashboard_cleared_activity_keys";
  const [clearedActivityKeys, setClearedActivityKeys] = useState(() => {
    if (typeof window === "undefined") return [];
    try {
      const parsed = JSON.parse(window.localStorage.getItem(activityStorageKey) || "[]");
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });
  const clearedActivityKeySet = useMemo(() => new Set(clearedActivityKeys), [clearedActivityKeys]);
  const activitySourceItems = useMemo(() => {
    const imageCountByBatch = new Map();
    assetItems.forEach((asset) => {
      if (!asset.batchId) return;
      imageCountByBatch.set(asset.batchId, (imageCountByBatch.get(asset.batchId) || 0) + 1);
    });
    const toTimestamp = (value) => {
      const time = value ? new Date(value).getTime() : 0;
      return Number.isFinite(time) ? time : 0;
    };
    return [
      ...batches.map((batch) => {
        const time = batch.createdAt || batch.updatedAt || "";
        const imageCount = imageCountByBatch.get(batch.id) || batch.imageCount || 0;
        return {
          key: `batch:${batch.id}:${time}`,
          icon: Database,
          title: `批次 ${batch.name} 已解析`,
          desc: `${imageCount.toLocaleString("zh-CN")} 张图片 · 上传单位 ${batch.uploaderOrg || "-"}`,
          time: time || "-",
          timestamp: toTimestamp(time),
          tone: "green",
        };
      }),
      ...exportTasks.map((task) => {
        const time = task.createdAt || task.exportTime || "";
        return {
          key: `export:${task.id}:${time}`,
          icon: Download,
          title: `导出任务 ${task.id} 已生成`,
          desc: `${(task.assetCount || 0).toLocaleString("zh-CN")} 张图片 · ${task.fileName || "导出文件"}`,
          time: time || "-",
          timestamp: toTimestamp(time),
          tone: "blue",
        };
      }),
      ...datasetVersions.map((version) => {
        const time = version.createdAt || version.savedAt || version.saved_at || "";
        return {
          key: `dataset:${version.id || version.version || version.manifest?.version}:${time}`,
          icon: Cuboid,
          title: `数据集版本 ${version.manifest?.version || version.version || version.id} 已保存`,
          desc: `${(version.manifest?.selected_image_count || version.manifest?.train_count || 0).toLocaleString("zh-CN")} 张样本`,
          time: time || "-",
          timestamp: toTimestamp(time),
          tone: "purple",
        };
      }),
    ].sort((a, b) => b.timestamp - a.timestamp).slice(0, 60);
  }, [assets, batches, datasetVersions, exportTasks]);
  const activityItems = activitySourceItems.filter((item) => !clearedActivityKeySet.has(item.key));
  const handleClearActivities = () => {
    const nextKeys = [...new Set([...clearedActivityKeys, ...activitySourceItems.map((item) => item.key)])].slice(-240);
    setClearedActivityKeys(nextKeys);
    if (typeof window !== "undefined") {
      window.localStorage.setItem(activityStorageKey, JSON.stringify(nextKeys));
    }
  };
  return (
    <div className="dashboard-page">
      <div className="kpi-grid dashboard-kpis">
        {kpiCards.map((card) => <KpiCard key={card.label} {...card} />)}
      </div>

      <div className="dashboard-main-grid" style={{ order: 2 }}>
        <div className="panel chart-panel overview-trend-card">
          <div className="chart-card-header">
            <div className="chart-title">
              <h3>导入分布</h3>

            </div>
            <div className="chart-actions">
              <div className="metric-switch" role="group" aria-label="导入分布统计方式">
                <button type="button" className={trendMode === "dailyByUnit" ? "active" : ""} onClick={() => setTrendMode("dailyByUnit")}>每日单位</button>
                <button type="button" className={trendMode === "dailyTotal" ? "active" : ""} onClick={() => setTrendMode("dailyTotal")}>每日总量</button>
                <button type="button" className={trendMode === "unitTotal" ? "active" : ""} onClick={() => setTrendMode("unitTotal")}>单位汇总</button>
              </div>
              <select className="mini-select" value={trendRange} onChange={(event) => setTrendRange(Number(event.target.value))}>
                <option value={7}>近7天</option>
                <option value={14}>近14天</option>
                <option value={30}>近30天</option>
              </select>
            </div>
          </div>
          <ResponsiveContainer width="100%" height={260}>
            <BarChart
              data={trendMode === "unitTotal" ? trendUnitSummaryRows : trendChartRows}
              layout={trendMode === "unitTotal" ? "vertical" : "horizontal"}
              margin={{ left: trendMode === "unitTotal" ? 18 : 0, right: 8, top: 14, bottom: 0 }}
              barGap={trendMode === "dailyByUnit" ? 8 : 6}
              barCategoryGap={trendMode === "dailyByUnit" ? "34%" : "28%"}
            >
              <defs>
                <linearGradient id="trendTotalGradient" x1="0" x2="0" y1="0" y2="1">
                  <stop offset="0%" stopColor="#2563EB" stopOpacity="0.95" />
                  <stop offset="100%" stopColor="#93C5FD" stopOpacity="0.82" />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
              {trendMode === "unitTotal" ? (
                <>
                  <XAxis type="number" tick={{ fontSize: 11 }} axisLine={false} tickLine={false} allowDecimals={false} />
                  <YAxis type="category" dataKey="name" width={88} tick={{ fontSize: 11 }} axisLine={false} tickLine={false} />
                </>
              ) : (
                <>
                  <XAxis dataKey="date" tick={{ fontSize: 11 }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 11 }} axisLine={false} tickLine={false} allowDecimals={false} />
                </>
              )}
              <Tooltip formatter={(value, name) => [Number(value).toLocaleString("zh-CN"), name]} cursor={{ fill: "rgba(37,99,235,0.06)" }} />
              <Legend iconSize={8} wrapperStyle={{ fontSize: 12 }} />
              {trendMode === "dailyTotal" && <Bar dataKey="total" name="每日导入量" fill="url(#trendTotalGradient)" radius={[5, 5, 0, 0]} maxBarSize={38} />}
              {trendMode === "dailyByUnit" && activeTrendLegendItems.map((item) => (
                <Bar key={item.key} dataKey={item.key} name={item.name} fill={item.color} radius={[5, 5, 0, 0]} maxBarSize={26} />
              ))}
              {trendMode === "unitTotal" && (
                <Bar dataKey="value" name="单位导入量" radius={[0, 5, 5, 0]} maxBarSize={26}>
                  {trendUnitSummaryRows.map((item) => <Cell key={item.name} fill={item.color} />)}
                </Bar>
              )}
            </BarChart>
          </ResponsiveContainer>
          <div className="trend-summary-strip">
            <span>选中范围 <strong>{selectedRangeTotal.toLocaleString("zh-CN")}</strong> 张</span>
            <span>有导入 <strong>{activeTrendRows.length}</strong> 天</span>
            <span>主要单位 <strong>{topTrendUnit?.name || "-"}</strong></span>
          </div>
        </div>

        <div className="panel chart-panel overview-donut-card">
          <div className="chart-card-header">
            <div className="chart-title">
              <h3>环境属性分布</h3>

            </div>
            <select className="mini-select" value={environmentMetric} onChange={(event) => setEnvironmentMetric(event.target.value)}>
              {environmentOptions.map((item) => <option value={item.id} key={item.id}>{item.label}</option>)}
            </select>
          </div>
          <div className="donut-layout">
            <div className="donut-chart-wrap">
              {visibleEnvironmentRows.length ? (
                <ResponsiveContainer width="100%" height={190}>
                  <PieChart>
                    <Pie data={visibleEnvironmentRows} dataKey="value" nameKey="name" innerRadius={58} outerRadius={86} paddingAngle={visibleEnvironmentRows.length > 1 ? 3 : 0} isAnimationActive={false}>
                      {visibleEnvironmentRows.map((item) => <Cell key={item.name} fill={item.color} />)}
                    </Pie>
                    <Tooltip formatter={(value, name) => [Number(value).toLocaleString("zh-CN"), name]} />
                  </PieChart>
                </ResponsiveContainer>
              ) : <div className="empty-state compact environment-empty-state"><Database size={28} /><p>暂无环境属性数据</p></div>}
              {visibleEnvironmentRows.length ? (
                <div className="donut-center">
                  <span>总计</span>
                  <strong>{environmentTotal.toLocaleString("zh-CN")}</strong>
                </div>
              ) : null}
            </div>
            <div className="donut-legend">
              {visibleEnvironmentRows.map((item) => (
                <div className="donut-legend-row" key={item.name}>
                  <span className="legend-dot" style={{ background: item.color }} />
                  <span>{item.name}</span>
                  <strong>{item.value.toLocaleString("zh-CN")}</strong>
                  <em>{item.percent}%</em>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="panel overview-quick-card">
          <div className="panel-header">
            <h2>快捷操作</h2>
          </div>
          <div className="panel-body quick-action-list">
            {quickActions.map((item) => {
              const Icon = item.icon;
              return (
                <button className={`quick-action-item ${item.tone}`} type="button" key={item.title} onClick={() => setActiveView(item.view)}>
                  <span><Icon size={18} /></span>
                  <div><strong>{item.title}</strong><small>{item.desc}</small></div>
                </button>
              );
            })}
          </div>
        </div>

      </div>

      <div className="dashboard-category-unit-grid" style={{ order: 1 }}>
        <div className="panel chart-panel overview-category-card">
          <div className="chart-card-header">
            <div className="chart-title">
              <h3>类别分布</h3>

            </div>
            <div className="chart-actions">
              <div className="metric-switch" role="group" aria-label="类别分布统计口径">
                <button type="button" className={categoryMetric === "images" ? "active" : ""} onClick={() => setCategoryMetric("images")}>图片量</button>
                <button type="button" className={categoryMetric === "objects" ? "active" : ""} onClick={() => setCategoryMetric("objects")}>标注框</button>
              </div>
            </div>
          </div>
          <div className="category-bars">
            {categoryRows.length ? categoryRows.map((item) => (
              <div className="category-row" key={item.name}>
                <div className="category-name">
                  <span className="legend-dot" style={{ background: item.color }} />
                  <strong>{item.name}</strong>
                </div>
                <div className="category-track">
                  <span
                    className="category-fill"
                    style={{
                      width: `${Math.max((item.value / maxCategoryValue) * 100, 4)}%`,
                      background: `linear-gradient(90deg, ${item.color}, #93C5FD)`,
                    }}
                  />
                </div>
                <div className="category-stats">
                  <strong>{item.value.toLocaleString("zh-CN")}</strong>
                  <span>{item.percent}%</span>
                </div>
              </div>
            )) : <div className="empty-state compact"><Tag size={28} /><p>暂无类别统计</p></div>}
          </div>
        </div>

        <div className="panel chart-panel overview-unit-card">
          <div className="chart-card-header">
            <div className="chart-title">
              <h3>上传单位分布</h3>

            </div>
          </div>
          <div className="unit-bars">
            {unitRows.length ? unitRows.map((item) => (
              <div className="unit-bar-row" key={item.name}>
                <div>
                  <span className="legend-dot" style={{ background: item.color }} />
                  <strong>{item.name}</strong>
                </div>
                <div className="unit-bar-track">
                  <span style={{ width: `${Math.max((item.value / maxUnitValue) * 100, 4)}%`, background: `linear-gradient(90deg, ${item.color}, #60A5FA)` }} />
                </div>
                <em>{item.value.toLocaleString("zh-CN")} 张 · {item.percent}%</em>
              </div>
            )) : <div className="empty-state compact"><Building2 size={28} /><p>暂无上传单位统计</p></div>}
          </div>
        </div>
      </div>

      <div className="dashboard-lower-grid" style={{ order: 3 }}>
        <div className="panel overview-table-panel">
          <div className="panel-header">
            <div><h2>最新导入批次</h2><div className="subtitle">最近5个导入批次的状态</div></div>
            <button className="link-button" onClick={() => setActiveView("ingest")}>查看全部 →</button>
          </div>
          <div className="panel-body">
            <div className="table-wrap">
              <table className="data-table polished-table overview-latest-table">
                <thead><tr><th>批次名称</th><th>上传单位</th><th>图片数量</th><th>质检通过率</th><th>状态</th><th>操作</th></tr></thead>
                <tbody>
                  {recentBatches.map((b) => (
                    <tr key={b.id}>
                      <td><strong>{b.name}</strong><small>{b.id}</small></td>
                      <td>{b.uploaderOrg}</td>
                      <td>{b.imageCount.toLocaleString("zh-CN")}</td>
                      <td>
                        <div className="batch-quality">
                          <strong>{b.passRate}</strong>
                          <span className="quality-meter"><i style={{ width: `${b.passRateValue}%` }} /></span>
                        </div>
                      </td>
                      <td><StatusTag status={b.stockStatus === "已入库" ? "pass" : b.stockStatus === "未入库" ? "editing" : "editing"} label={b.stockStatus} /></td>
                      <td><button className="link-button" type="button" onClick={() => setActiveView("ingest")}>查看</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {!recentBatches.length && <div className="empty-state compact"><Database size={28} /><p>暂无导入批次</p></div>}
          </div>
        </div>

        <div className="dashboard-side-stack">
          <div className="panel overview-activity-card">
            <div className="panel-header">
              <h2>近期动态</h2>
              <div className="activity-header-actions">
                <button className="link-button" type="button" onClick={handleClearActivities} disabled={!activityItems.length}>清空</button>
                <button className="link-button" type="button" onClick={() => setActiveView("ingest")}>全部 →</button>
              </div>
            </div>
            <div className="panel-body activity-list">
              {activityItems.length ? activityItems.map((item) => {
                const Icon = item.icon;
                return (
                  <div className={`activity-row ${item.tone}`} key={item.key}>
                    <span><Icon size={15} /></span>
                    <div><strong>{item.title}</strong><small>{item.desc}</small></div>
                    <em>{item.time}</em>
                  </div>
                );
              }) : <div className="empty-state compact"><Database size={28} /><p>暂无近期动态</p></div>}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default OverviewView;
