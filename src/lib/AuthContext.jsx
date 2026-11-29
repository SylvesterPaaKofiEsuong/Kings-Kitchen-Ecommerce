import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { api, clearAuthStorage, getToken, setRefreshToken, setToken } from '@/lib/api';

/** Idle-timeout: auto-logout after 30 minutes of inactivity */
const IDLE_TIMEOUT_MS = 30 * 60 * 1000;
const ACTIVITY_EVENTS = ['mousemove', 'mousedown', 'keydown', 'scroll', 'touchstart', 'click'];

const AuthContext = createContext(null);

function pickToken(payload) {
  if (!payload || typeof payload !== 'object') return null;
  return payload.token || payload.access_token || payload.accessToken || null;
}

function pickUser(payload) {
  if (!payload || typeof payload !== 'object') return null;
  if (payload.user) return sanitizeUser(payload.user);
  if (payload.email || payload.id) return sanitizeUser(payload);
  return null;
}

function sanitizeUser(user) {
  if (!user) return null;
  const rest = { ...user };
  delete rest.password;
  delete rest.password_hash;
  delete rest.passwordHash;
  delete rest.reset_token_hash;
  delete rest.resetTokenHash;
  return rest;
}
function storeRefresh(payload) {
  if (payload?.refresh_token) setRefreshToken(payload.refresh_token);
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [isLoadingAuth, setIsLoadingAuth] = useState(true);
  const [authChecked, setAuthChecked] = useState(false);
  const [authError, setAuthError] = useState(null);
  const [isLoadingPublicSettings, setIsLoadingPublicSettings] = useState(false);

  const applySession = useCallback((token, nextUser) => {
    if (token) setToken(token);
    const u = sanitizeUser(nextUser);
    setUser(u);
    setIsAuthenticated(Boolean(u));
    setAuthChecked(true);
    setAuthError(null);
    return u;
  }, []);

  const checkUserAuth = useCallback(async () => {
    setIsLoadingAuth(true);
    setIsLoadingPublicSettings(false);
    const token = getToken();
    if (!token) {
      setUser(null);
      setIsAuthenticated(false);
      setAuthChecked(true);
      setIsLoadingAuth(false);
      return;
    }
    try {
      const me = await api('/auth/me');
      applySession(token, me);
    } catch {
      clearAuthStorage();
      setUser(null);
      setIsAuthenticated(false);
      setAuthChecked(true);
    } finally {
      setIsLoadingAuth(false);
    }
  }, [applySession]);

  useEffect(() => {
    checkUserAuth();
  }, [checkUserAuth]);

  const login = useCallback(async (email, password) => {
    const payload = await api('/auth/login', {
      method: 'POST',
      auth: false,
      body: { email: email.trim().toLowerCase(), password },
    }); storeRefresh(payload);

    const token = pickToken(payload);
    let nextUser = pickUser(payload);
    if (token) setToken(token);
    if (!nextUser) nextUser = await api('/auth/me');
    if (!token) throw new Error('Sign-in succeeded but no access token was returned.');
    return applySession(token, nextUser);
  }, [applySession]);

  const register = useCallback(async ({ email, password, full_name, phone }) => {
    const payload = await api('/auth/register', {
      method: 'POST',
      auth: false,
      body: {
        email: email.trim().toLowerCase(),
        password,
        full_name,
      },
    }); storeRefresh(payload);
    const token = pickToken(payload);
    if (token) {
      setToken(token);
      const nextUser = pickUser(payload) || (await api('/auth/me'));
      applySession(token, nextUser);
    } else {
      await login(email, password);
    }
    if (phone?.trim()) {
      const updated = await api('/auth/me', { method: 'PUT', body: { phone: phone.trim() } });
      applySession(getToken(), updated);
    }
    return { pendingEmail: email };
  }, [applySession, login]);

  const verifyOtp = useCallback(async () => {
    throw new Error('Email verification is not required.');
  }, []);

  const logout = useCallback(() => {
    clearAuthStorage();
    setUser(null);
    setIsAuthenticated(false);
    setAuthChecked(false);
    window.location.href = '/login';
  }, []);

  const navigateToLogin = useCallback(() => {
    window.location.href = '/login';
  }, []);

  const updateMe = useCallback(async (data) => {
    if (!getToken()) throw new Error('Not authenticated');
    const updated = await api('/auth/me', { method: 'PUT', body: data });
    applySession(getToken(), updated);
    return sanitizeUser(updated);
  }, [applySession]);

  const changePassword = useCallback(async ({ currentPassword, newPassword }) => {
    const payload = await api('/auth/change-password', {
      method: 'POST',
      body: { currentPassword, newPassword },
    });
    if (payload?.access_token) setToken(payload.access_token);
    storeRefresh(payload);
  }, []);

  const resetPasswordRequest = useCallback(async (email) => {
    await api('/auth/forgot-password', {
      method: 'POST',
      auth: false,
      body: { email },
    });
    return { success: true };
  }, []);

  const resetPassword = useCallback(async ({ resetToken, newPassword }) => {
    await api('/auth/reset-password', {
      method: 'POST',
      auth: false,
      body: { token: resetToken, newPassword },
    });
  }, []);

  /* ── Idle-timeout: auto-logout after 30 min of inactivity ── */
  const idleTimer = useRef(null);

  useEffect(() => {
    if (!isAuthenticated) return;

    const resetIdleTimer = () => {
      if (idleTimer.current) clearTimeout(idleTimer.current);
      idleTimer.current = setTimeout(() => {
        logout();
      }, IDLE_TIMEOUT_MS);
    };

    // Start the timer and attach activity listeners
    resetIdleTimer();
    ACTIVITY_EVENTS.forEach((evt) => window.addEventListener(evt, resetIdleTimer, { passive: true }));

    return () => {
      if (idleTimer.current) clearTimeout(idleTimer.current);
      ACTIVITY_EVENTS.forEach((evt) => window.removeEventListener(evt, resetIdleTimer));
    };
  }, [isAuthenticated, logout]);

  return (
    <AuthContext.Provider
      value={{
        user,
        isAuthenticated,
        isLoadingAuth,
        isLoadingPublicSettings,
        authChecked,
        authError,
        checkUserAuth,
        login,
        register,
        verifyOtp,
        logout,
        navigateToLogin,
        updateMe,
        changePassword,
        resetPasswordRequest,
        resetPassword,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);
