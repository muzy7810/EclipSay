"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import {
  clearAccountSensitiveBrowserState,
  clearGuestAccess,
  grantGuestAccess,
  hasGuestAccess,
  resolveCurrentUser,
  invalidateIdentityRequest,
  signOutCurrentSession,
  type ClientUser,
} from "@/lib/auth-client";

export type AuthStatus = "checking" | "authenticated" | "guest" | "anonymous" | "unavailable";

type AuthContextValue = {
  status: AuthStatus;
  user: ClientUser | null;
  error: string;
  refresh: (options?: { blocking?: boolean }) => Promise<void>;
  markAuthenticated: (user: ClientUser) => void;
  enterGuest: () => void;
  signOut: (options?: { guestOnly?: boolean }) => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthStateProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<ClientUser | null>(null);
  const [guest, setGuest] = useState(false);
  const [checking, setChecking] = useState(true);
  const [error, setError] = useState("");
  const sequence = useRef(0);
  const lastBackgroundCheck = useRef(0);
  const hasConfirmedAccess = useRef(false);

  const refresh = useCallback(async ({ blocking = true }: { blocking?: boolean } = {}) => {
    const request = sequence.current + 1;
    sequence.current = request;
    if (blocking) setChecking(true);
    setError("");
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 40_000);
    try {
      const current = await resolveCurrentUser(controller.signal);
      if (sequence.current !== request) return;
      const guestAccess = !current && hasGuestAccess();
      hasConfirmedAccess.current = Boolean(current || guestAccess);
      setUser(current);
      setGuest(guestAccess);
      if (current) clearGuestAccess(sessionStorage, false);
    } catch (failure) {
      if (sequence.current !== request) return;
      // A failed focus check is not evidence of a logout. Keep the active form/recorder mounted;
      // all protected writes still verify the current owner on the server.
      if (!blocking && hasConfirmedAccess.current) return;
      hasConfirmedAccess.current = false;
      setUser(null);
      setGuest(hasGuestAccess());
      setError(failure instanceof Error ? failure.message : "暂时无法确认账号状态，请稍后重试。");
    } finally {
      window.clearTimeout(timer);
      if (sequence.current === request) setChecking(false);
    }
  }, []);

  useEffect(() => {
    const initial = window.setTimeout(() => void refresh({ blocking: true }), 0);
    const backgroundCheck = () => {
      const now = Date.now();
      if (now - lastBackgroundCheck.current < 5000) return;
      lastBackgroundCheck.current = now;
      void refresh({ blocking: false });
    };
    const onVisibility = () => { if (document.visibilityState === "visible") backgroundCheck(); };
    const onAuthChange = () => void refresh({ blocking: false });
    const onPageShow = (event: PageTransitionEvent) => { if (event.persisted) void refresh({ blocking: true }); };
    window.addEventListener("pageshow", onPageShow);
    window.addEventListener("focus", backgroundCheck);
    window.addEventListener("eclipsay-auth-change", onAuthChange);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.clearTimeout(initial);
      sequence.current += 1;
      window.removeEventListener("pageshow", onPageShow);
      window.removeEventListener("focus", backgroundCheck);
      window.removeEventListener("eclipsay-auth-change", onAuthChange);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [refresh]);

  const markAuthenticated = useCallback((nextUser: ClientUser) => {
    invalidateIdentityRequest();
    sequence.current += 1;
    hasConfirmedAccess.current = true;
    setUser(nextUser);
    setGuest(false);
    setChecking(false);
    setError("");
    clearGuestAccess(sessionStorage, false);
  }, []);

  const enterGuest = useCallback(() => {
    invalidateIdentityRequest();
    sequence.current += 1;
    grantGuestAccess(sessionStorage, false);
    hasConfirmedAccess.current = true;
    setUser(null);
    setGuest(true);
    setChecking(false);
    setError("");
  }, []);

  const signOut = useCallback(async ({ guestOnly = false }: { guestOnly?: boolean } = {}) => {
    if (!guestOnly) await signOutCurrentSession();
    invalidateIdentityRequest();
    const cacheCleared = clearAccountSensitiveBrowserState();
    clearGuestAccess(sessionStorage, false);
    sequence.current += 1;
    hasConfirmedAccess.current = false;
    setUser(null);
    setGuest(false);
    setChecking(false);
    setError("");
    if (!cacheCleared) throw new Error("账号已退出，但浏览器中的临时状态未能清除。请关闭此标签页或检查站点存储权限。");
  }, []);

  const status: AuthStatus = checking ? "checking" : error ? "unavailable" : user ? "authenticated" : guest ? "guest" : "anonymous";

  return <AuthContext.Provider value={{ status, user, error, refresh, markAuthenticated, enterGuest, signOut }}>{children}</AuthContext.Provider>;
}

export function useAuthState() {
  const value = useContext(AuthContext);
  if (!value) throw new Error("useAuthState must be used inside AuthStateProvider");
  return value;
}
