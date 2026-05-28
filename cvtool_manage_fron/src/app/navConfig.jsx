import { Cuboid, Database, Download, Home, Settings2, UploadCloud } from "lucide-react";
import { hasPermission } from "../domain/auth/permissions.js";

export const NAV_ITEMS = [
  { id: "overview", label: "总览", icon: Home, permission: "view_overview" },
  { id: "ingest", label: "导入批次", icon: UploadCloud, permission: "view_ingest" },
  { id: "assets", label: "数据资产", icon: Database, permission: "view_assets" },
  { id: "datasets", label: "数据集版本", icon: Cuboid, permission: "view_datasets" },
  { id: "exports", label: "导出任务", icon: Download, permission: "view_exports" },
  { id: "settings", label: "系统设置", icon: Settings2, permission: "view_settings" },
];

export function allowedNavItemsForUser(user) {
  return NAV_ITEMS.filter((item) => hasPermission(user, item.permission));
}
