import { PERMISSIONS } from '@shapeiro/contracts';
import { describe, expect, it, vi } from 'vitest';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import type { AuthenticatedUser, RequestWithContext, TenantContext } from '../common/types/request-context';
import type { PrismaService } from '../prisma/prisma.service';
import { AuditController } from './audit/audit.controller';
import type { AuditService } from './audit/audit.service';
import { AuthController } from './auth/auth.controller';
import { REFRESH_TOKEN_COOKIE_NAME } from './auth/auth.constants';
import type { AuthService } from './auth/auth.service';
import type { PasswordService } from './auth/password.service';
import type { TokenService } from './auth/token.service';
import { ModulesService } from './modules/modules.service';
import { SafeBrandingSchema } from './organizations/organizations.controller';
import { UsersService } from './users/users.service';

// Testes unitários com Prisma mockado. Integração contra PostgreSQL real fica na suíte e2e (test/).

const tenant: TenantContext = { organizationId: 'org_a', unitId: null, requestId: 'req_1' };

function actor(overrides: Partial<AuthenticatedUser> = {}): AuthenticatedUser {
  return {
    userId: 'usr_actor', organizationId: 'org_a', sessionFamilyId: 'fam', roleId: 'role_mgr',
    roleCode: 'RECEPTIONIST', roleName: 'Recepção',
    permissions: [PERMISSIONS.USERS_READ, PERMISSIONS.USERS_CREATE, PERMISSIONS.USERS_UPDATE,
      PERMISSIONS.ROLES_CREATE, PERMISSIONS.ROLES_UPDATE],
    allUnitsAccess: false, accessibleUnitIds: ['unit_1'], unitRoleOverrides: {}, ...overrides,
  };
}

const audit = () => ({ record: vi.fn().mockResolvedValue(undefined) });

describe('[T03/T05] POST /auth/refresh com cookie HttpOnly', () => {
  function setup() {
    const authService = { refresh: vi.fn().mockResolvedValue({
      tokens: { accessToken: 'jwt', refreshToken: 'raw_new', tokenType: 'Bearer', expiresIn: 900 },
      user: { id: 'usr' },
    }) };
    const tokenService = { getRefreshTtlMs: () => 1000 };
    const controller = new AuthController(authService as unknown as AuthService, tokenService as unknown as TokenService);
    const res = { cookie: vi.fn(), clearCookie: vi.fn() };
    const req = { cookies: { [REFRESH_TOKEN_COOKIE_NAME]: 'raw_old' }, headers: {}, ip: '127.0.0.1' } as unknown as RequestWithContext;
    return { authService, controller, res, req };
  }

  it('rejeita campos extras no body mesmo com token vindo do cookie', async () => {
    const { controller, res, req, authService } = setup();
    await expect(controller.refresh({ organizationId: 'org_b' }, req, res as never)).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    expect(authService.refresh).not.toHaveBeenCalled();
  });

  it('não expõe o refresh token no JSON quando a sessão usa cookie', async () => {
    const { controller, res, req } = setup();
    const result = await controller.refresh({}, req, res as never);
    expect(result.tokens).not.toHaveProperty('refreshToken');
    expect(res.cookie).toHaveBeenCalledWith(REFRESH_TOKEN_COOKIE_NAME, 'raw_new', expect.objectContaining({ httpOnly: true }));
  });
});

describe('PATCH /organization — white label seguro', () => {
  const pipe = new ZodValidationPipe(SafeBrandingSchema);
  it('rejeita javascript: e data: em URLs de logo/ícone e aceita https', () => {
    expect(() => pipe.transform({ branding: { logoUrl: 'javascript:alert(1)' } })).toThrow();
    expect(() => pipe.transform({ branding: { faviconUrl: 'data:image/png;base64,AAAA' } })).toThrow();
    expect(() => pipe.transform({ organizationId: 'org_b' })).toThrow();
    expect(() => pipe.transform({ branding: { logoUrl: 'http://cdn.example.com/logo.png' } })).toThrow();
    expect(pipe.transform({ branding: { logoUrl: '/uploads/logo.png' } })).toMatchObject({ branding: { logoUrl: '/uploads/logo.png' } });
    expect(pipe.transform({ name: 'Academia', branding: { logoUrl: 'https://cdn.example.com/logo.png' } }))
      .toMatchObject({ branding: { logoUrl: 'https://cdn.example.com/logo.png' } });
  });
});

