import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { loadAuthState, saveAuthState } from "../repositories/authRepository.js";
import { getDefaultPassword } from "../domain/auth/permissions.js";

const AuthContext = createContext(null);

export function AuthProvider({ children, onUserLogin }) {
  const [authState, setAuthState] = useState(() => loadAuthState());
  const [authForm, setAuthForm] = useState({ username: "admin", password: "admin123", name: "", role: "数据管理员", unitName: "" });

  useEffect(() => {
    saveAuthState(authState);
  }, [authState]);

  const login = useCallback(async (username, password, usingBackend, loginBackend, setApiToken) => {
    const trimmedUsername = username.trim();
    if (usingBackend) {
      try {
        const result = await loginBackend(trimmedUsername, password);
        setApiToken(result.token);
        const user = result.user;
        setAuthState({ users: [user], currentUser: user });
        onUserLogin?.(user);
        return { success: true, user };
      } catch (e) {
        return { success: false, error: e.message };
      }
    }
    const user = authState.users.find((item) => item.username === trimmedUsername && item.password === password);
    if (!user) {
      return { success: false, error: "账号或密码不正确" };
    }
    setAuthState((current) => ({ ...current, currentUser: user }));
    onUserLogin?.(user);
    return { success: true, user };
  }, [authState.users, onUserLogin]);

  const logout = useCallback((usingBackend, setApiToken) => {
    if (usingBackend) {
      setApiToken("");
      setAuthState({ users: [], currentUser: null });
    } else {
      setAuthState((current) => ({ ...current, currentUser: null }));
    }
  }, []);

  const updateAuthForm = useCallback((field, value) => {
    setAuthForm((current) => ({ ...current, [field]: value }));
  }, []);

  const setAuthStateDirect = useCallback((updater) => {
    setAuthState(updater);
  }, []);

  const value = {
    authState,
    authForm,
    currentUser: authState.currentUser,
    users: authState.users,
    login,
    logout,
    setAuthForm: updateAuthForm,
    setAuthState: setAuthStateDirect,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuthContext() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuthContext must be used within an AuthProvider");
  }
  return context;
}