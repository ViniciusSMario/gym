import {
  CheckinCodeSchema, MannequinLookSchema, MemberAppProgressSchema, MemberAuthResponseSchema, MemberInviteInfoSchema, MemberProfileSchema,
  MemberTodaySchema, MemberWodSchema, WodListResponseSchema, WorkoutSessionListResponseSchema, WorkoutSessionSchema,
  type CheckinCode, type LogWorkoutSessionInput, type MannequinLook, type MemberActivateInput, type MemberAppProgress, type MemberAuthResponse,
  type MemberInviteInfo, type MemberLoginInput, type MemberProfile, type MemberToday, type MemberWod, type SaveWodResultInput,
  type WodListResponse, type WorkoutSession, type WorkoutSessionListResponse,
  MemberCertificatesSchema, MemberContractSchema, type MemberCertificates, type MemberContract, type SignMemberContractInput,
  MemberAccountSchema, MemberCheckInStatusSchema, MemberClassesResponseSchema, type MemberAccount, type MemberBookClassInput, type MemberChangePasswordInput, type MemberCheckInStatus, type MemberClassesResponse,
} from '@shapeiro/contracts';
import { ptBR } from '../i18n';
import { API_BASE_URL, ShapeiroApiError, toShapeiroApiError } from './api-client';

/**
 * Cliente do app do aluno: separado do da equipe. O token curto fica só em memória; a sessão
 * se renova pelo cookie HttpOnly (caminho /member-app/auth), um pedido de renovação por vez.
 */
let accessToken: string | null = null;
let inflight: Promise<MemberAuthResponse | null> | null = null;
const unauthorizedListeners = new Set<() => void>();

export function onMemberUnauthorized(listener: () => void): () => void {
  unauthorizedListeners.add(listener);
  return () => { unauthorizedListeners.delete(listener); };
}
export function setMemberAccessToken(token: string | null) { accessToken = token; }

