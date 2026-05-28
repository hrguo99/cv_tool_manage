import { DEFAULT_AUTH_USER } from "../domain/auth/permissions.js";

const AUTH_STORAGE_KEY = "cv_dataops_auth_state";
const AUTH_SESSION_KEY = "cv_dataops_current_user";

export function loadAuthState() {
  if (typeof window === "undefined") return { users: [DEFAULT_AUTH_USER], currentUser: null };
  try {
    const raw = window.localStorage.getItem(AUTH_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    const users = (parsed.users?.length ? parsed.users : [DEFAULT_AUTH_USER]).map((user) => ({
      ...user,
      unitName: user.unitName || "",
    }));
    const sessionRaw = window.sessionStorage.getItem(AUTH_SESSION_KEY);
    const sessionUser = sessionRaw ? JSON.parse(sessionRaw) : parsed.currentUser;
    const currentUser = sessionUser
      ? {
        ...sessionUser,
        unitName: sessionUser.unitName || "",
      }
      : null;
    return { users, currentUser };
  } catch {
    return { users: [DEFAULT_AUTH_USER], currentUser: null };
  }
}

export function saveAuthState(authState) {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(authState));
  if (authState.currentUser) {
    window.sessionStorage.setItem(AUTH_SESSION_KEY, JSON.stringify(authState.currentUser));
  } else {
    window.sessionStorage.removeItem(AUTH_SESSION_KEY);
  }
}
