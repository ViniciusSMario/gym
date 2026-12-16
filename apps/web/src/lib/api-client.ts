import {
  ApiErrorEnvelopeSchema,
  RefreshTokenResponseSchema,
  TENANT_HEADERS,
} from '@shapeiro/contracts';
import type {
  ApiErrorCode,
  FieldError,
  RefreshTokenResponse,
} from '@shapeiro/contracts';
import { ptBR } from '../i18n';

export const API_BASE_URL = (
  process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001/api/v1'
).replace(/\/+$/, '');

export class ShapeiroApiError extends Error {
  readonly statusCode: number;
  readonly code: ApiErrorCode | 'NETWORK_ERROR' | 'UNKNOWN_ERROR';
  readonly requestId?: string;
  readonly path?: string;
  readonly details: readonly FieldError[];
  readonly isNetworkError: boolean;

  constructor(params: {
    message: string;
    statusCode: number;
    code: ApiErrorCode | 'NETWORK_ERROR' | 'UNKNOWN_ERROR';
    requestId?: string;
    path?: string;
    details?: readonly FieldError[];
    isNetworkError?: boolean;
  }) {
    super(params.message);
    this.name = 'ShapeiroApiError';
    this.statusCode = params.statusCode;
    this.code = params.code;
    this.requestId = params.requestId;
    this.path = params.path;
    this.details = params.details ?? [];
    this.isNetworkError = Boolean(params.isNetworkError);
  }
}

export interface ApiRequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  /** Arquivo enviado cru (ex.: imagem do exercício); exige Content-Type em headers. */
  rawBody?: Blob;
  headers?: Record<string, string>;
  signal?: AbortSignal;
  /** Desativa tentativa automática de refresh em 401 (usado nas rotas /auth/*). */
  skipAuthRefresh?: boolean;
  /** Sobrescreve ou omite o cabeçalho x-unit-id nesta chamada. */
  unitId?: string | null;
}

type RefreshListener = (response: RefreshTokenResponse) => void;
type UnauthorizedListener = () => void;

let inMemoryAccessToken: string | null = null;
let inMemoryUnitId: string | null = null;
let inflightRefresh: Promise<RefreshTokenResponse | null> | null = null;

const refreshListeners = new Set<RefreshListener>();
const unauthorizedListeners = new Set<UnauthorizedListener>();

export function setAccessToken(token: string | null) {
  inMemoryAccessToken = token;
}

export function getAccessToken(): string | null {
  return inMemoryAccessToken;
}

export function setActiveUnitHeader(unitId: string | null) {
  inMemoryUnitId = unitId;
}

export function getActiveUnitHeader(): string | null {
  return inMemoryUnitId;
}

export function clearClientAuthState() {
  inMemoryAccessToken = null;
  inMemoryUnitId = null;
}

export function subscribeToAuthRefresh(listener: RefreshListener): () => void {
  refreshListeners.add(listener);
  return () => {
    refreshListeners.delete(listener);
  };
}

export function subscribeToUnauthorized(listener: UnauthorizedListener): () => void {
  unauthorizedListeners.add(listener);
  return () => {
    unauthorizedListeners.delete(listener);
  };
}

function buildUrl(path: string): string {
  const normalized = path.startsWith('/') ? path : `/${path}`;
  return `${API_BASE_URL}${normalized}`;
}

async function parseJsonSafely(response: Response): Promise<unknown> {
  const contentType = response.headers.get('content-type') ?? '';
  if (!contentType.includes('application/json')) {
    return null;
  }
  try {
    return await response.json();
  } catch {
    return null;
  }
}

function mapFallbackMessage(status: number): string {
  if (status === 401) return ptBR.errors.unauthorized;
  if (status === 403) return ptBR.errors.forbidden;
  if (status === 429) return ptBR.errors.rateLimited;
  return ptBR.errors.genericDescription;
}

