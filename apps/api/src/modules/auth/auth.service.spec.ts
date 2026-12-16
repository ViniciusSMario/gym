import { JwtService } from '@nestjs/jwt';
import { PERMISSIONS, SessionUserSchema } from '@shapeiro/contracts';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiException } from '../../common/exceptions/api.exception';
import type { PrismaService } from '../../prisma/prisma.service';
import type { AuditService } from '../audit/audit.service';
import { AuthService } from './auth.service';
import { PasswordService } from './password.service';
import { TokenService } from './token.service';

const TEST_JWT_SECRET = 'test-jwt-secret-not-for-prod-phase0-min-32-chars';

function createHydratedUser(params: {
  id?: string;
  organizationId?: string;
  email?: string;
  passwordHash: string;
  allUnitsAccess?: boolean;
  units?: Array<{ id: string; isActive: boolean; isDefault: boolean; deletedAt: Date | null }>;
  unitAccesses?: Array<{ unitId: string; isDefault: boolean }>;
}) {
  const organizationId = params.organizationId ?? 'org_a';
  const units = (
    params.units ?? [
      { id: 'unit_a1', isActive: true, isDefault: true, deletedAt: null },
      { id: 'unit_a2', isActive: true, isDefault: false, deletedAt: null },
    ]
  ).map((u, idx) => ({
    id: u.id,
    organizationId,
    name: `Unidade ${idx + 1}`,
    slug: `unidade-${idx + 1}`,
    code: `U0${idx + 1}`,
    timezone: 'America/Sao_Paulo',
    isDefault: u.isDefault,
    isActive: u.isActive,
    deletedAt: u.deletedAt,
  }));

  return {
    id: params.id ?? 'usr_admin_a',
    organizationId,
    email: params.email ?? 'admin@orga.local',
    passwordHash: params.passwordHash,
    fullName: 'Ana Gestora',
    displayName: 'Ana',
    avatarUrl: null,
    locale: 'pt-BR',
    status: 'ACTIVE' as const,
    allUnitsAccess: params.allUnitsAccess ?? true,
    deletedAt: null,
    role: {
      id: 'role_admin',
      code: 'ADMIN',
      name: 'Administrador',
      rolePermissions: [
        { permission: { key: PERMISSIONS.ORGANIZATION_READ } },
        { permission: { key: PERMISSIONS.UNITS_READ } },
        { permission: { key: PERMISSIONS.UNITS_CREATE } },
      ],
    },
    unitAccesses: params.unitAccesses ?? [],
    organization: {
      id: organizationId,
      name: 'Academia Shapeiro A',
      slug: 'academia-shapeiro-a',
      locale: 'pt-BR',
      timezone: 'America/Sao_Paulo',
      currency: 'BRL',
      status: 'ACTIVE' as const,
      brandName: 'Shapeiro A',
      logoUrl: null,
      faviconUrl: null,
      primaryColor: '#d95838',
      accentColor: '#267d4c',
      deletedAt: null,
      modules: [
        { moduleKey: 'core', enabled: true },
        { moduleKey: 'finance', enabled: true },
        { moduleKey: 'crossfit', enabled: false },
      ],
      units,
    },
  };
}

describe('PasswordService & TokenService (UNIT-02)', () => {
  it('gera hash bcrypt >= 12 diferente de texto puro e valida corretamente', async () => {
    const passwordService = new PasswordService();
    expect(passwordService.getCostFactor()).toBeGreaterThanOrEqual(12);

    const plain = 'TestPass!Phase0';
    const hash = await passwordService.hash(plain);

    expect(hash).not.toBe(plain);
    expect(hash.startsWith('$2')).toBe(true);
    expect(await passwordService.verify(plain, hash)).toBe(true);
    expect(await passwordService.verify('WrongPass!Phase0', hash)).toBe(false);
  });

  it('gera refresh token opaco com hash determinístico e assina/verifica JWT HS256', async () => {
    process.env.JWT_ACCESS_SECRET = TEST_JWT_SECRET;
    process.env.JWT_ACCESS_TTL = '15m';

    const tokenService = new TokenService(new JwtService());
    const rt1 = tokenService.generateRefreshToken();
    const rt2 = tokenService.generateRefreshToken();

    expect(rt1.rawToken.length).toBeGreaterThanOrEqual(40);
    expect(rt1.rawToken).not.toBe(rt2.rawToken);
    expect(rt1.tokenHash).toBe(tokenService.hashRefreshToken(rt1.rawToken));
    expect(rt1.tokenHash).not.toBe(rt1.rawToken);

    const signed = await tokenService.signAccessToken({
      sub: 'usr_1',
      orgId: 'org_1',
      sid: 'fam_1',
    });
    const decoded = await tokenService.verifyAccessToken(signed.token);
    expect(decoded.sub).toBe('usr_1');
    expect(decoded.orgId).toBe('org_1');
    expect(decoded.sid).toBe('fam_1');
    expect(signed.expiresAt.getTime()).toBeGreaterThan(Date.now());
  });
});

