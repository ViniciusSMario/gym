import { PERMISSIONS } from '@shapeiro/contracts';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createPhase0TestContext,
  loginAs,
  type Phase0TestContext,
  teardownPhase0TestContext,
} from './helpers/phase0-test-harness';

describe('Fase 0 — Gestão central com banco real', () => {
  let ctx: Phase0TestContext;
  let adminA: string;
  let adminB: string;
  let viewerA: string;

  beforeAll(async () => {
    ctx = await createPhase0TestContext();
    adminA = (await loginAs(ctx.httpServer, ctx.fixtures.orgA.adminA)).accessToken;
    adminB = (await loginAs(ctx.httpServer, ctx.fixtures.orgB.adminB)).accessToken;
    viewerA = (await loginAs(ctx.httpServer, ctx.fixtures.orgA.viewerA)).accessToken;
  });

  afterAll(async () => {
    if (ctx) await teardownPhase0TestContext(ctx);
  });

  it('cria usuário no tenant A com um perfil existente, sem expor hash ou dados no tenant B', async () => {
    const roleId = ctx.fixtures.orgA.roleStaffId;

    const email = `new.${ctx.fixtures.runId}@phase0.test`;
    const userResponse = await request(ctx.httpServer)
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${adminA}`)
      .send({ email, password: 'TestPass!Phase0', fullName: 'Usuário de teste',
        roleId, allUnitsAccess: false, unitIds: [ctx.fixtures.orgA.unitA1Id] })
      .expect(201);
    const userId = userResponse.body.id as string;
    expect(userResponse.body.organizationId).toBe(ctx.fixtures.orgA.id);
    expect(userResponse.body.unitIds).toEqual([ctx.fixtures.orgA.unitA1Id]);
    expect(JSON.stringify(userResponse.body)).not.toContain('passwordHash');

    const saved = await ctx.prisma.user.findFirst({ where: { organizationId: ctx.fixtures.orgA.id, id: userId } });
    expect(saved?.email).toBe(email);
    expect(saved?.passwordHash).not.toBe('TestPass!Phase0');

    const usersB = await request(ctx.httpServer)
      .get('/api/v1/users')
      .set('Authorization', `Bearer ${adminB}`)
      .expect(200);
    expect(JSON.stringify(usersB.body)).not.toContain(email);

    await request(ctx.httpServer)
      .patch(`/api/v1/users/${userId}`)
      .set('Authorization', `Bearer ${adminB}`)
      .send({ fullName: 'Invasão' })
      .expect(404);
    expect((await ctx.prisma.user.findFirstOrThrow({ where: { organizationId: ctx.fixtures.orgA.id, id: userId } })).fullName)
      .toBe('Usuário de teste');
  });

  it('perfis são fixos (sem criar/editar) e não há vínculo com perfil de outro tenant', async () => {
    await request(ctx.httpServer)
      .post('/api/v1/roles')
      .set('Authorization', `Bearer ${adminA}`)
      .send({ code: 'ESCALATION', name: 'Escalada', permissions: [PERMISSIONS.FINANCE_REFUND] })
      .expect(404);
    await request(ctx.httpServer)
      .patch(`/api/v1/roles/${ctx.fixtures.orgA.roleStaffId}`)
      .set('Authorization', `Bearer ${adminA}`)
      .send({ name: 'Invasão' })
      .expect(404);
    await request(ctx.httpServer)
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${adminA}`)
      .send({ email: `cross.${ctx.fixtures.runId}@phase0.test`, password: 'TestPass!Phase0',
        fullName: 'Usuário cruzado', roleId: ctx.fixtures.orgB.roleAdminId,
        allUnitsAccess: false, unitIds: [ctx.fixtures.orgB.unitB1Id] })
      .expect(400);
    expect(await ctx.prisma.user.count({ where: { email: `cross.${ctx.fixtures.runId}@phase0.test` } })).toBe(0);
  });

  it('bloqueia gestão sem permissão e preserva o módulo core', async () => {
    await request(ctx.httpServer).get('/api/v1/users')
      .set('Authorization', `Bearer ${viewerA}`).expect(403);
    await request(ctx.httpServer).get('/api/v1/audit-logs')
      .set('Authorization', `Bearer ${viewerA}`).expect(403);
    await request(ctx.httpServer).patch('/api/v1/modules')
      .set('Authorization', `Bearer ${viewerA}`)
      .send({ modules: [{ moduleKey: 'finance', enabled: false }] }).expect(403);
    await request(ctx.httpServer).patch('/api/v1/modules')
      .set('Authorization', `Bearer ${adminA}`)
      .send({ modules: [{ moduleKey: 'core', enabled: false }] }).expect(400);
    expect((await ctx.prisma.organizationModule.findUniqueOrThrow({
      where: { organizationId_moduleKey: { organizationId: ctx.fixtures.orgA.id, moduleKey: 'core' } },
    })).enabled).toBe(true);
  });

  it('rejeita cursor de auditoria de outro tenant', async () => {
    const foreignLog = await ctx.prisma.auditLog.create({ data: {
      organizationId: ctx.fixtures.orgB.id, actorUserId: ctx.fixtures.orgB.adminB.id,
      action: 'test.foreign', resourceType: 'test',
    } });
    await request(ctx.httpServer).get(`/api/v1/audit-logs?cursor=${foreignLog.id}`)
      .set('Authorization', `Bearer ${adminA}`).expect(400);
  });

  it('MOD-01: base não desliga, módulo que ainda não existe não liga e os opcionais ligam e desligam', async () => {
    const patch = (modules: object[]) => request(ctx.httpServer).patch('/api/v1/modules')
      .set('Authorization', `Bearer ${adminA}`).send({ modules });
    await patch([{ moduleKey: 'finance', enabled: false }]).expect(400);
    await patch([{ moduleKey: 'access', enabled: false }]).expect(400);
    await patch([{ moduleKey: 'inventory_pos', enabled: true }]).expect(400);
    await patch([{ moduleKey: 'workouts', enabled: false }, { moduleKey: 'crm', enabled: false }, { moduleKey: 'portals', enabled: false }]).expect(200);
    await patch([{ moduleKey: 'workouts', enabled: true }, { moduleKey: 'crm', enabled: true }, { moduleKey: 'portals', enabled: true }]).expect(200);
  });
});
