'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { MemberActivateInput, MemberLoginInput, MemberProfile } from '@shapeiro/contracts';
import { ShapeiroApiError } from '../../lib/api-client';
import { memberAuthApi, onMemberUnauthorized, refreshMemberSession, setMemberAccessToken } from '../../lib/member-api';

type Status = 'loading' | 'anonymous' | 'ready' | 'offline';

interface MemberSessionValue {
  status: Status;
  profile: MemberProfile | null;
  retry: () => void;
  login: (input: MemberLoginInput) => Promise<void>;
  activate: (input: MemberActivateInput) => Promise<void>;
  logout: () => Promise<void>;
}

const MemberSessionContext = createContext<MemberSessionValue | null>(null);

/** Sessão do aluno no app: renova pelo cookie ao abrir; nada fica salvo no aparelho além do cookie HttpOnly. */
export function MemberSessionProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status>('loading');
  const [profile, setProfile] = useState<MemberProfile | null>(null);
  const started = useRef(false);

  const bootstrap = useCallback(async () => {
    setStatus('loading');
    try {
      const session = await refreshMemberSession();
      if (session) { setProfile(session.profile); setStatus('ready'); }
      else { setProfile(null); setStatus('anonymous'); }
    } catch (error) {
      setStatus(error instanceof ShapeiroApiError && error.isNetworkError ? 'offline' : 'anonymous');
    }
  }, []);

  useEffect(() => {
    if (!started.current) { started.current = true; void bootstrap(); }
    return onMemberUnauthorized(() => { setMemberAccessToken(null); setProfile(null); setStatus('anonymous'); });
  }, [bootstrap]);

  const value = useMemo<MemberSessionValue>(() => ({
    status,
    profile,
    retry: () => void bootstrap(),
    login: async (input) => {
      const session = await memberAuthApi.login(input);
      setProfile(session.profile); setStatus('ready');
    },
    activate: async (input) => {
      const session = await memberAuthApi.activate(input);
      setProfile(session.profile); setStatus('ready');
    },
    logout: async () => {
      try { await memberAuthApi.logout(); } finally { setMemberAccessToken(null); setProfile(null); setStatus('anonymous'); }
    },
  }), [status, profile, bootstrap]);

  return <MemberSessionContext.Provider value={value}>{children}</MemberSessionContext.Provider>;
}

export function useMemberSession(): MemberSessionValue {
  const ctx = useContext(MemberSessionContext);
  if (!ctx) throw new Error('useMemberSession fora do MemberSessionProvider');
  return ctx;
}