async function rawFetch(path: string, init: { method?: string; body?: unknown; file?: Blob; signal?: AbortSignal; auth?: boolean }): Promise<Response> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (init.body !== undefined) headers['Content-Type'] = 'application/json';
  if (init.file) headers['Content-Type'] = init.file.type;
  if (init.auth !== false && accessToken) headers.Authorization = `Bearer ${accessToken}`;
  try {
    return await fetch(`${API_BASE_URL}/member-app${path}`, {
      method: init.method ?? 'GET', credentials: 'include', headers, signal: init.signal,
      body: init.file ?? (init.body !== undefined ? JSON.stringify(init.body) : undefined),
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error;
    throw new ShapeiroApiError({ message: ptBR.errors.offlineDescription, statusCode: 0, code: 'NETWORK_ERROR', path, isNetworkError: true });
  }
}

async function parse(response: Response, path: string): Promise<unknown> {
  if (response.status === 204) return undefined;
  const text = await response.text();
  let payload: unknown = null;
  try { payload = text ? JSON.parse(text) : null; } catch { payload = null; }
  if (!response.ok) throw toShapeiroApiError(response.status, payload, path);
  return payload;
}

/** Renova a sessão pelo cookie. null = sem sessão (precisa entrar). */
export function refreshMemberSession(): Promise<MemberAuthResponse | null> {
  if (inflight) return inflight;
  inflight = (async () => {
    try {
      const response = await rawFetch('/auth/refresh', { method: 'POST', auth: false });
      if (!response.ok) { accessToken = null; return null; }
      const session = MemberAuthResponseSchema.parse(await response.json());
      accessToken = session.accessToken;
      return session;
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}

async function request<T>(path: string, init: { method?: string; body?: unknown; file?: Blob; signal?: AbortSignal } = {}): Promise<T> {
  let response = await rawFetch(path, init);
  if (response.status === 401) {
    const renewed = await refreshMemberSession();
    if (renewed) response = await rawFetch(path, init);
    if (response.status === 401) unauthorizedListeners.forEach((listener) => listener());
  }
  return (await parse(response, path)) as T;
}

async function authPost(path: string, body?: unknown): Promise<MemberAuthResponse> {
  const session = MemberAuthResponseSchema.parse(await parse(await rawFetch(`/auth${path}`, { method: 'POST', body, auth: false }), path));
  accessToken = session.accessToken;
  return session;
}

export const memberAuthApi = {
  async invite(token: string, signal?: AbortSignal): Promise<MemberInviteInfo> {
    const path = `/auth/invite?token=${encodeURIComponent(token)}`;
    return MemberInviteInfoSchema.parse(await parse(await rawFetch(path, { signal, auth: false }), path));
  },
  activate: (input: MemberActivateInput) => authPost('/activate', input),
  login: (input: MemberLoginInput) => authPost('/login', input),
  async logout(): Promise<void> {
    await parse(await rawFetch('/auth/logout', { method: 'POST', auth: false }), '/auth/logout');
    accessToken = null;
  },
};

export const memberApi = {
  me: async (signal?: AbortSignal): Promise<MemberProfile> => MemberProfileSchema.parse(await request('/me', { signal })),
  today: async (signal?: AbortSignal): Promise<MemberToday> => MemberTodaySchema.parse(await request('/today', { signal })),
  sessions: async (limit: number, signal?: AbortSignal): Promise<WorkoutSessionListResponse> =>
    WorkoutSessionListResponseSchema.parse(await request(`/workout-sessions?limit=${limit}`, { signal })),
  logSession: async (input: LogWorkoutSessionInput): Promise<WorkoutSession> =>
    WorkoutSessionSchema.parse(await request('/workout-sessions', { method: 'POST', body: input })),
  progress: async (signal?: AbortSignal): Promise<MemberAppProgress> => MemberAppProgressSchema.parse(await request('/progress', { signal })),
  wods: async (from: string, to: string, signal?: AbortSignal): Promise<WodListResponse> =>
    WodListResponseSchema.parse(await request(`/wods?from=${from}&to=${to}`, { signal })),
  wod: async (id: string, signal?: AbortSignal): Promise<MemberWod> =>
    MemberWodSchema.parse(await request(`/wods/${encodeURIComponent(id)}`, { signal })),
  saveWodResult: async (id: string, input: Omit<SaveWodResultInput, 'memberId'>): Promise<MemberWod> =>
    MemberWodSchema.parse(await request(`/wods/${encodeURIComponent(id)}/result`, { method: 'PUT', body: input })),
  classes: async (signal?: AbortSignal): Promise<MemberClassesResponse> => MemberClassesResponseSchema.parse(await request('/classes', { signal })),
  bookClass: async (input: MemberBookClassInput): Promise<MemberClassesResponse> =>
    MemberClassesResponseSchema.parse(await request('/class-bookings', { method: 'POST', body: input })),
  cancelClass: async (bookingId: string): Promise<MemberClassesResponse> =>
    MemberClassesResponseSchema.parse(await request(`/class-bookings/${encodeURIComponent(bookingId)}/cancel`, { method: 'POST' })),
  account: async (signal?: AbortSignal): Promise<MemberAccount> => MemberAccountSchema.parse(await request('/account', { signal })),
  pixNotice: async (chargeId: string): Promise<MemberAccount> =>
    MemberAccountSchema.parse(await request(`/charges/${encodeURIComponent(chargeId)}/pix-notice`, { method: 'POST' })),
  contract: async (signal?: AbortSignal): Promise<MemberContract> => MemberContractSchema.parse(await request('/contract', { signal })),
  signContract: async (input: SignMemberContractInput): Promise<MemberContract> => MemberContractSchema.parse(await request('/contract/sign', { method: 'POST', body: input })),
  certificate: async (signal?: AbortSignal): Promise<MemberCertificates> => MemberCertificatesSchema.parse(await request('/certificate', { signal })),
  sendCertificate: async (file: Blob, issuedOn: string): Promise<MemberCertificates> =>
    MemberCertificatesSchema.parse(await request(`/certificate?${new URLSearchParams({ issuedOn, consent: '1' })}`, { method: 'POST', file })),
  changePassword: async (input: MemberChangePasswordInput): Promise<void> => { await request('/password', { method: 'POST', body: input }); },
  checkInStatus: async (signal?: AbortSignal): Promise<MemberCheckInStatus> => MemberCheckInStatusSchema.parse(await request('/checkin-status', { signal })),
  checkinCode: async (signal?: AbortSignal): Promise<CheckinCode> => CheckinCodeSchema.parse(await request('/checkin-code', { signal })),
  saveMannequinLook: async (look: MannequinLook): Promise<MannequinLook> =>
    MannequinLookSchema.parse(await request('/mannequin-look', { method: 'PUT', body: look })),
};