describe('PATCH /modules', () => {
  it('não permite desativar o módulo core nem gravar nada', async () => {
    const prisma = { $transaction: vi.fn(), organizationModule: { findMany: vi.fn() } };
    const service = new ModulesService(prisma as unknown as PrismaService, audit() as unknown as AuditService);
    await expect(service.update('org_a', 'usr', { modules: [{ moduleKey: 'core', enabled: false }] } as never))
      .rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});

describe('POST/PATCH /users — tenant, escopo e anti-escalada', () => {
  function setup(targetRoleKeys: string[] = [PERMISSIONS.USERS_READ]) {
    const prisma = {
      user: { findFirst: vi.fn().mockResolvedValue({ id: 'usr_target', organizationId: 'org_a', email: 't@a.local',
        roleId: 'role_target', allUnitsAccess: false, unitAccesses: [{ unitId: 'unit_1', isDefault: true }] }) },
      role: { findFirst: vi.fn().mockResolvedValue({ id: 'role_target',
        rolePermissions: targetRoleKeys.map((key) => ({ permission: { key } })) }) },
      unit: { count: vi.fn().mockResolvedValue(1) },
      $transaction: vi.fn(),
    };
    const passwords = { hash: vi.fn().mockResolvedValue('hash') };
    const service = new UsersService(prisma as unknown as PrismaService, passwords as unknown as PasswordService,
      audit() as unknown as AuditService);
    return { prisma, service };
  }

  it('impede o ator de alterar o próprio papel ou status', async () => {
    const { service, prisma } = setup();
    await expect(service.update('org_a', actor({ userId: 'usr_target' }), 'usr_target', { roleId: 'role_owner' }))
      .rejects.toMatchObject({ code: 'PERMISSION_DENIED' });
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('impede gerenciar usuário mais privilegiado (ex.: trocar senha do dono)', async () => {
    const { service, prisma } = setup([PERMISSIONS.AUDIT_READ]);
    await expect(service.update('org_a', actor(), 'usr_target', { password: 'NovaSenha!123' }))
      .rejects.toMatchObject({ code: 'PERMISSION_DENIED' });
    expect(prisma.user.findFirst.mock.calls[0]![0].where).toMatchObject({ organizationId: 'org_a', id: 'usr_target' });
  });

  it('impede conceder acesso a todas as unidades ou a unidade fora do escopo', async () => {
    const { service } = setup();
    await expect(service.create('org_a', actor(), { email: 'n@a.local', password: 'Senha!12345', fullName: 'Novo',
      roleId: 'role_target', allUnitsAccess: true, unitIds: [], specialties: [] })).rejects.toMatchObject({ code: 'PERMISSION_DENIED' });
    await expect(service.create('org_a', actor(), { email: 'n@a.local', password: 'Senha!12345', fullName: 'Novo',
      roleId: 'role_target', allUnitsAccess: false, unitIds: ['unit_other'], specialties: [] })).rejects.toMatchObject({ code: 'UNIT_ACCESS_DENIED' });
  });
});

describe('GET /audit-logs', () => {
  it('filtra pela organização da sessão e rejeita cursor de outro tenant', async () => {
    const prisma = { auditLog: { findFirst: vi.fn().mockResolvedValue(null), findMany: vi.fn().mockResolvedValue([]) } };
    const controller = new AuditController(prisma as unknown as PrismaService);
    await expect(controller.list(tenant, { take: 10, cursor: 'log_org_b' })).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    expect(prisma.auditLog.findFirst.mock.calls[0]![0].where).toEqual({ organizationId: 'org_a', id: 'log_org_b' });
    await controller.list(tenant, { take: 10 });
    expect(prisma.auditLog.findMany.mock.calls[0]![0].where).toEqual({ organizationId: 'org_a' });
  });
});

