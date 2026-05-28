export const ROLE_OPTIONS = ["管理员", "数据管理员", "上传员", "质检员", "导出人员"];

export const ROLE_PERMISSION_LABELS = {
  view_overview: "查看总览",
  view_ingest: "查看导入批次",
  view_assets: "查看数据资产",
  view_datasets: "查看数据集版本",
  view_exports: "查看导出任务",
  view_settings: "查看系统设置",
  import_data: "导入解析数据",
  asset_edit: "编辑资产属性",
  asset_delete: "删除资产",
  batch_delete: "删除批次",
  review_batch: "人工抽检入库",
  dataset_manage: "构建数据集版本",
  export_data: "执行导出",
  settings_manage: "管理单位和账号",
};

export const ROLE_PERMISSIONS = {
  管理员: Object.keys(ROLE_PERMISSION_LABELS),
  数据管理员: ["view_overview", "view_ingest", "view_assets", "view_datasets", "view_exports", "import_data", "asset_edit", "asset_delete", "batch_delete", "dataset_manage", "export_data"],
  上传员: ["view_overview", "view_ingest", "import_data"],
  质检员: ["view_overview", "view_ingest", "view_assets", "asset_edit", "review_batch"],
  导出人员: ["view_overview", "view_assets", "view_exports", "export_data"],
};

// NOTE: 本地模式的后门账户，实际生产中应删除此功能
export const DEFAULT_AUTH_USER = {
  id: "USER-ADMIN",
  username: "admin",
  // 密码应通过环境变量配置，不应硬编码在源码中
  _password_env: "VITE_DEFAULT_PASSWORD",
  name: "管理员",
  role: "管理员",
  unitName: "",
  createdAt: "系统内置",
};

// 获取默认密码，从环境变量或使用警告值
export function getDefaultPassword() {
  const envPassword = import.meta.env.VITE_DEFAULT_PASSWORD;
  if (envPassword) return envPassword;
  console.warn("警告: 使用默认后门密码，请通过 VITE_DEFAULT_PASSWORD 环境变量配置");
  return "admin123"; // 仅用于开发环境
}

export function permissionsForRole(role) {
  return ROLE_PERMISSIONS[role] || ROLE_PERMISSIONS["导出人员"];
}

export function hasPermission(user, permission) {
  if (!permission) return true;
  if (!user) return false;
  // When using backend mode, permissions are directly attached to user object
  if (user.permissions && Array.isArray(user.permissions)) {
    return user.permissions.includes(permission);
  }
  // Fallback to role-based lookup for local mode
  return permissionsForRole(user.role).includes(permission);
}
