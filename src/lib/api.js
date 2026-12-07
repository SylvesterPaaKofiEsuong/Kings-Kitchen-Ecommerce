import { toCamel, toSnake } from '@/lib/case';

export const TOKEN_KEY = 'kingskitchen_token_v1';
export const REFRESH_KEY = 'kingskitchen_refresh_v1';

const DEFAULT_BASE = 'http://localhost:5216/api';

export function apiBase() {
  const raw = import.meta.env.VITE_API_BASE_URL || DEFAULT_BASE;
  return String(raw).replace(/\/$/, '');
}

function read(key) {
  try {
    return sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key, value) {
  try {
    if (value) sessionStorage.setItem(key, value);
    else sessionStorage.removeItem(key);
  } catch {
    /* ignore quota / private mode */
  }
}

export const getToken = () => read(TOKEN_KEY);
export const setToken = (token) => write(TOKEN_KEY, token);
export const getRefreshToken = () => read(REFRESH_KEY);
export const setRefreshToken = (token) => write(REFRESH_KEY, token);

export function clearAuthStorage() {
  setToken(null);
  setRefreshToken(null);
  try {
    // Clean up any legacy keys from both storages
    sessionStorage.removeItem('kingskitchen_auth_v1');
    sessionStorage.removeItem('makings_auth_v1');
    sessionStorage.removeItem('kingskitchen_users_v1');
    sessionStorage.removeItem('makings_users_v1');
    localStorage.removeItem('kingskitchen_auth_v1');
    localStorage.removeItem('makings_auth_v1');
    localStorage.removeItem('kingskitchen_users_v1');
    localStorage.removeItem('makings_users_v1');
    localStorage.removeItem('kingskitchen_token_v1');
    localStorage.removeItem('kingskitchen_refresh_v1');
  } catch {
    /* ignore */
  }
}

function extractError(data, status) {
  if (!data) return `Request failed (${status})`;
  if (typeof data === 'string') return data;
  if (data.code === 'VALIDATION_ERROR' && Array.isArray(data.errors)) {
    const first = data.errors.find((e) => e?.message);
    if (first) return String(first.message);
  }
  if (data.message && typeof data.message === 'string') return data.message;
  if (data.detail && typeof data.detail === 'string') return data.detail;
  if (data.title && typeof data.title === 'string') return data.title;
  if (data.errors && typeof data.errors === 'object') {
    const first = Object.values(data.errors).flat().find(Boolean);
    if (first && typeof first === 'string') return first;
  }
  return `Request failed (${status})`;
}

export function asList(data) {
  if (Array.isArray(data)) return data;
  if (Array.isArray(data?.items)) return data.items;
  if (Array.isArray(data?.data)) return data.data;
  return [];
}

let redirectingToLogin = false;

export class HttpError extends Error {
  constructor(message, status, code, details) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.code = code;       // e.g. 'PRODUCT_OUT_OF_STOCK', 'STOCK_CHANGED'
    this.details = details;
  }
}

const NETWORK_MESSAGE = 'Cannot reach the store API. Check that the backend is running.';

async function send(path, { method = 'GET', body, token } = {}) {
  const isFormData = typeof FormData !== 'undefined' && body instanceof FormData;
  const headers = { Accept: 'application/json' };
  if (body !== undefined && !isFormData) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;

  const url = `${apiBase()}${path.startsWith('/') ? path : `/${path}`}`;
  try {
    return await fetch(url, {
      method,
      headers,
      body: body === undefined ? undefined : isFormData ? body : JSON.stringify(toCamel(body)),
    });
  } catch {
    throw new Error(NETWORK_MESSAGE);
  }
}

// ---------- token refresh ----------
// A refresh token works ONCE on the server, so every request that gets a 401 at the same moment
// must share one refresh call. Two refreshes would look like a stolen token and sign the user out.
let refreshing = null;

async function refreshSession(failedToken) {
  const current = getToken();
  if (current && current !== failedToken) return current;   // someone already refreshed while we waited

  const refreshToken = getRefreshToken();
  if (!refreshToken) return null;

  if (!refreshing) {
    refreshing = (async () => {
      try {
        const res = await fetch(`${apiBase()}/auth/refresh`, {
          method: 'POST',
          headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
          body: JSON.stringify({ refreshToken }),
        });
        if (res.status === 401) return null;                 // the session is really over
        if (!res.ok) throw new Error('refresh failed');
        const data = await res.json();                       // raw camelCase: no conversion needed
        setToken(data.accessToken);
        setRefreshToken(data.refreshToken);
        return data.accessToken;
      } finally {
        refreshing = null;
      }
    })();
  }
  return refreshing;
}

function sessionEnded() {
  clearAuthStorage();
  const isPublicPage = ['/', '/shop', '/cart', '/about', '/contact', '/faq', '/gallery', '/terms'].some(
    (p) => window.location.pathname === p || window.location.pathname.startsWith('/product/')
  );
  if (!redirectingToLogin && !window.location.pathname.startsWith('/login') && !isPublicPage) {
    redirectingToLogin = true;
    window.location.href = '/login';
  }
}

/**
 * auth: true       signed-in call. On a 401 it refreshes the token once and retries, then signs out.
 * auth: 'optional' sends the token when there is one but never signs anyone out (public catalog).
 * auth: false      never sends a token (login, register, password reset).
 */
export async function api(path, { method = 'GET', body, auth = true } = {}) {
  const sent = auth ? getToken() : null;
  let res = await send(path, { method, body, token: sent });

  if (res.status === 401 && auth === true) {
    let fresh = null;
    if (sent) {
      try {
        fresh = await refreshSession(sent);
      } catch {
        throw new Error(NETWORK_MESSAGE);                    // offline mid-refresh: keep the session
      }
    }
    if (fresh) res = await send(path, { method, body, token: fresh });

    if (res.status === 401) {
      sessionEnded();
      throw new HttpError('Session expired. Please sign in again.', 401, 'AUTH_REQUIRED');
    }
  }

  if (res.status === 204) return null;

  const text = await res.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
  }

  if (!res.ok) {
    throw new HttpError(extractError(data, res.status), res.status, data?.code, data?.errors);
  }

  if (data && typeof data === 'object') return toSnake(data);
  return data;
}