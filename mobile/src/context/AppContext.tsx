import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { Api } from '../api/contract';
import { HttpClient } from '../api/http';
import { LiveApi } from '../api/live';
import { MockApi } from '../api/mock';
import type { RegisterInput, Role, User } from '../api/types';
import { ApiMode, DEFAULT_API_MODE, DEFAULT_API_URL } from '../config';
import { KEYS, prefs, secure } from '../storage';

interface Ctx {
  ready: boolean;
  api: Api;
  apiUrl: string;
  mode: ApiMode;
  setServer: (url: string, mode: ApiMode) => Promise<void>;
  onboarded: boolean;
  completeOnboarding: () => Promise<void>;
  selectedRole: Role | null;
  selectRole: (r: Role | null) => Promise<void>;
  user: User | null;
  setUser: (u: User) => void;
  login: (email: string, password: string, role?: Role) => Promise<User>;
  register: (i: RegisterInput) => Promise<User>;
  logout: () => Promise<void>;
  unread: number;
  refreshUnread: () => Promise<void>;
}

const AppCtx = createContext<Ctx | null>(null);
const mockSingleton = { api: null as MockApi | null };

export function AppProvider({ children }: { children: React.ReactNode }) {
  const http = useRef(new HttpClient(DEFAULT_API_URL)).current;
  const [ready, setReady] = useState(false);
  const [apiUrl, setApiUrl] = useState(DEFAULT_API_URL);
  const [mode, setMode] = useState<ApiMode>(DEFAULT_API_MODE);
  const [onboarded, setOnboarded] = useState(false);
  const [selectedRole, setSelectedRole] = useState<Role | null>(null);
  const [user, setUserState] = useState<User | null>(null);
  const [unread, setUnread] = useState(0);

  const api: Api = useMemo(() => {
    if (mode === 'mock') return (mockSingleton.api ??= new MockApi());
    return new LiveApi(http);
  }, [mode, http]);

  const setUser = useCallback((u: User) => {
    setUserState(u);
    void secure.set(KEYS.user, JSON.stringify(u));
  }, []);

  const clearSession = useCallback(async () => {
    setUserState(null);
    setUnread(0);
    await http.setTokens(null, null);
    await secure.remove(KEYS.user);
  }, [http]);

  // Restore persisted settings and session on launch
  useEffect(() => {
    (async () => {
      const [url, m, ob, role] = await Promise.all([
        prefs.get<string>(KEYS.apiUrl, DEFAULT_API_URL),
        prefs.get<ApiMode>(KEYS.apiMode, DEFAULT_API_MODE),
        prefs.get<boolean>(KEYS.onboarded, false),
        prefs.get<Role | null>(KEYS.role, null),
      ]);
      http.setBaseUrl(url);
      setApiUrl(url);
      setMode(m);
      setOnboarded(ob);
      setSelectedRole(role);
      if (m === 'live' && (await http.loadTokens())) {
        const cached = await secure.get(KEYS.user);
        try {
          const live = new LiveApi(http);
          const me = await live.me(); // validates / refreshes the session
          setUser(me);
        } catch (e: any) {
          // offline: keep cached user so the app opens; auth errors → logged out
          if (e?.status === 0 && cached) setUserState(JSON.parse(cached));
          else await clearSession();
        }
      }
      setReady(true);
    })();
  }, [http, setUser, clearSession]);

  useEffect(() => {
    http.onSessionExpired = () => void clearSession();
    http.onTokens = (t) => setUser(t.user);
  }, [http, clearSession, setUser]);

  const setServer = useCallback(async (url: string, m: ApiMode) => {
    const clean = url.trim().replace(/\/+$/, '');
    http.setBaseUrl(clean);
    setApiUrl(clean);
    await prefs.set(KEYS.apiUrl, clean);
    if (m !== mode) {
      await clearSession();
      setMode(m);
      await prefs.set(KEYS.apiMode, m);
    }
  }, [http, mode, clearSession]);

  const completeOnboarding = useCallback(async () => {
    setOnboarded(true);
    await prefs.set(KEYS.onboarded, true);
  }, []);

  const selectRole = useCallback(async (r: Role | null) => {
    setSelectedRole(r);
    await prefs.set(KEYS.role, r);
  }, []);

  const login = useCallback(async (email: string, password: string, role?: Role) => {
    const t = await api.login(email.trim(), password, role);
    setUser(t.user);
    return t.user;
  }, [api, setUser]);

  const register = useCallback((i: RegisterInput) => api.register(i), [api]);

  const logout = useCallback(async () => {
    await api.logout();
    await clearSession();
  }, [api, clearSession]);

  const refreshUnread = useCallback(async () => {
    if (!user) return;
    try {
      setUnread(await api.unreadCount());
    } catch {
      /* non-critical */
    }
  }, [api, user]);

  useEffect(() => {
    if (!user) return;
    void refreshUnread();
    const t = setInterval(refreshUnread, 30000); // poll for new in-app notifications
    return () => clearInterval(t);
  }, [user, refreshUnread]);

  const value: Ctx = {
    ready, api, apiUrl, mode, setServer, onboarded, completeOnboarding, selectedRole, selectRole,
    user, setUser, login, register, logout, unread, refreshUnread,
  };
  return <AppCtx.Provider value={value}>{children}</AppCtx.Provider>;
}

export function useApp() {
  const c = useContext(AppCtx);
  if (!c) throw new Error('useApp must be used inside AppProvider');
  return c;
}
