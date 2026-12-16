import { ApiErrorEnvelopeSchema, PERMISSION_CATALOG } from '@shapeiro/contracts';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createPhase0TestContext,
  loginAs,
  PHASE0_TEST_ALLOWED_ORIGIN,
  PHASE0_TEST_PASSWORD,
  type Phase0TestContext,
  teardownPhase0TestContext,
} from './helpers/phase0-test-harness';

/**
 * BUSINESS-RULES.md §2 (unidade principal + aviso de login) e §15 (nunca zero OWNER ativo)
 * contra a API real e o PostgreSQL de teste.
 */
describe('Regras de negócio — §2 unidade principal e §15 dono ativo (BR-02-*, BR-15-*)', () => {
  let ctx: Phase0TestContext;
  let adminA: string;

  const activeDefaults = async (organizationId: string) =>
    ctx.prisma.unit.findMany({
      where: { organizationId, deletedAt: null, isActive: true, isDefault: true },
      select: { id: true },
    });

  beforeAll(async () => {
    ctx = await createPhase0TestContext();
    adminA = (await loginAs(ctx.httpServer, ctx.fixtures.orgA.adminA)).accessToken;
  });

  afterAll(async () => {
    if (ctx) await teardownPhase0TestContext(ctx);
  });

  it('BR-02-01: desmarcar isDefault da única principal retorna 409 e não altera o banco', async () => {
    const res = await request(ctx.httpServer)
      .patch(`/api/v1/units/${ctx.fixtures.orgA.unitA1Id}`)
      .set('Authorization', `Bearer ${adminA}`)
      .send({ isDefault: false })
      .expect(409);
    const err = ApiErrorEnvelopeSchema.parse(res.body).error;
    expect(err.code).toBe('CONFLICT');
    expect(err.details?.[0]?.code).toBe('default_unit_required');
    expect((await activeDefaults(ctx.fixtures.orgA.id)).map((u) => u.id)).toEqual([ctx.fixtures.orgA.unitA1Id]);
  });

  it('BR-02-02: desativar a principal promove a unidade ativa mais antiga e audita a promoção', async () => {
    const oldest = await ctx.prisma.unit.create({
      data: {
        organizationId: ctx.fixtures.orgA.id, name: 'Unidade Antiga', slug: 'unit-a-antiga',
        isDefault: false, isActive: true, createdAt: new Date('2020-01-01T00:00:00.000Z'),
      },
    });

    const res = await request(ctx.httpServer)
      .patch(`/api/v1/units/${ctx.fixtures.orgA.unitA1Id}`)
      .set('Authorization', `Bearer ${adminA}`)
      .send({ isActive: false })
      .expect(200);
    expect(res.body.isActive).toBe(false);
    expect(res.body.isDefault).toBe(false);

    expect((await activeDefaults(ctx.fixtures.orgA.id)).map((u) => u.id)).toEqual([oldest.id]);
    const audit = await ctx.prisma.auditLog.findFirst({
      where: { organizationId: ctx.fixtures.orgA.id, action: 'unit.default_promoted', resourceId: oldest.id },
    });
    expect(audit).not.toBeNull();
  });

  it('BR-02-03: unidade inativa não pode ser marcada como principal (409)', async () => {
    const res = await request(ctx.httpServer)
      .patch(`/api/v1/units/${ctx.fixtures.orgA.unitA1Id}`)
      .set('Authorization', `Bearer ${adminA}`)
      .send({ isDefault: true })
      .expect(409);
    expect(ApiErrorEnvelopeSchema.parse(res.body).error.code).toBe('CONFLICT');
  });

  it('BR-02-04: a última unidade ativa não pode ser desativada e não existe rota para excluir unidade', async () => {
    const [currentDefault] = await activeDefaults(ctx.fixtures.orgA.id);
    // Desativa a outra unidade ativa: sobra só a principal
    await request(ctx.httpServer)
      .patch(`/api/v1/units/${ctx.fixtures.orgA.unitA2Id}`)
      .set('Authorization', `Bearer ${adminA}`)
      .send({ isActive: false })
      .expect(200);
    const res = await request(ctx.httpServer)
      .patch(`/api/v1/units/${currentDefault!.id}`)
      .set('Authorization', `Bearer ${adminA}`)
      .send({ isActive: false })
      .expect(409);
    expect(ApiErrorEnvelopeSchema.parse(res.body).error.message).toContain('ao menos uma unidade ativa');
    await request(ctx.httpServer)
      .delete(`/api/v1/units/${currentDefault!.id}`)
      .set('Authorization', `Bearer ${adminA}`)
      .expect(404);
    expect((await activeDefaults(ctx.fixtures.orgA.id)).map((u) => u.id)).toEqual([currentDefault!.id]);
  });

  it('BR-02-05: login de usuário sem unidade ativa recebe aviso claro (403 no_active_unit) e nenhuma sessão é criada', async () => {
    // staffA1 só tem acesso à A1, desativada no BR-02-02
    const before = await ctx.prisma.refreshToken.count({ where: { userId: ctx.fixtures.orgA.staffA1.id } });
    const res = await request(ctx.httpServer)
      .post('/api/v1/auth/login')
      .set('Origin', PHASE0_TEST_ALLOWED_ORIGIN)
      .send({ email: ctx.fixtures.orgA.staffA1.email, password: ctx.fixtures.orgA.staffA1.password })
      .expect(403);
    const err = ApiErrorEnvelopeSchema.parse(res.body).error;
    expect(err.code).toBe('UNIT_ACCESS_DENIED');
    expect(err.details?.[0]?.code).toBe('no_active_unit');
    expect(err.message).toContain('Fale com o dono');
    expect(res.headers['set-cookie']).toBeUndefined();
    expect(await ctx.prisma.refreshToken.count({ where: { userId: ctx.fixtures.orgA.staffA1.id } })).toBe(before);

    // Senha errada continua 401 genérico (não revela o estado das unidades)
    await request(ctx.httpServer)
      .post('/api/v1/auth/login')
      .send({ email: ctx.fixtures.orgA.staffA1.email, password: 'SenhaErrada!123' })
      .expect(401);
  });

  describe('§15 — nunca zero OWNER ativo', () => {
    let ownerRoleId: string;
    let superRoleId: string;
    let owner1: { id: string; email: string; password: string };
    let owner2: { id: string; email: string; password: string };
    let superUser: { id: string; email: string; password: string };

    beforeAll(async () => {
      const orgId = ctx.fixtures.orgA.id;
      const runId = ctx.fixtures.runId;
      const permissions = await ctx.prisma.permission.findMany({
        where: { key: { in: PERMISSION_CATALOG.map((p) => p.key) } }, select: { id: true },
      });
      const createRole = async (code: string, isSystem: boolean) => {
        const role = await ctx.prisma.role.create({ data: { organizationId: orgId, code, name: code, isSystem } });
        await ctx.prisma.rolePermission.createMany({
          data: permissions.map((p) => ({ organizationId: orgId, roleId: role.id, permissionId: p.id })),
        });
        return role.id;
      };
      ownerRoleId = await createRole('OWNER', true);
      // Papel personalizado com todas as permissões, mas que não é OWNER
      superRoleId = await createRole('SUPER', false);

      const passwordHash = await ctx.passwordService.hash(PHASE0_TEST_PASSWORD);
      const createUser = async (label: string, roleId: string) => {
        const email = `${label}.${runId}@phase0.test`;
        const user = await ctx.prisma.user.create({
          data: { organizationId: orgId, roleId, email, passwordHash, fullName: label, status: 'ACTIVE', allUnitsAccess: true },
        });
        return { id: user.id, email, password: PHASE0_TEST_PASSWORD };
      };
      owner1 = await createUser('owner1', ownerRoleId);
      owner2 = await createUser('owner2', ownerRoleId);
      superUser = await createUser('super', superRoleId);
    });

    const activeOwners = () =>
      ctx.prisma.user.count({
        where: { organizationId: ctx.fixtures.orgA.id, deletedAt: null, status: 'ACTIVE', role: { code: 'OWNER' } },
      });

    it('BR-15-01: com dois donos, um pode rebaixar o outro; o último dono não pode ser rebaixado nem suspenso (409)', async () => {
      const token1 = (await loginAs(ctx.httpServer, owner1)).accessToken;
      await request(ctx.httpServer)
        .patch(`/api/v1/users/${owner2.id}`)
        .set('Authorization', `Bearer ${token1}`)
        .send({ roleId: ctx.fixtures.orgA.roleAdminId })
        .expect(200);
      expect(await activeOwners()).toBe(1);

      const superToken = (await loginAs(ctx.httpServer, superUser)).accessToken;
      for (const body of [{ roleId: ctx.fixtures.orgA.roleAdminId }, { status: 'SUSPENDED' }]) {
        const res = await request(ctx.httpServer)
          .patch(`/api/v1/users/${owner1.id}`)
          .set('Authorization', `Bearer ${superToken}`)
          .send(body)
          .expect(409);
        const err = ApiErrorEnvelopeSchema.parse(res.body).error;
        expect(err.details?.[0]?.code).toBe('last_active_owner');
      }
      expect(await activeOwners()).toBe(1);

      // Editar dados não sensíveis do último dono continua permitido
      await request(ctx.httpServer)
        .patch(`/api/v1/users/${owner1.id}`)
        .set('Authorization', `Bearer ${superToken}`)
        .send({ fullName: 'Dono Principal' })
        .expect(200);
    });

    it('BR-15-02: dois donos rebaixando um ao outro ao mesmo tempo: só um vence e sobra 1 dono ativo', async () => {
      await ctx.prisma.user.update({ where: { id: owner2.id }, data: { roleId: ownerRoleId } });
      expect(await activeOwners()).toBe(2);
      const [token1, token2] = await Promise.all([
        loginAs(ctx.httpServer, owner1).then((s) => s.accessToken),
        loginAs(ctx.httpServer, owner2).then((s) => s.accessToken),
      ]);

      const results = await Promise.all([
        request(ctx.httpServer).patch(`/api/v1/users/${owner2.id}`)
          .set('Authorization', `Bearer ${token1}`).send({ roleId: ctx.fixtures.orgA.roleAdminId }),
        request(ctx.httpServer).patch(`/api/v1/users/${owner1.id}`)
          .set('Authorization', `Bearer ${token2}`).send({ roleId: ctx.fixtures.orgA.roleAdminId }),
      ]);
      const statuses = results.map((r) => r.status).sort();
      // O perdedor recebe 409 (último dono) ou 403 (já foi rebaixado e perdeu o privilégio)
      expect(statuses.filter((s) => s === 200)).toHaveLength(1);
      expect(statuses.filter((s) => s === 409 || s === 403)).toHaveLength(1);
      expect(await activeOwners()).toBe(1);
    });
  });
});