describe('AuthService — login, rotação, reuse detection e singleUnitMode', () => {
  let passwordService: PasswordService;
  let tokenService: TokenService;
  let auditService: { record: ReturnType<typeof vi.fn> };
  let prismaMock: {
    user: { findMany: ReturnType<typeof vi.fn>; findFirst: ReturnType<typeof vi.fn>; update: ReturnType<typeof vi.fn> };
    refreshToken: {
      create: ReturnType<typeof vi.fn>;
      findUnique: ReturnType<typeof vi.fn>;
      updateMany: ReturnType<typeof vi.fn>;
    };
    $transaction: ReturnType<typeof vi.fn>;
  };
  let authService: AuthService;
  let validPasswordHash: string;

  beforeAll(async () => {
    passwordService = new PasswordService();
    validPasswordHash = await passwordService.hash('TestPass!Phase0');
  });

  beforeEach(() => {
    process.env.JWT_ACCESS_SECRET = TEST_JWT_SECRET;
    tokenService = new TokenService(new JwtService());

    auditService = {
      record: vi.fn().mockResolvedValue(undefined),
    };

    prismaMock = {
      user: {
        findMany: vi.fn(),
        findFirst: vi.fn(),
        update: vi.fn().mockResolvedValue({}),
      },
      refreshToken: {
        create: vi.fn().mockResolvedValue({ id: 'rt_new_id' }),
        findUnique: vi.fn(),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      $transaction: vi.fn(async (cb: (tx: unknown) => Promise<unknown>) => cb(prismaMock)),
    };

    authService = new AuthService(
      prismaMock as unknown as PrismaService,
      passwordService,
      tokenService,
      auditService as unknown as AuditService,
    );
  });

  it('autentica usuário válido, retorna SessionUser sem passwordHash e calcula singleUnitMode', async () => {
    const singleUnitUser = createHydratedUser({
      organizationId: 'org_b',
      email: 'admin@orgb.local',
      passwordHash: validPasswordHash,
      units: [{ id: 'unit_b1', isActive: true, isDefault: true, deletedAt: null }],
    });
    prismaMock.user.findMany.mockResolvedValue([singleUnitUser]);

    const response = await authService.login(
      { email: 'admin@orgb.local', password: 'TestPass!Phase0' },
      { ipAddress: '127.0.0.1', userAgent: 'vitest' },
    );

    expect(response.tokens.tokenType).toBe('Bearer');
    expect(response.user.singleUnitMode).toBe(true);
    expect(response.user.organizationId).toBe('org_b');
    expect('passwordHash' in response.user).toBe(false);
    expect(() => SessionUserSchema.parse(response.user)).not.toThrow();

    expect(prismaMock.refreshToken.create).toHaveBeenCalledTimes(1);
    expect(prismaMock.user.update).toHaveBeenCalledWith({
      where: { organizationId_id: { organizationId: 'org_b', id: singleUnitUser.id } },
      data: { lastLoginAt: expect.any(Date) },
    });
    const createdTokenData = prismaMock.refreshToken.create.mock.calls[0]![0].data;
    expect(response.tokens.refreshToken).toEqual(expect.any(String));
    expect(createdTokenData.tokenHash).toBe(
      tokenService.hashRefreshToken(response.tokens.refreshToken!),
    );
    expect(createdTokenData.tokenHash).not.toBe(response.tokens.refreshToken);

    expect(auditService.record).toHaveBeenCalledWith(
      expect.objectContaining({
        organizationId: 'org_b',
        actorUserId: singleUnitUser.id,
        action: 'auth.login.success',
      }),
    );
  });

  it('retorna 401 genérico para senha inválida ou e-mail inexistente sem gravar senha na auditoria', async () => {
    const user = createHydratedUser({ passwordHash: validPasswordHash });
    prismaMock.user.findMany.mockResolvedValueOnce([user]);

    await expect(
      authService.login({ email: user.email, password: 'WrongPassword!123' }),
    ).rejects.toMatchObject({
      code: 'INVALID_CREDENTIALS',
      message: 'Credenciais inválidas.',
    });

    expect(auditService.record).toHaveBeenCalledWith(
      expect.objectContaining({
        organizationId: user.organizationId,
        action: 'auth.login.failed',
      }),
    );
    expect(JSON.stringify(auditService.record.mock.calls[0])).not.toContain('WrongPassword!123');

    prismaMock.user.findMany.mockResolvedValueOnce([]);
    await expect(
      authService.login({ email: 'naoexiste@orga.local', password: 'TestPass!Phase0' }),
    ).rejects.toMatchObject({
      code: 'INVALID_CREDENTIALS',
      message: 'Credenciais inválidas.',
    });
  });

  it('rotaciona refresh token em transação atômica e substitui o token antigo', async () => {
    const user = createHydratedUser({ passwordHash: validPasswordHash });
    const oldRaw = 'rt_old_opaque_token_value';
    const oldHash = tokenService.hashRefreshToken(oldRaw);

    prismaMock.refreshToken.findUnique.mockResolvedValue({
      id: 'rt_1',
      organizationId: user.organizationId,
      userId: user.id,
      tokenHash: oldHash,
      familyId: 'fam_01',
      expiresAt: new Date(Date.now() + 60_000),
      revokedAt: null,
      replacedByTokenId: null,
      user,
    });

    const refreshed = await authService.refresh(oldRaw, { ipAddress: '127.0.0.1' });

    expect(refreshed.tokens.refreshToken).not.toBe(oldRaw);
    expect(refreshed.user.singleUnitMode).toBe(false);
    expect(prismaMock.refreshToken.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          familyId: 'fam_01',
          organizationId: user.organizationId,
        }),
      }),
    );
    expect(prismaMock.refreshToken.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'rt_1', organizationId: user.organizationId, revokedAt: null },
        data: expect.objectContaining({ replacedByTokenId: 'rt_new_id' }),
      }),
    );
  });

  it('detecta reuso de refresh token já revogado, revoga toda a família em cascata e audita', async () => {
    const user = createHydratedUser({ passwordHash: validPasswordHash });
    const reusedRaw = 'rt_already_rotated_token';

    prismaMock.refreshToken.findUnique.mockResolvedValue({
      id: 'rt_old',
      organizationId: user.organizationId,
      userId: user.id,
      tokenHash: tokenService.hashRefreshToken(reusedRaw),
      familyId: 'fam_compromised',
      expiresAt: new Date(Date.now() + 60_000),
      revokedAt: new Date(Date.now() - 10_000),
      replacedByTokenId: 'rt_child',
      user,
    });

    await expect(
      authService.refresh(reusedRaw, { ipAddress: '10.0.0.9', userAgent: 'attacker' }),
    ).rejects.toThrow(ApiException);

    expect(prismaMock.refreshToken.updateMany).toHaveBeenCalledWith({
      where: {
        organizationId: user.organizationId,
        familyId: 'fam_compromised',
        revokedAt: null,
      },
      data: { revokedAt: expect.any(Date) },
    });

    expect(auditService.record).toHaveBeenCalledWith(
      expect.objectContaining({
        organizationId: user.organizationId,
        actorUserId: user.id,
        action: 'auth.refresh.reuse_detected',
        resourceId: 'fam_compromised',
      }),
    );
  });

  it('revoga família de tokens no logout e registra auth.logout', async () => {
    const raw = 'rt_logout_token';
    prismaMock.refreshToken.findUnique.mockResolvedValue({
      id: 'rt_9',
      organizationId: 'org_a',
      userId: 'usr_admin_a',
      familyId: 'fam_9',
    });

    const result = await authService.logout({ refreshToken: raw });
    expect(result).toEqual({ success: true });
    expect(prismaMock.refreshToken.updateMany).toHaveBeenCalledWith({
      where: { organizationId: 'org_a', familyId: 'fam_9', revokedAt: null },
      data: { revokedAt: expect.any(Date) },
    });
    expect(auditService.record).toHaveBeenCalledWith(
      expect.objectContaining({
        organizationId: 'org_a',
        actorUserId: 'usr_admin_a',
        action: 'auth.logout',
      }),
    );
  });

  it('revoga todas as sessões pelo refresh token mesmo sem Bearer ativo', async () => {
    prismaMock.refreshToken.findUnique.mockResolvedValue({
      id: 'rt_9', organizationId: 'org_a', userId: 'usr_admin_a', familyId: 'fam_9',
    });
    await authService.logout({ refreshToken: 'rt_valid', revokeAllSessions: true });
    expect(prismaMock.refreshToken.updateMany).toHaveBeenCalledWith({
      where: { organizationId: 'org_a', userId: 'usr_admin_a', revokedAt: null },
      data: { revokedAt: expect.any(Date) },
    });
  });

  it('rejeita organização removida em /auth/me e aplica papel da unidade ativa', async () => {
    const user = createHydratedUser({ passwordHash: validPasswordHash,
      unitAccesses: [{ unitId: 'unit_a1', isDefault: true }] });
    (user.organization as { deletedAt: Date | null }).deletedAt = new Date();
    prismaMock.user.findFirst.mockResolvedValueOnce(user);
    await expect(authService.getSessionUser('org_a', user.id)).rejects.toMatchObject({ code: 'UNAUTHORIZED' });

    user.organization.deletedAt = null;
    (user.unitAccesses[0] as unknown as Record<string, unknown>).role = {
      id: 'role_unit', code: 'UNIT_MANAGER', name: 'Gerente da unidade', deletedAt: null,
      rolePermissions: [{ permission: { key: PERMISSIONS.UNITS_UPDATE } }],
    };
    prismaMock.user.findFirst.mockResolvedValueOnce(user);
    const session = await authService.getSessionUser('org_a', user.id, 'unit_a1');
    expect(session.role.code).toBe('UNIT_MANAGER');
    expect(session.permissions).toEqual([PERMISSIONS.UNITS_UPDATE]);
  });
});
