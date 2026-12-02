import { REQUEST_TIMEOUT_MS } from '../config';
import { KEYS, secure } from '../storage';
import type { Tokens } from './types';

export class ApiError extends Error {
  status: number;
  fieldErrors?: { field: string; message: string }[];
  constructor(message: string, status: number, fieldErrors?: { field: string; message: string }[]) {
    super(message);
    this.status = status;
    this.fieldErrors = fieldErrors;
  }
}

type Opts = { method?: string; body?: unknown; auth?: boolean; timeout?: number; query?: Record<string, unknown> };

/**
 * Thin fetch wrapper:
 *  - base URL is configurable at runtime (Settings)
 *  - JSON in/out, request timeout, readable error messages
 *  - Bearer token injection and transparent refresh-token rotation on 401
 */
export class HttpClient {
  baseUrl: string;
  private access: string | null = null;
  private refresh: string | null = null;
  private refreshing: Promise<boolean> | null = null;
  onSessionExpired?: () => void;
  onTokens?: (t: Tokens) => void;

  constructor(baseUrl: string) {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
  }

  setBaseUrl(url: string) {
    this.baseUrl = url.replace(/\/+$/, '');
  }

  async loadTokens() {
    this.access = await secure.get(KEYS.access);
    this.refresh = await secure.get(KEYS.refresh);
    return !!this.refresh;
  }

  async setTokens(access: string | null, refresh: string | null) {
    this.access = access;
    this.refresh = refresh;
    if (access) await secure.set(KEYS.access, access);
    else await secure.remove(KEYS.access);
    if (refresh) await secure.set(KEYS.refresh, refresh);
    else await secure.remove(KEYS.refresh);
  }

  get refreshToken() {
    return this.refresh;
  }

  private url(path: string, query?: Record<string, unknown>) {
    const qs = query
      ? Object.entries(query)
          .filter(([, v]) => v !== undefined && v !== null && v !== '')
          .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
          .join('&')
      : '';
    return `${this.baseUrl}${path}${qs ? `?${qs}` : ''}`;
  }

  async request<T>(path: string, opts: Opts = {}, retried = false): Promise<T> {
    const { method = 'GET', body, auth = true, timeout = REQUEST_TIMEOUT_MS, query } = opts;
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (auth && this.access) headers.Authorization = `Bearer ${this.access}`;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeout);
    let res: Response;
    try {
      res = await fetch(this.url(path, query), {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal: ctrl.signal,
      });
    } catch (e: any) {
      if (e?.name === 'AbortError') throw new ApiError('The server took too long to respond. Please try again.', 0);
      throw new ApiError(`Cannot reach the server at ${this.baseUrl}. Check your connection or the server address in Settings.`, 0);
    } finally {
      clearTimeout(timer);
    }
    if (res.status === 401 && auth && !retried && this.refresh) {
      const ok = await this.tryRefresh();
      if (ok) return this.request<T>(path, opts, true);
      this.onSessionExpired?.();
      throw new ApiError('Your session has expired. Please log in again.', 401);
    }
    if (res.status === 204) return undefined as T;
    let data: any = null;
    const text = await res.text();
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = null;
    }
    if (!res.ok) {
      const msg =
        (data && typeof data.detail === 'string' && data.detail) ||
        (res.status >= 500 ? 'Something went wrong on the server. Please try again later.' : `Request failed (${res.status})`);
      throw new ApiError(msg, res.status, data?.errors);
    }
    return data as T;
  }

  private tryRefresh(): Promise<boolean> {
    if (!this.refreshing) {
      this.refreshing = (async () => {
        try {
          const t = await this.request<Tokens>('/api/auth/refresh', {
            method: 'POST',
            body: { refresh_token: this.refresh },
            auth: false,
          });
          await this.setTokens(t.access_token, t.refresh_token);
          this.onTokens?.(t);
          return true;
        } catch {
          await this.setTokens(null, null);
          return false;
        } finally {
          this.refreshing = null;
        }
      })();
    }
    return this.refreshing;
  }
}
