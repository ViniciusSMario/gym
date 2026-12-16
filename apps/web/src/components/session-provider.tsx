'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { ReactNode } from 'react';
import type { LoginRequest, SessionUser } from '@shapeiro/contracts';
import { authApi } from '../lib/api';
import {
  clearClientAuthState,
  ShapeiroApiError,
  setActiveUnitHeader,
  subscribeToAuthRefresh,
  subscribeToUnauthorized,
} from '../lib/api-client';
import { useTheme } from './theme-provider';

export type SessionStatus = 'loading' | 'authenticated' | 'unauthenticated' | 'offline';

const UNIT_STORAGE_KEY = 'shapeiro.activeUnitId';

interface SessionContextValue {
  status: SessionStatus;
  user: SessionUser | null;
  activeUnitId: string | null;
  error: ShapeiroApiError | null;
  login: (input: LoginRequest) => Promise<SessionUser>;
  logout: () => Promise<void>;
  /** `silent: true` atualiza a sessão sem trocar o shell para o estado de carregamento. */
  refreshSession: (options?: { silent?: boolean }) => Promise<SessionUser | null>;
  switchUnit: (unitId: string) => void;
  ensureHydrated: () => Promise<void>;
}

const SessionContext = createContext<SessionContextValue | null>(null);

function resolveActiveUnitId(user: SessionUser): string | null {
  if (user.singleUnitMode) {
    return user.activeUnitId ?? user.accessibleUnits[0]?.id ?? null;
  }

  let storedUnitId: string | null = null;
  try {
    storedUnitId = window.sessionStorage.getItem(UNIT_STORAGE_KEY);
  } catch {
    storedUnitId = null;
  }

  if (storedUnitId && user.accessibleUnits.some((unit) => unit.id === storedUnitId)) {
    return storedUnitId;
  }

  if (
    user.activeUnitId &&
    user.accessibleUnits.some((unit) => unit.id === user.activeUnitId)
  ) {
    return user.activeUnitId;
  }

  const defaultUnit = user.accessibleUnits.find((unit) => unit.isDefault);
  return defaultUnit?.id ?? user.accessibleUnits[0]?.id ?? null;
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const { applyBrandPrimary } = useTheme();
  const [status, setStatus] = useState<SessionStatus>('loading');
  const [user, setUser] = useState<SessionUser | null>(null);
  const [activeUnitId, setActiveUnitId] = useState<string | null>(null);
  const [error, setError] = useState<ShapeiroApiError | null>(null);
  const hydrationStartedRef = useRef(false);

  const applyAuthenticatedUser = useCallback(
    (nextUser: SessionUser) => {
      const nextUnitId = resolveActiveUnitId(nextUser);
      setUser(nextUser);
      setActiveUnitId(nextUnitId);
      setActiveUnitHeader(nextUnitId);
      setError(null);
      setStatus('authenticated');
      applyBrandPrimary(nextUser.organization.branding.primaryColor);
    },
    [applyBrandPrimary],
  );

  const clearSessionState = useCallback(() => {
    clearClientAuthState();
    setUser(null);
    setActiveUnitId(null);
    setStatus('unauthenticated');
    applyBrandPrimary(null);
    try {
      window.sessionStorage.removeItem(UNIT_STORAGE_KEY);
    } catch {
      // Ignora indisponibilidade de sessionStorage
    }
  }, [applyBrandPrimary]);

  useEffect(() => {
    const unsubRefresh = subscribeToAuthRefresh((refreshed) => {
      applyAuthenticatedUser(refreshed.user);
    });
    const unsubUnauthorized = subscribeToUnauthorized(() => {
      clearSessionState();
    });
    return () => {
      unsubRefresh();
      unsubUnauthorized();
    };
  }, [applyAuthenticatedUser, clearSessionState]);

  const refreshSession = useCallback(async (options?: { silent?: boolean }): Promise<SessionUser | null> => {
    setError(null);
    if (!options?.silent) setStatus('loading');
    try {
      const refreshed = await authApi.refresh();
      if (refreshed?.user) {
        applyAuthenticatedUser(refreshed.user);
        return refreshed.user;
      }

      const sessionUser = await authApi.getSession();
      applyAuthenticatedUser(sessionUser);
      return sessionUser;
    } catch (err) {
      if (err instanceof ShapeiroApiError && err.isNetworkError) {
        setError(err);
        setStatus('offline');
        return null;
      }
      if (err instanceof ShapeiroApiError && err.statusCode === 401) {
        clearSessionState();
        return null;
      }
      if (err instanceof ShapeiroApiError) {
        setError(err);
        setStatus('offline');
        return null;
      }
      clearSessionState();
      return null;
    }
  }, [applyAuthenticatedUser, clearSessionState]);

  const ensureHydrated = useCallback(async () => {
    if (hydrationStartedRef.current) {
      return;
    }
    hydrationStartedRef.current = true;
    await refreshSession();
  }, [refreshSession]);

  const login = useCallback(
    async (input: LoginRequest): Promise<SessionUser> => {
      const response = await authApi.login(input);
      hydrationStartedRef.current = true;
      applyAuthenticatedUser(response.user);
      return response.user;
    },
    [applyAuthenticatedUser],
  );

  // Só encerra o estado local depois que a API confirma a revogação do refresh token.
  // Em falha, o erro sobe para a interface e a sessão continua ativa para nova tentativa.
  const logout = useCallback(async () => {
    await authApi.logout();
    hydrationStartedRef.current = false;
    clearSessionState();
  }, [clearSessionState]);

  const switchUnit = useCallback(
    (unitId: string) => {
      if (!user || user.singleUnitMode) return;
      if (!user.accessibleUnits.some((unit) => unit.id === unitId)) return;

      setActiveUnitId(unitId);
      setActiveUnitHeader(unitId);
      try {
        window.sessionStorage.setItem(UNIT_STORAGE_KEY, unitId);
      } catch {
        // Ignora erro de storage
      }
    },
    [user],
  );

  const value = useMemo<SessionContextValue>(
    () => ({
      status,
      user,
      activeUnitId,
      error,
      login,
      logout,
      refreshSession,
      switchUnit,
      ensureHydrated,
    }),
    [
      status,
      user,
      activeUnitId,
      error,
      login,
      logout,
      refreshSession,
      switchUnit,
      ensureHydrated,
    ],
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionContextValue {
  const ctx = useContext(SessionContext);
  if (!ctx) {
    throw new Error('useSession deve ser usado dentro de SessionProvider');
  }
  return ctx;
}
