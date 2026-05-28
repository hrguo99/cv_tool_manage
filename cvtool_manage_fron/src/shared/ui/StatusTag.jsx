import { AlertTriangle, CheckCircle2, Edit3, XCircle } from "lucide-react";

const STATUS_META = {
  pass: { label: "通过", cls: "green", icon: CheckCircle2 },
  warning: { label: "告警", cls: "amber", icon: AlertTriangle },
  fail: { label: "失败", cls: "red", icon: XCircle },
  parsed: { label: "已解析", cls: "green", icon: CheckCircle2 },
  stocked: { label: "已入库", cls: "green", icon: CheckCircle2 },
  pending_review: { label: "待人工质检", cls: "amber", icon: AlertTriangle },
  review_passed: { label: "抽检通过", cls: "green", icon: CheckCircle2 },
  sampled_pass: { label: "已抽检通过", cls: "green", icon: CheckCircle2 },
  rejected_deleted: { label: "已驳回删除", cls: "red", icon: XCircle },
  complete: { label: "完成", cls: "green", icon: CheckCircle2 },
  editing: { label: "编辑中", cls: "blue", icon: Edit3 },
  matched: { label: "匹配", cls: "green", icon: CheckCircle2 },
};

export default function StatusTag({ status, label }) {
  const meta = STATUS_META[status] || STATUS_META.parsed;
  const Icon = meta.icon;
  return <span className={`status-tag ${meta.cls}`}><Icon size={12} />{label || meta.label}</span>;
}
