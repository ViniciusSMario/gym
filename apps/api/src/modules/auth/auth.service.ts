import { randomUUID } from 'node:crypto';
import { HttpStatus, Injectable } from '@nestjs/common';
import {
  LoginRequest,
  LoginResponse,
  LoginResponseSchema,
  LogoutResponse,
  LogoutResponseSchema,
  ModuleKey,
  ModuleKeySchema,
  PermissionKey,
  PermissionKeySchema,
  RefreshTokenResponse,
  RefreshTokenResponseSchema,
  SessionUser,
  SessionUserSchema,
  UnitSummary, trainingAreasOf, type ChangeOwnPasswordInput, type ModalityCategory } from '@shapeiro/contracts';
import { ApiException } from '../../common/exceptions/api.exception';
import type { AuthenticatedUser } from '../../common/types/request-context';
import {
  computeSingleUnitMode,
  resolveActiveUnitId,
} from '../../common/utils/single-unit-mode';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { PasswordService } from './password.service';
import { TokenService } from './token.service';

export interface AuthRequestMeta {
  requestId?: string | null;
  ipAddress?: string | null;
  userAgent?: string | null;
  requestedUnitId?: string | null;
}

/** Resposta interna do serviço: o refresh token bruto é sempre emitido (o controller decide se expõe). */
export type IssuedLoginResponse = LoginResponse & { tokens: LoginResponse['tokens'] & { refreshToken: string } };
export type IssuedRefreshResponse = RefreshTokenResponse & {
  tokens: RefreshTokenResponse['tokens'] & { refreshToken: string };
};

function requireRefreshToken(value: string | undefined): string {
  if (!value) throw new Error('Refresh token não emitido.');
  return value;
}

interface HydratedRoleRecord {
  id: string;
  code: string;
  name: string;
  deletedAt?: Date | null;
  rolePermissions: Array<{
    permission: { key: string };
  }>;
}

interface HydratedUserRecord {
  id: string;
  organizationId: string;
  email: string;
  passwordHash: string;
  fullName: string;
  displayName: string | null;
  avatarUrl: string | null;
  locale: string;
  status: 'ACTIVE' | 'INVITED' | 'SUSPENDED' | 'INACTIVE';
  allUnitsAccess: boolean;
  /** Especialidades do professor (pode faltar em registros montados à mão nos testes). */
  specialties?: ModalityCategory[];
  deletedAt: Date | null;
  role: HydratedRoleRecord;
  unitAccesses: Array<{
    unitId: string;
    isDefault: boolean;
    role?: HydratedRoleRecord | null;
  }>;
  organization: {
    id: string;
    name: string;
    slug: string;
    locale: string;
    timezone: string;
    currency: string;
    status: 'ACTIVE' | 'SUSPENDED' | 'ARCHIVED';
    brandName: string | null;
    logoUrl: string | null;
    faviconUrl: string | null;
    primaryColor: string | null;
    accentColor: string | null;
    deletedAt: Date | null;
    modules: Array<{
      moduleKey: string;
      enabled: boolean;
    }>;
    units: Array<{
      id: string;
      organizationId: string;
      name: string;
      slug: string;
      code: string | null;
      timezone: string;
      isDefault: boolean;
      isActive: boolean;
      deletedAt: Date | null;
    }>;
  };
}

const USER_SESSION_INCLUDE = {
  role: {
    include: {
      rolePermissions: {
        include: {
          permission: { select: { key: true } },
        },
      },
    },
  },
  unitAccesses: {
    include: {
      role: {
        include: {
          rolePermissions: {
            include: {
              permission: { select: { key: true } },
            },
          },
        },
      },
    },
  },
  organization: {
    include: {
      modules: {
        select: {
          moduleKey: true,
          enabled: true,
        },
      },
      units: {
        where: { deletedAt: null },
        orderBy: [{ isDefault: 'desc' as const }, { name: 'asc' as const }],
      },
    },
  },
};

function isRoleActive(role: HydratedRoleRecord | null | undefined): role is HydratedRoleRecord {
  return Boolean(role && (role.deletedAt === undefined || role.deletedAt === null));
}

