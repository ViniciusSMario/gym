import type { ChangeOwnPasswordInput } from '@shapeiro/contracts';
import {
  AuditLogListResponseSchema,
  HealthCheckResponseSchema,
  RoleSchema,
  UnitListResponseSchema,
  UserListResponseSchema,
  UserSchema,
  LoginResponseSchema,
  OrganizationModulesResponseSchema,
  OrganizationSchema,
  PixSettingsResponseSchema,
  SessionResponseSchema,
  SessionUserSchema,
  UnitSchema,
} from '@shapeiro/contracts';
import type {
  AuditLogListResponse,
  AuditQuery,
  BrandImageKind,
  PixSettingsResponse,
  SavePixSettingsInput,
  CreateUserInput,
  Role,
  UpdateUserInput,
  User,
  HealthCheckResponse,
  LoginRequest,
  LoginResponse,
  LogoutRequest,
  Organization,
  OrganizationModulesResponse,
  RefreshTokenResponse,
  SessionUser,
  Unit,
  UpdateOrganizationInput,
  UpdateOrganizationModulesInput,
  UpdateUnitInput,
} from '@shapeiro/contracts';
import {
  apiRequest,
  clearClientAuthState,
  performTokenRefresh,
  ShapeiroApiError,
  setAccessToken,
} from './api-client';

function extractSessionUser(payload: unknown): SessionUser {
  const wrapped = SessionResponseSchema.safeParse(payload);
  if (wrapped.success) {
    return wrapped.data.user;
  }
  return SessionUserSchema.parse(payload);
}

export const authApi = {
  /** Troca a própria senha; as outras sessões da pessoa são encerradas. */
  async changePassword(input: ChangeOwnPasswordInput): Promise<void> {
    await apiRequest<void>('/auth/password', { method: 'POST', body: input });
  },

  async login(input: LoginRequest): Promise<LoginResponse> {
    const raw = await apiRequest<unknown>('/auth/login', {
      method: 'POST',
      body: input,
      skipAuthRefresh: true,
    });
    const parsed = LoginResponseSchema.parse(raw);
    setAccessToken(parsed.tokens.accessToken);
    return parsed;
  },

  async refresh(): Promise<RefreshTokenResponse | null> {
    return performTokenRefresh();
  },

  async getSession(): Promise<SessionUser> {
    try {
      const raw = await apiRequest<unknown>('/auth/me', {
        method: 'GET',
      });
      return extractSessionUser(raw);
    } catch (error) {
      if (error instanceof ShapeiroApiError && error.statusCode === 404) {
        const raw = await apiRequest<unknown>('/auth/session', {
          method: 'GET',
        });
        return extractSessionUser(raw);
      }
      throw error;
    }
  },

  async logout(input?: Partial<LogoutRequest>): Promise<void> {
    await apiRequest<unknown>('/auth/logout', {
      method: 'POST',
      body: { revokeAllSessions: input?.revokeAllSessions ?? false },
      skipAuthRefresh: true,
    });
    clearClientAuthState();
  },
};

export const organizationApi = {
  async get(signal?: AbortSignal): Promise<Organization> {
    const raw = await apiRequest<unknown>('/organization', {
      method: 'GET',
      signal,
    });
    return OrganizationSchema.parse(raw);
  },

  async update(input: UpdateOrganizationInput): Promise<Organization> {
    const raw = await apiRequest<unknown>('/organization', {
      method: 'PATCH',
      body: input,
    });
    return OrganizationSchema.parse(raw);
  },

  async pix(signal?: AbortSignal): Promise<PixSettingsResponse> {
    return PixSettingsResponseSchema.parse(await apiRequest<unknown>('/organization/pix', { method: 'GET', signal }));
  },
  async savePix(input: SavePixSettingsInput): Promise<PixSettingsResponse> {
    return PixSettingsResponseSchema.parse(await apiRequest<unknown>('/organization/pix', { method: 'PUT', body: input }));
  },
  async removePix(): Promise<PixSettingsResponse> {
    return PixSettingsResponseSchema.parse(await apiRequest<unknown>('/organization/pix', { method: 'DELETE' }));
  },

  async uploadBrandImage(kind: BrandImageKind, image: Blob): Promise<Organization> {
    return OrganizationSchema.parse(await apiRequest<unknown>(`/organization/brand-images/${kind}`, {
      method: 'POST', rawBody: image, headers: { 'Content-Type': image.type },
    }));
  },
};

export const unitsApi = {
  async list(signal?: AbortSignal): Promise<Unit[]> {
    const raw = await apiRequest<unknown>('/units', {
      method: 'GET',
      signal,
    });
    return UnitListResponseSchema.parse(raw).items;
  },

  async get(id: string, signal?: AbortSignal): Promise<Unit> {
    const raw = await apiRequest<unknown>(`/units/${encodeURIComponent(id)}`, {
      method: 'GET',
      signal,
    });
    return UnitSchema.parse(raw);
  },

  async update(id: string, input: UpdateUnitInput): Promise<Unit> {
    const raw = await apiRequest<unknown>(`/units/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: input,
    });
    return UnitSchema.parse(raw);
  },
};

export const modulesApi = {
  async list(signal?: AbortSignal): Promise<OrganizationModulesResponse> {
    const raw = await apiRequest<unknown>('/modules', { method: 'GET', signal });
    return OrganizationModulesResponseSchema.parse(raw);
  },

  async update(input: UpdateOrganizationModulesInput): Promise<OrganizationModulesResponse> {
    const raw = await apiRequest<unknown>('/modules', { method: 'PATCH', body: input });
    return OrganizationModulesResponseSchema.parse(raw);
  },
};

export const usersApi = {
  async list(signal?: AbortSignal): Promise<User[]> {
    const raw = await apiRequest<unknown>('/users', { method: 'GET', signal });
    return UserListResponseSchema.parse(raw);
  },

  async create(input: CreateUserInput): Promise<User> {
    const raw = await apiRequest<unknown>('/users', { method: 'POST', body: input });
    return UserSchema.parse(raw);
  },

  async update(id: string, input: UpdateUserInput): Promise<User> {
    const raw = await apiRequest<unknown>(`/users/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: input,
    });
    return UserSchema.parse(raw);
  },
};

export const rolesApi = {
  async list(signal?: AbortSignal): Promise<Role[]> {
    const raw = await apiRequest<unknown>('/roles', { method: 'GET', signal });
    return RoleSchema.array().parse(raw);
  },
};

export const auditApi = {
  async list(query: Partial<AuditQuery>, signal?: AbortSignal): Promise<AuditLogListResponse> {
    const params = new URLSearchParams();
    if (query.take) params.set('take', String(query.take));
    if (query.cursor) params.set('cursor', query.cursor);
    if (query.action) params.set('action', query.action);
    const suffix = params.toString() ? `?${params.toString()}` : '';
    const raw = await apiRequest<unknown>(`/audit-logs${suffix}`, { method: 'GET', signal });
    return AuditLogListResponseSchema.parse(raw);
  },
};

export const healthApi = {
  async check(signal?: AbortSignal): Promise<HealthCheckResponse> {
    const raw = await apiRequest<unknown>('/health', {
      method: 'GET',
      skipAuthRefresh: true,
      unitId: null,
      signal,
    });
    return HealthCheckResponseSchema.parse(raw);
  },
};
