import { useCallback } from "react";
import { useAuthContext } from "../contexts/AuthContext.jsx";
import { isBackendEnabled } from "../services/apiClient.js";
import { loginBackend, setApiToken } from "../services/apiClient.js";
import { useUIContext } from "../contexts/UIContext.jsx";

export function useAuthWorkflow() {
  const { authState, authForm, login, logout, setAuthForm } = useAuthContext();
  const { notify } = useUIContext();

  const loginAccount = useCallback(async () => {
    const username = authForm.username.trim();
    const usingBackend = isBackendEnabled();
    const result = await login(username, authForm.password, usingBackend, loginBackend, setApiToken);
    if (result.success) {
      notify(`已登录：${result.user.name}`);
      return { success: true };
    } else {
      notify(`登录失败：${result.error}`);
      return { success: false, error: result.error };
    }
  }, [authForm, login, notify]);

  const logoutAccount = useCallback(() => {
    const usingBackend = isBackendEnabled();
    logout(usingBackend, setApiToken);
    setAuthForm((current) => ({ ...current, username: "", password: "", name: "" }));
  }, [logout, setAuthForm]);

  return {
    loginAccount,
    logoutAccount,
  };
}