function extractRolePermissions(role: HydratedRoleRecord): PermissionKey[] {
  return Array.from(
    new Set(
      role.rolePermissions
        .map((item) => PermissionKeySchema.safeParse(item.permission.key))
        .filter((parsed): parsed is { success: true; data: PermissionKey } => parsed.success)
        .map((parsed) => parsed.data),
    ),
  );
}

/** Código em `details[].code` para o frontend exibir o aviso de "sem unidade ativa". */
export const NO_ACTIVE_UNIT_DETAIL_CODE = 'no_active_unit';
export const NO_ACTIVE_UNIT_MESSAGE =
  'Você não tem nenhuma unidade ativa nesta academia. Fale com o dono da academia para liberar seu acesso.';

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly passwordService: PasswordService,
    private readonly tokenService: TokenService,
    private readonly auditService: AuditService,
  ) {}

  async login(input: LoginRequest, meta: AuthRequestMeta = {}): Promise<IssuedLoginResponse> {
    const email = input.email.trim().toLowerCase();

    const users = (await this.prisma.user.findMany({
      where: {
        email,
        deletedAt: null,
        organization: {
          deletedAt: null,
          ...(input.organizationSlug ? { slug: input.organizationSlug } : {}),
        },
      },
      include: USER_SESSION_INCLUDE,
      take: 2,
    })) as unknown as HydratedUserRecord[];

    if (users.length !== 1) {
      await this.passwordService.verifyDummy(input.password);
      throw new ApiException(
        HttpStatus.UNAUTHORIZED,
        'INVALID_CREDENTIALS',
        'Credenciais inválidas.',
      );
    }

    const user = users[0]!;
    const passwordMatches = await this.passwordService.verify(
      input.password,
      user.passwordHash,
    );

    if (
      !passwordMatches ||
      user.status !== 'ACTIVE' ||
      !isRoleActive(user.role) ||
      user.organization.deletedAt !== null ||
      user.organization.status !== 'ACTIVE'
    ) {
      await this.auditService.record({
        organizationId: user.organizationId,
        actorUserId: null,
        action: 'auth.login.failed',
        resourceType: 'user',
        resourceId: user.id,
        requestId: meta.requestId ?? null,
        ipAddress: meta.ipAddress ?? null,
        userAgent: meta.userAgent ?? null,
        metadata: {
          reason: !passwordMatches ? 'invalid_password' : 'inactive_account_or_org',
        },
      });

      throw new ApiException(
        HttpStatus.UNAUTHORIZED,
        'INVALID_CREDENTIALS',
        'Credenciais inválidas.',
      );
    }

    // BUSINESS-RULES §2: sem unidade ativa acessível, aviso claro em vez de tela vazia.
    // Só depois da senha validada, para não revelar o estado da conta a terceiros.
    const sessionUser = this.buildSessionUser(user, meta.requestedUnitId);
    if (sessionUser.accessibleUnits.length === 0) {
      await this.auditService.record({
        organizationId: user.organizationId,
        actorUserId: user.id,
        action: 'auth.login.no_active_unit',
        resourceType: 'user',
        resourceId: user.id,
        requestId: meta.requestId ?? null,
        ipAddress: meta.ipAddress ?? null,
        userAgent: meta.userAgent ?? null,
      });
      throw new ApiException(
        HttpStatus.FORBIDDEN,
        'UNIT_ACCESS_DENIED',
        NO_ACTIVE_UNIT_MESSAGE,
        [{ field: 'units', code: NO_ACTIVE_UNIT_DETAIL_CODE, message: NO_ACTIVE_UNIT_MESSAGE }],
      );
    }

    const now = new Date();
    const familyId = randomUUID();
    const refresh = this.tokenService.generateRefreshToken(now);
    const access = await this.tokenService.signAccessToken({
      sub: user.id,
      orgId: user.organizationId,
      sid: familyId,
    });

    await this.prisma.$transaction(async (tx) => {
      await tx.refreshToken.create({
        data: {
          organizationId: user.organizationId,
          userId: user.id,
          tokenHash: refresh.tokenHash,
          familyId,
          expiresAt: refresh.expiresAt,
          ipAddress: meta.ipAddress ?? null,
          userAgent: meta.userAgent ? meta.userAgent.slice(0, 512) : null,
        },
      });

      await tx.user.update({
        where: {
          organizationId_id: {
            organizationId: user.organizationId,
            id: user.id,
          },
        },
        data: { lastLoginAt: now },
      });
    });

    await this.auditService.record({
      organizationId: user.organizationId,
      unitId: sessionUser.activeUnitId,
      actorUserId: user.id,
      action: 'auth.login.success',
      resourceType: 'session',
      resourceId: familyId,
      requestId: meta.requestId ?? null,
      ipAddress: meta.ipAddress ?? null,
      userAgent: meta.userAgent ?? null,
      metadata: {
        roleCode: sessionUser.role.code,
        singleUnitMode: sessionUser.singleUnitMode,
      },
    });

    const parsed = LoginResponseSchema.parse({
      tokens: {
        tokenType: 'Bearer',
        accessToken: access.token,
        accessTokenExpiresAt: access.expiresAt.toISOString(),
        refreshToken: refresh.rawToken,
        refreshTokenExpiresAt: refresh.expiresAt.toISOString(),
      },
      user: sessionUser,
    });
    return { ...parsed, tokens: { ...parsed.tokens, refreshToken: requireRefreshToken(parsed.tokens.refreshToken) } } satisfies IssuedLoginResponse;
  }

  async refresh(
    rawRefreshToken: string,
    meta: AuthRequestMeta = {},
  ): Promise<IssuedRefreshResponse> {
    if (!rawRefreshToken || rawRefreshToken.trim().length === 0) {
      throw new ApiException(
        HttpStatus.UNAUTHORIZED,
        'TOKEN_INVALID',
        'Refresh token ausente ou inválido.',
      );
    }

    const tokenHash = this.tokenService.hashRefreshToken(rawRefreshToken);
    const existing = (await this.prisma.refreshToken.findUnique({
      where: { tokenHash },
      include: {
        user: {
          include: USER_SESSION_INCLUDE,
        },
      },
    })) as unknown as
      | {
          id: string;
          organizationId: string;
          userId: string;
          tokenHash: string;
          familyId: string;
          expiresAt: Date;
          revokedAt: Date | null;
          replacedByTokenId: string | null;
          user: HydratedUserRecord;
        }
      | null;

    if (!existing) {
      throw new ApiException(
        HttpStatus.UNAUTHORIZED,
        'TOKEN_INVALID',
        'Refresh token inválido ou expirado.',
      );
    }

    const now = new Date();

    // Reuse detection: token já revogado/rotacionado -> revoga toda a família em cascata (T03 / AUTH-05)
    if (existing.revokedAt !== null) {
      await this.revokeTokenFamily(existing.organizationId, existing.familyId, now);
      await this.auditService.record({
        organizationId: existing.organizationId,
        actorUserId: existing.userId,
        action: 'auth.refresh.reuse_detected',
        resourceType: 'refresh_token',
        resourceId: existing.familyId,
        requestId: meta.requestId ?? null,
        ipAddress: meta.ipAddress ?? null,
        userAgent: meta.userAgent ?? null,
        metadata: {
          reusedTokenId: existing.id,
          familyId: existing.familyId,
        },
      });

      throw new ApiException(
        HttpStatus.UNAUTHORIZED,
        'TOKEN_REVOKED',
        'Reuso de token detectado. Toda a sessão foi revogada por segurança.',
      );
    }

    if (existing.expiresAt.getTime() <= now.getTime()) {
      await this.prisma.refreshToken.updateMany({
        where: {
          id: existing.id,
          organizationId: existing.organizationId,
          revokedAt: null,
        },
        data: { revokedAt: now },
      });

      throw new ApiException(
        HttpStatus.UNAUTHORIZED,
        'TOKEN_EXPIRED',
        'Refresh token expirado. Faça login novamente.',
      );
    }

    const user = existing.user;
    if (
      !user ||
      user.deletedAt !== null ||
      user.status !== 'ACTIVE' ||
      !isRoleActive(user.role) ||
      !user.organization ||
      user.organization.deletedAt !== null ||
      user.organization.status !== 'ACTIVE'
    ) {
      await this.revokeTokenFamily(existing.organizationId, existing.familyId, now);
      throw new ApiException(
        HttpStatus.UNAUTHORIZED,
        'TOKEN_REVOKED',
        'Sessão revogada: usuário, papel ou organização inativos.',
      );
    }

    const nextRefresh = this.tokenService.generateRefreshToken(now);
    let raceReuseDetected = false;

    await this.prisma.$transaction(async (tx) => {
      const created = await tx.refreshToken.create({
        data: {
          organizationId: existing.organizationId,
          userId: existing.userId,
          tokenHash: nextRefresh.tokenHash,
          familyId: existing.familyId,
          expiresAt: nextRefresh.expiresAt,
          ipAddress: meta.ipAddress ?? null,
          userAgent: meta.userAgent ? meta.userAgent.slice(0, 512) : null,
        },
      });

      const rotated = await tx.refreshToken.updateMany({
        where: {
          id: existing.id,
          organizationId: existing.organizationId,
          revokedAt: null,
        },
        data: {
          revokedAt: now,
          replacedByTokenId: created.id,
        },
      });

      if (rotated.count === 0) {
        raceReuseDetected = true;
        await tx.refreshToken.updateMany({
          where: {
            organizationId: existing.organizationId,
            familyId: existing.familyId,
            revokedAt: null,
          },
          data: { revokedAt: now },
        });
      }
    });

    if (raceReuseDetected) {
      await this.auditService.record({
        organizationId: existing.organizationId,
        actorUserId: existing.userId,
        action: 'auth.refresh.reuse_detected',
        resourceType: 'refresh_token',
        resourceId: existing.familyId,
        requestId: meta.requestId ?? null,
        ipAddress: meta.ipAddress ?? null,
        userAgent: meta.userAgent ?? null,
        metadata: {
          reusedTokenId: existing.id,
          familyId: existing.familyId,
          reason: 'concurrent_refresh_race',
        },
      });

      throw new ApiException(
        HttpStatus.UNAUTHORIZED,
        'TOKEN_REVOKED',
        'Reuso concorrente de token detectado. Toda a sessão foi revogada.',
      );
    }

    const access = await this.tokenService.signAccessToken({
      sub: user.id,
      orgId: user.organizationId,
      sid: existing.familyId,
    });

    const sessionUser = this.buildSessionUser(user, meta.requestedUnitId);

    const parsed = RefreshTokenResponseSchema.parse({
      tokens: {
        tokenType: 'Bearer',
        accessToken: access.token,
        accessTokenExpiresAt: access.expiresAt.toISOString(),
        refreshToken: nextRefresh.rawToken,
        refreshTokenExpiresAt: nextRefresh.expiresAt.toISOString(),
      },
      user: sessionUser,
    });
    return { ...parsed, tokens: { ...parsed.tokens, refreshToken: requireRefreshToken(parsed.tokens.refreshToken) } } satisfies IssuedRefreshResponse;
  }

  async logout(
    input: {
      refreshToken?: string;
      revokeAllSessions?: boolean;
      user?: AuthenticatedUser;
    },
    meta: AuthRequestMeta = {},
  ): Promise<LogoutResponse> {
    const now = new Date();

    if (input.revokeAllSessions && input.user) {
      await this.revokeAllUserTokens(input.user.organizationId, input.user.userId, now);

      await this.auditService.record({
        organizationId: input.user.organizationId,
        actorUserId: input.user.userId,
        action: 'auth.logout',
        resourceType: 'session',
        resourceId: input.user.sessionFamilyId,
        requestId: meta.requestId ?? null,
        ipAddress: meta.ipAddress ?? null,
        userAgent: meta.userAgent ?? null,
        metadata: { revokeAllSessions: true },
      });

      return LogoutResponseSchema.parse({ success: true });
    }

    if (input.refreshToken) {
      const tokenHash = this.tokenService.hashRefreshToken(input.refreshToken);
      const existing = await this.prisma.refreshToken.findUnique({
        where: { tokenHash },
        select: {
          id: true,
          organizationId: true,
          userId: true,
          familyId: true,
        },
      });

      if (existing) {
        if (input.revokeAllSessions) {
          await this.revokeAllUserTokens(existing.organizationId, existing.userId, now);
        } else {
          await this.revokeTokenFamily(existing.organizationId, existing.familyId, now);
        }

        await this.auditService.record({
          organizationId: existing.organizationId,
          actorUserId: existing.userId,
          action: 'auth.logout',
          resourceType: 'session',
          resourceId: existing.familyId,
          requestId: meta.requestId ?? null,
          ipAddress: meta.ipAddress ?? null,
          userAgent: meta.userAgent ?? null,
          metadata: { revokeAllSessions: Boolean(input.revokeAllSessions) },
        });
      }

      return LogoutResponseSchema.parse({ success: true });
    }

    if (input.user) {
      await this.revokeTokenFamily(
        input.user.organizationId,
        input.user.sessionFamilyId,
        now,
      );
      await this.auditService.record({
        organizationId: input.user.organizationId,
        actorUserId: input.user.userId,
        action: 'auth.logout',
        resourceType: 'session',
        resourceId: input.user.sessionFamilyId,
        requestId: meta.requestId ?? null,
        ipAddress: meta.ipAddress ?? null,
        userAgent: meta.userAgent ?? null,
        metadata: { revokeAllSessions: false },
      });
    }

    return LogoutResponseSchema.parse({ success: true });
  }

  async getSessionUser(
    organizationId: string,
    userId: string,
    requestedUnitId?: string | null,
  ): Promise<SessionUser> {
    const user = (await this.prisma.user.findFirst({
      where: {
        id: userId,
        organizationId,
        deletedAt: null,
      },
      include: USER_SESSION_INCLUDE,
    })) as unknown as HydratedUserRecord | null;

    if (
      !user ||
      user.status !== 'ACTIVE' ||
      !isRoleActive(user.role) ||
      !user.organization ||
      user.organization.deletedAt !== null ||
      user.organization.status !== 'ACTIVE'
    ) {
      throw new ApiException(
        HttpStatus.UNAUTHORIZED,
        'UNAUTHORIZED',
        'Usuário autenticado não encontrado ou inativo.',
      );
    }

    return this.buildSessionUser(user, requestedUnitId);
  }

  buildSessionUser(
    user: HydratedUserRecord,
    requestedUnitId?: string | null,
  ): SessionUser {
    const allOrgUnits = user.organization.units;
    const activeOrgUnits = allOrgUnits.filter((unit) => unit.isActive && !unit.deletedAt);
    const singleUnitMode = computeSingleUnitMode(allOrgUnits);

    const assignedUnitIds = new Set(user.unitAccesses.map((access) => access.unitId));
    const accessibleRaw = user.allUnitsAccess
      ? activeOrgUnits
      : activeOrgUnits.filter((unit) => assignedUnitIds.has(unit.id));

    const accessibleUnits: UnitSummary[] = accessibleRaw.map((unit) => ({
      id: unit.id,
      organizationId: unit.organizationId,
      name: unit.name,
      slug: unit.slug,
      code: unit.code,
      timezone: unit.timezone,
      isDefault: unit.isDefault,
      isActive: unit.isActive,
    }));

    const preferredUserDefaultUnitId =
      user.unitAccesses.find((access) => access.isDefault)?.unitId ?? null;

    const activeUnitId = resolveActiveUnitId(
      accessibleUnits,
      requestedUnitId,
      preferredUserDefaultUnitId,
    );

    // Aplica override de papel da unidade ativa (alinhado ao TenantGuard) [T01/T02]
    const activeUnitAccess = activeUnitId
      ? user.unitAccesses.find((access) => access.unitId === activeUnitId)
      : undefined;
    const effectiveRole =
      activeUnitAccess && isRoleActive(activeUnitAccess.role)
        ? activeUnitAccess.role
        : user.role;

    const permissions = extractRolePermissions(effectiveRole);

    const enabledModules = Array.from(
      new Set(
        user.organization.modules
          .filter((mod) => mod.enabled)
          .map((mod) => ModuleKeySchema.safeParse(mod.moduleKey))
          .filter((parsed): parsed is { success: true; data: ModuleKey } => parsed.success)
          .map((parsed) => parsed.data),
      ),
    );

    return SessionUserSchema.parse({
      id: user.id,
      organizationId: user.organizationId,
      email: user.email,
      fullName: user.fullName,
      displayName: user.displayName,
      avatarUrl: user.avatarUrl,
      locale: user.locale,
      status: user.status,
      role: {
        id: effectiveRole.id,
        code: effectiveRole.code,
        name: effectiveRole.name,
      },
      permissions,
      allUnitsAccess: user.allUnitsAccess,
      singleUnitMode,
      activeUnitId,
      accessibleUnits,
      enabledModules,
      trainingAreas: trainingAreasOf(effectiveRole.code, user.specialties ?? []),
      organization: {
        id: user.organization.id,
        name: user.organization.name,
        slug: user.organization.slug,
        locale: user.organization.locale,
        timezone: user.organization.timezone,
        currency: user.organization.currency,
        status: user.organization.status,
        branding: {
          brandName: user.organization.brandName,
          logoUrl: user.organization.logoUrl,
          faviconUrl: user.organization.faviconUrl,
          primaryColor: user.organization.primaryColor,
          accentColor: user.organization.accentColor,
        },
      },
    });
  }

  private async revokeTokenFamily(
    organizationId: string,
    familyId: string,
    revokedAt: Date,
  ): Promise<void> {
    await this.prisma.refreshToken.updateMany({
      where: {
        organizationId,
        familyId,
        revokedAt: null,
      },
      data: { revokedAt },
    });
  }

  /**
   * Troca a própria senha: confere a atual, grava a nova e derruba as outras sessões (fica só esta).
   * Assim o dono não precisa saber a senha de ninguém: ele define uma provisória e a pessoa troca.
   */
  async changeOwnPassword(user: AuthenticatedUser, input: ChangeOwnPasswordInput, meta: AuthRequestMeta = {}): Promise<void> {
    const row = await this.prisma.user.findFirst({
      where: { id: user.userId, organizationId: user.organizationId, deletedAt: null }, select: { passwordHash: true },
    });
    if (!row) throw new ApiException(HttpStatus.UNAUTHORIZED, 'UNAUTHORIZED', 'Sessão autenticada não encontrada.');
    if (!(await this.passwordService.verify(input.currentPassword, row.passwordHash))) {
      throw new ApiException(HttpStatus.BAD_REQUEST, 'VALIDATION_ERROR', 'A senha atual não confere.',
        [{ field: 'currentPassword', code: 'wrong_password', message: 'A senha atual não confere.' }]);
    }
    const now = new Date();
    const passwordHash = await this.passwordService.hash(input.newPassword);
    await this.prisma.$transaction([
      this.prisma.user.update({ where: { id: user.userId }, data: { passwordHash, passwordChangedAt: now } }),
      this.prisma.refreshToken.updateMany({
        where: { organizationId: user.organizationId, userId: user.userId, revokedAt: null, NOT: { familyId: user.sessionFamilyId } },
        data: { revokedAt: now },
      }),
    ]);
    await this.auditService.record({
      organizationId: user.organizationId, actorUserId: user.userId, action: 'auth.password_changed', resourceType: 'user', resourceId: user.userId,
      requestId: meta.requestId ?? null, ipAddress: meta.ipAddress ?? null, userAgent: meta.userAgent ?? null,
    });
  }

  private async revokeAllUserTokens(
    organizationId: string,
    userId: string,
    revokedAt: Date,
  ): Promise<void> {
    await this.prisma.refreshToken.updateMany({
      where: {
        organizationId,
        userId,
        revokedAt: null,
      },
      data: { revokedAt },
    });
  }
}
