import {
  ApiErrorEnvelopeSchema,
  DEFAULT_ROLE_PERMISSIONS,
  LoginResponseSchema,
  MODULE_CATALOG,
  PERMISSIONS,
  SYSTEM_ROLE_CODES,
} from '@shapeiro/contracts';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createPhase0BareApp,
  extractRefreshCookie,
  loginAs,
  PHASE0_TEST_ALLOWED_ORIGIN,
  type Phase0BareApp,
} from './helpers/phase0-test-harness';

/** BUSINESS-RULES.md §1 — primeiro acesso, contra a API real e o PostgreSQL de teste vazio. */
describe('Primeiro acesso — §1 (BR-01-*)', () => {
  let ctx: Phase0BareApp;
  const createdOrgIds: string[] = [];

  const payload = (suffix: string) => ({
    organization: { name: `Academia Onboarding ${suffix}`, slug: `onb-${suffix}` },
    unit: { name: 'Matriz', slug: 'matriz' },
    owner: { fullName: 'Dono Teste', email: `dono.${suffix}@onboarding.test`, password: 'DonoForte!2026' },
  });

  beforeAll(async () => {
    ctx = await createPhase0BareApp();
    const existing = await ctx.prisma.organization.count();
    if (existing > 0) {
      await ctx.app.close();
      throw new Error(
        `O primeiro acesso exige shapeiro_test sem organizações (há ${existing}). Rode as suítes em série (fileParallelism: false) ou limpe o banco de teste.`,
      );
    }
  });

  afterAll(async () => {
    if (!ctx) return;
    try {
      const orgIds = createdOrgIds;
      if (orgIds.length) {
        const where = { organizationId: { in: orgIds } };
        await ctx.prisma.auditLog.deleteMany({ where });
        await ctx.prisma.refreshToken.deleteMany({ where });
        await ctx.prisma.userUnitAccess.deleteMany({ where });
        await ctx.prisma.user.deleteMany({ where });
        await ctx.prisma.rolePermission.deleteMany({ where });
        await ctx.prisma.role.deleteMany({ where });
        await ctx.prisma.unit.deleteMany({ where });
        await ctx.prisma.organizationModule.deleteMany({ where });
        await ctx.prisma.organization.deleteMany({ where: { id: { in: orgIds } } });
      }
    } finally {
      await ctx.app.close();
    }
  });

  it('BR-01-01: status indica primeiro acesso disponível e body com chave extra é recusado (400)', async () => {
    const status = await request(ctx.httpServer).get('/api/v1/onboarding/status').expect(200);
    expect(status.body).toEqual({ required: true });

    const bad = await request(ctx.httpServer)
      .post('/api/v1/onboarding')
      .send({ ...payload('extra'), owner: { ...payload('extra').owner, roleId: 'hack' } })
      .expect(400);
    expect(ApiErrorEnvelopeSchema.parse(bad.body).error.code).toBe('VALIDATION_ERROR');
    expect(await ctx.prisma.organization.count()).toBe(0);
  });

  it('BR-01-02: duas tentativas simultâneas criam só uma academia; a outra recebe 409', async () => {
    const [a, b] = await Promise.all([
      request(ctx.httpServer).post('/api/v1/onboarding').set('Origin', PHASE0_TEST_ALLOWED_ORIGIN).send(payload('a')),
      request(ctx.httpServer).post('/api/v1/onboarding').set('Origin', PHASE0_TEST_ALLOWED_ORIGIN).send(payload('b')),
    ]);
    expect([a.status, b.status].sort()).toEqual([201, 409]);
    const orgs = await ctx.prisma.organization.findMany({ select: { id: true } });
    createdOrgIds.push(...orgs.map((o) => o.id));
    expect(orgs).toHaveLength(1);

    const winner = a.status === 201 ? a : b;
    const loser = a.status === 201 ? b : a;
    expect(ApiErrorEnvelopeSchema.parse(loser.body).error.details?.[0]?.code).toBe('onboarding_closed');

    // Resposta = sessão do dono, refresh só no cookie HttpOnly
    const session = LoginResponseSchema.parse(winner.body);
    expect(session.tokens.refreshToken).toBeUndefined();
    expect(extractRefreshCookie(winner.headers).rawHeader.toLowerCase()).toContain('httponly');
    expect(session.user.role.code).toBe('OWNER');
    expect(session.user.permissions).toContain(PERMISSIONS.RULES_MANAGE);
    expect(session.user.allUnitsAccess).toBe(true);
    expect(session.user.accessibleUnits).toHaveLength(1);
    expect(session.user.accessibleUnits[0]!.isDefault).toBe(true);
    expect(session.user.singleUnitMode).toBe(true);
  });

  it('BR-01-03: grava papéis padrão (§15), módulos padrão, unidade principal ativa, dono e auditoria', async () => {
    const organizationId = createdOrgIds[0]!;

    const units = await ctx.prisma.unit.findMany({ where: { organizationId } });
    expect(units).toHaveLength(1);
    expect(units[0]).toMatchObject({ isDefault: true, isActive: true, slug: 'matriz' });

    const roles = await ctx.prisma.role.findMany({
      where: { organizationId },
      include: { rolePermissions: { include: { permission: { select: { key: true } } } } },
    });
    expect(roles.map((r) => r.code).sort()).toEqual([...SYSTEM_ROLE_CODES].sort());
    for (const role of roles) {
      const expected = DEFAULT_ROLE_PERMISSIONS[role.code as keyof typeof DEFAULT_ROLE_PERMISSIONS];
      expect(role.rolePermissions.map((rp) => rp.permission.key).sort()).toEqual([...expected].sort());
      expect(role.isSystem).toBe(true);
    }
    const receptionist = roles.find((r) => r.code === 'RECEPTIONIST')!;
    expect(receptionist.name).toBe('Recepção');
    expect(receptionist.rolePermissions.map((rp) => rp.permission.key)).not.toContain(PERMISSIONS.RULES_MANAGE);

    const modules = await ctx.prisma.organizationModule.findMany({ where: { organizationId } });
    expect(modules).toHaveLength(MODULE_CATALOG.length);
    for (const item of MODULE_CATALOG) {
      expect(modules.find((m) => m.moduleKey === item.key)?.enabled).toBe(item.required || item.defaultEnabled);
    }

    const owners = await ctx.prisma.user.findMany({ where: { organizationId }, include: { role: true, unitAccesses: true } });
    expect(owners).toHaveLength(1);
    expect(owners[0]!.role.code).toBe('OWNER');
    expect(owners[0]!.passwordHash).not.toContain('DonoForte');
    expect(owners[0]!.unitAccesses).toHaveLength(1);

    const audit = await ctx.prisma.auditLog.findFirst({ where: { organizationId, action: 'organization.onboarded' } });
    expect(audit).not.toBeNull();
    expect(JSON.stringify(audit?.metadata ?? {})).not.toContain('DonoForte');
  });

  it('BR-01-04: depois do primeiro acesso a rota fica fechada e o dono entra pelo login normal', async () => {
    const status = await request(ctx.httpServer).get('/api/v1/onboarding/status').expect(200);
    expect(status.body).toEqual({ required: false });

    const again = await request(ctx.httpServer).post('/api/v1/onboarding').send(payload('c')).expect(409);
    expect(ApiErrorEnvelopeSchema.parse(again.body).error.details?.[0]?.code).toBe('onboarding_closed');
    expect(await ctx.prisma.organization.count()).toBe(1);

    const owner = await ctx.prisma.user.findFirstOrThrow({ where: { organizationId: createdOrgIds[0]! } });
    const login = await loginAs(ctx.httpServer, { email: owner.email, password: 'DonoForte!2026' });
    expect((login.body as { user: { role: { code: string } } }).user.role.code).toBe('OWNER');
  });
});
