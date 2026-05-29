import { useCallback } from "react";
import { useAuthContext } from "../contexts/AuthContext.jsx";
import { useDataContext } from "../contexts/DataContext.jsx";
import { useUIContext } from "../contexts/UIContext.jsx";
import {
  deleteAssetInBackend,
  deleteBatchInBackend,
  updateAssetInBackend,
  createUnitInBackend,
  deleteUnitInBackend,
  createUserInBackend,
  updateUserInBackend,
  deleteUserInBackend,
  loadUnitsFromBackend,
  loadUsersFromBackend,
  loadBatchesFromBackend,
} from "../services/apiClient.js";
import { isBackendEnabled } from "../services/apiClient.js";
import { nowText } from "../utils/parser.js";
import { hasPermission, ROLE_OPTIONS } from "../domain/auth/permissions.js";

export function useDataOperations() {
  const { currentUser, authState, setAuthState } = useAuthContext();
  const { deleteAsset: contextDeleteAsset, deleteBatch: contextDeleteBatch, updateAsset: contextUpdateAsset, addUnit: contextAddUnit, deleteUnit: contextDeleteUnit, addUser: contextAddUser, assets, setBatches, setAssetPage, setPendingBatches, setPendingAssets, setAssets, setUnits, units } = useDataContext();
  const { notify } = useUIContext();

  const can = useCallback((permission) => {
    return hasPermission(currentUser, permission);
  }, [currentUser]);

  const requirePermission = useCallback((permission, deniedMessage = "当前账号没有该操作权限") => {
    if (can(permission)) return true;
    notify(deniedMessage);
    return false;
  }, [can, notify]);

  const deleteAsset = useCallback((assetId) => {
    if (!requirePermission("asset_delete", "当前账号没有删除资产权限")) return;
    const assetItems = assets.items || assets;
    const asset = assetItems.find((a) => a.id === assetId);
    if (asset?.imageUrl?.startsWith("blob:")) URL.revokeObjectURL(asset.imageUrl);
    const usingBackend = isBackendEnabled();
    if (usingBackend) {
      deleteAssetInBackend(assetId).catch((e) => console.error('Failed to delete asset:', e));
    }
    contextDeleteAsset(assetId);
    notify("样本已删除");
  }, [requirePermission, assets, contextDeleteAsset, notify]);

  const deleteBatch = useCallback((batchId) => {
    if (!requirePermission("batch_delete", "当前账号没有删除批次权限")) return;
    const assetItems = assets.items || assets;
    const related = assetItems.filter((a) => a.batchId === batchId);
    related.forEach((a) => { if (a.imageUrl?.startsWith("blob:")) URL.revokeObjectURL(a.imageUrl); });
    const usingBackend = isBackendEnabled();
    if (usingBackend) {
      deleteBatchInBackend(batchId)
        .then(async () => {
          const [batchesRes, pendingBatchesRes] = await Promise.all([
            loadBatchesFromBackend({ page: 1 }),
            loadBatchesFromBackend({ page: 1, stockStatus: "未入库" }),
          ]);
          if (batchesRes.items?.length) setBatches(batchesRes.items);
          else setBatches([]);
          setAssetPage(1);
          if (pendingBatchesRes.items?.length) setPendingBatches(pendingBatchesRes.items);
          else setPendingBatches([]);
        })
        .catch((e) => console.error('Failed to delete batch:', e));
      return;
    }
    contextDeleteBatch(batchId);
    notify(`已删除批次及 ${related.length} 条资产`);
  }, [requirePermission, assets, contextDeleteBatch, notify, setBatches, setAssetPage, setPendingBatches]);

  const updateAsset = useCallback((assetId, updates) => {
    if (!requirePermission("asset_edit", "当前账号没有编辑资产权限")) return;
    const usingBackend = isBackendEnabled();
    if (usingBackend) {
      updateAssetInBackend(assetId, updates).catch((e) => console.error('Failed to update asset:', e));
    }
    contextUpdateAsset(assetId, updates);
    notify("样本信息已更新");
  }, [requirePermission, notify, contextUpdateAsset]);

  const normalizeUnitDraft = useCallback((draft = {}) => {
    return ["level1", "level2", "level3", "level4"].map((key) => `${draft[key] || ""}`.trim().replace(/\s+/g, " "));
  }, []);

  const unitHierarchy = useCallback((unit = {}) => {
    const levels = [unit.level1, unit.level2, unit.level3, unit.level4]
      .map((item) => `${item || ""}`.trim())
      .filter(Boolean);
    return unit.fullName || levels.join(" / ") || unit.name || "";
  }, []);

  const addUnit = useCallback((unitDraft) => {
    if (!requirePermission("settings_manage", "当前账号没有系统设置管理权限")) return;
    const [level1, level2, level3, level4] = normalizeUnitDraft(unitDraft);
    const rawLevels = [level1, level2, level3, level4];
    const firstEmptyIndex = rawLevels.findIndex((level) => !level);
    const hasSkippedLevel = firstEmptyIndex >= 0 && rawLevels.slice(firstEmptyIndex + 1).some(Boolean);
    if (hasSkippedLevel) { notify("单位层级不能跳级，请按一级到四级连续填写"); return; }
    if (rawLevels.some((level) => level.length > 24)) { notify("每级单位名称最多 24 个字符"); return; }
    if (rawLevels.some((level) => /[\\/]/.test(level))) { notify("单位名称不能包含 / 或 \\"); return; }
    const levels = rawLevels.filter(Boolean);
    const name = levels.at(-1) || (unitDraft.name || "").trim();
    const fullName = levels.length ? levels.join(" / ") : name;
    const contact = `${unitDraft.contact || ""}`.trim();
    const description = `${unitDraft.description || ""}`.trim();
    if (!name) { notify("至少填写一级单位名称"); return; }
    if (contact.length > 40) { notify("联系人 / 备注最多 40 个字符"); return; }
    if (description.length > 120) { notify("说明最多 120 个字符"); return; }
    if (units.some((unit) => unit.name === name)) { notify("显示单位已存在，会导致上传单位筛选歧义"); return; }
    if (units.some((unit) => unitHierarchy(unit) === fullName)) { notify("相同单位层级已存在"); return; }
    const usingBackend = isBackendEnabled();
    if (usingBackend) {
      createUnitInBackend({ level1, level2, level3, level4, contact, description })
        .then(async () => {
          const result = await loadUnitsFromBackend({ pageSize: 100 });
          setUnits(result.items.map((u) => ({ ...u, fullName: u.fullName || u.full_name })));
          notify("单位已新增");
        })
        .catch((e) => {
          console.error("Failed to add unit:", e);
          notify("新增单位失败");
        });
      return;
    }
    contextAddUnit({
      id: `UNIT-${Date.now().toString(36).toUpperCase()}`,
      name,
      level1: level1 || name,
      level2,
      level3,
      level4,
      fullName,
      contact: contact || "未填写",
      description: description || "业务上传单位",
      status: "启用",
    });
    notify("单位已新增");
  }, [requirePermission, normalizeUnitDraft, unitHierarchy, units, notify, setUnits, contextAddUnit]);

  const deleteUnit = useCallback((unitId) => {
    if (!requirePermission("settings_manage", "当前账号没有系统设置管理权限")) return;
    if (units.length <= 1) { notify("至少保留一个上传单位"); return; }
    const target = units.find((unit) => unit.id === unitId);
    if (target && authState.users.some((user) => (user.unitName || "") === target.name)) {
      notify("该单位已关联账号，请先调整账号关联单位");
      return;
    }
    const usingBackend = isBackendEnabled();
    if (usingBackend) {
      deleteUnitInBackend(unitId)
        .then(async () => {
          const result = await loadUnitsFromBackend({ pageSize: 100 });
          setUnits(result.items.map((u) => ({ ...u, fullName: u.fullName || u.full_name })));
          notify("单位已删除");
        })
        .catch((e) => {
          console.error("Failed to delete unit:", e);
          notify("删除单位失败");
        });
      return;
    }
    contextDeleteUnit(unitId);
    notify("单位已删除");
  }, [requirePermission, units, authState, notify, setUnits, contextDeleteUnit]);

  const addUserAccount = useCallback((userDraft) => {
    if (!requirePermission("settings_manage", "当前账号没有账号管理权限")) return;
    const username = userDraft.username.trim();
    const password = userDraft.password.trim();
    const name = userDraft.name.trim() || username;
    const role = ROLE_OPTIONS.includes(userDraft.role) ? userDraft.role : "数据管理员";
    const unitName = userDraft.unitName || units[0]?.name || "";
    if (!username || !password) { notify("账号和密码不能为空"); return; }
    if (authState.users.some((user) => user.username === username)) { notify("账号已存在"); return; }

    const usingBackend = isBackendEnabled();
    if (usingBackend) {
      createUserInBackend({ username, password, name, role, unitName })
        .then(async () => {
          const users = await loadUsersFromBackend();
          setAuthState((current) => ({ ...current, users }));
          notify(`账号已创建：${name}`);
        })
        .catch((e) => {
          console.error("Failed to add user:", e);
          notify("创建账号失败");
        });
      return;
    }
    const user = {
      id: `USER-${Date.now().toString(36).toUpperCase()}`,
      username,
      password,
      name,
      role,
      unitName,
      createdAt: nowText(),
    };
    setAuthState((current) => ({ ...current, users: [...current.users, user] }));
    notify(`账号已创建：${name}`);
  }, [requirePermission, authState, units, notify, setAuthState]);

  const updateUserRole = useCallback((userId, role) => {
    if (!requirePermission("settings_manage", "当前账号没有权限分配权限")) return;
    if (!ROLE_OPTIONS.includes(role)) return;
    const target = authState.users.find((user) => user.id === userId);
    const adminCount = authState.users.filter((user) => user.role === "管理员").length;
    if (target?.role === "管理员" && role !== "管理员" && adminCount <= 1) {
      notify("至少保留一个管理员账号");
      return;
    }
    const usingBackend = isBackendEnabled();
    if (usingBackend) {
      updateUserInBackend(userId, { role })
        .then(async () => {
          const users = await loadUsersFromBackend();
          const currentUserNext = currentUser?.id === userId ? users.find((u) => u.id === userId) : currentUser;
          setAuthState((current) => ({ ...current, users, currentUser: currentUserNext }));
          notify("账号权限已更新");
        })
        .catch((e) => {
          console.error("Failed to update user role:", e);
          notify("更新账号权限失败");
        });
      return;
    }
    setAuthState((current) => {
      const users = current.users.map((user) => user.id === userId ? { ...user, role } : user);
      const currentUserNext = current.currentUser?.id === userId ? { ...current.currentUser, role } : current.currentUser;
      return { ...current, users, currentUser: currentUserNext };
    });
    notify("账号权限已更新");
  }, [requirePermission, authState, currentUser, notify, setAuthState]);

  const updateUserUnit = useCallback((userId, unitName) => {
    console.log("updateUserUnit CALLED:", userId, "->", unitName);
    if (!requirePermission("settings_manage", "当前账号没有账号管理权限")) {
      console.log("PERMISSION DENIED");
      return;
    }
    const nextUnit = unitName || "";
    const usingBackend = isBackendEnabled();
    console.log("usingBackend:", usingBackend);
    if (usingBackend) {
      console.log("Calling updateUserInBackend:", userId, { unitName: nextUnit });
      updateUserInBackend(userId, { unitName: nextUnit })
        .then(async (result) => {
          console.log("UPDATE SUCCESS, result:", result);
          const users = await loadUsersFromBackend();
          console.log("Reloaded users:", users);
          const currentUserNext = currentUser?.id === userId ? users.find((u) => u.id === userId) : currentUser;
          console.log("Setting authState, currentUserNext:", currentUserNext);
          setAuthState((current) => ({ ...current, users, currentUser: currentUserNext }));
          notify("账号关联单位已更新");
        })
        .catch((e) => {
          console.error("UPDATE FAILED:", e);
          notify("更新账号关联单位失败");
        });
      return;
    }
    setAuthState((current) => {
      const users = current.users.map((user) => user.id === userId ? { ...user, unitName: nextUnit } : user);
      const currentUserNext = current.currentUser?.id === userId ? { ...current.currentUser, unitName: nextUnit } : current.currentUser;
      return { ...current, users, currentUser: currentUserNext };
    });
    notify("账号关联单位已更新");
  }, [requirePermission, currentUser, notify, setAuthState]);

  const deleteUserAccount = useCallback((userId) => {
    if (!requirePermission("settings_manage", "当前账号没有账号管理权限")) return;
    if (currentUser?.id === userId) { notify("不能删除当前登录账号"); return; }
    if (authState.users.length <= 1) { notify("至少保留一个账号"); return; }
    const target = authState.users.find((user) => user.id === userId);
    if (target?.role === "管理员" && authState.users.filter((user) => user.role === "管理员").length <= 1) {
      notify("至少保留一个管理员账号");
      return;
    }
    const usingBackend = isBackendEnabled();
    if (usingBackend) {
      deleteUserInBackend(userId)
        .then(async () => {
          const users = await loadUsersFromBackend();
          const currentUserNext = currentUser?.id === userId ? null : currentUser;
          setAuthState((current) => ({ ...current, users, currentUser: currentUserNext }));
          notify("账号已删除");
        })
        .catch((e) => {
          console.error("Failed to delete user:", e);
          notify("删除账号失败");
        });
      return;
    }
    setAuthState((current) => ({ ...current, users: current.users.filter((user) => user.id !== userId) }));
    notify("账号已删除");
  }, [requirePermission, authState, currentUser, notify, setAuthState]);

  return {
    deleteAsset,
    deleteBatch,
    updateAsset,
    addUnit,
    deleteUnit,
    normalizeUnitDraft,
    unitHierarchy,
    addUserAccount,
    updateUserRole,
    updateUserUnit,
    deleteUserAccount,
  };
}