export function toShapeiroApiError(status: number, payload: unknown, fallbackPath: string): ShapeiroApiError {
  const parsed = ApiErrorEnvelopeSchema.safeParse(payload);
  if (parsed.success) {
    const err = parsed.data.error;
    return new ShapeiroApiError({
      message: err.message,
      statusCode: err.statusCode,
      code: err.code,
      requestId: err.requestId,
      path: err.path,
      details: err.details,
    });
  }

  const rawMessage =
    typeof payload === 'object' &&
    payload !== null &&
    'message' in payload &&
    typeof (payload as { message?: unknown }).message === 'string'
      ? (payload as { message: string }).message
      : mapFallbackMessage(status);

  return new ShapeiroApiError({
    message: rawMessage,
    statusCode: status,
    code: status === 401 ? 'UNAUTHORIZED' : status === 403 ? 'FORBIDDEN' : 'UNKNOWN_ERROR',
    path: fallbackPath,
  });
}

/**
 * Executa POST /auth/refresh deduplicado (single-flight) para evitar corrida
 * de rotação de refresh token entre requisições concorrentes (T03).
 */
export async function performTokenRefresh(): Promise<RefreshTokenResponse | null> {
  if (inflightRefresh) {
    return inflightRefresh;
  }

  inflightRefresh = (async () => {
    try {
      const response = await fetch(buildUrl('/auth/refresh'), {
        method: 'POST',
        credentials: 'include',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({}),
      });

      if (!response.ok) {
        if (response.status === 401) {
          clearClientAuthState();
        }
        return null;
      }

      const payload = await parseJsonSafely(response);
      const parsed = RefreshTokenResponseSchema.safeParse(payload);
      if (parsed.success) {
        setAccessToken(parsed.data.tokens.accessToken);
        refreshListeners.forEach((listener) => listener(parsed.data));
        return parsed.data;
      }

      // Compatibilidade caso o backend retorne apenas { accessToken } em cookie-only
      if (
        typeof payload === 'object' &&
        payload !== null &&
        'accessToken' in payload &&
        typeof (payload as { accessToken?: unknown }).accessToken === 'string'
      ) {
        setAccessToken((payload as { accessToken: string }).accessToken);
      }

      return null;
    } catch {
      return null;
    } finally {
      inflightRefresh = null;
    }
  })();

  return inflightRefresh;
}

async function executeFetch(path: string, options: ApiRequestOptions): Promise<Response> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
    ...options.headers,
  };

  if (options.body !== undefined && options.rawBody === undefined && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }

  if (inMemoryAccessToken && !headers.Authorization) {
    headers.Authorization = `Bearer ${inMemoryAccessToken}`;
  }

  const effectiveUnitId = options.unitId !== undefined ? options.unitId : inMemoryUnitId;
  if (effectiveUnitId) {
    headers[TENANT_HEADERS.UNIT_ID] = effectiveUnitId;
  }

  try {
    return await fetch(buildUrl(path), {
      method: options.method ?? 'GET',
      credentials: 'include',
      headers,
      body: options.rawBody ?? (options.body !== undefined ? JSON.stringify(options.body) : undefined),
      signal: options.signal,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw error;
    }
    throw new ShapeiroApiError({
      message: ptBR.errors.offlineDescription,
      statusCode: 0,
      code: 'NETWORK_ERROR',
      path,
      isNetworkError: true,
    });
  }
}

export async function apiRequest<T>(
  path: string,
  options: ApiRequestOptions = {},
): Promise<T> {
  let response = await executeFetch(path, options);

  if (response.status === 401 && !options.skipAuthRefresh) {
    const refreshed = await performTokenRefresh();
    if (refreshed || inMemoryAccessToken) {
      response = await executeFetch(path, options);
    }

    if (response.status === 401) {
      clearClientAuthState();
      unauthorizedListeners.forEach((listener) => listener());
    }
  }

  if (response.status === 204) {
    return undefined as T;
  }

  const payload = await parseJsonSafely(response);

  if (!response.ok) {
    throw toShapeiroApiError(response.status, payload, path);
  }

  return payload as T;
}
