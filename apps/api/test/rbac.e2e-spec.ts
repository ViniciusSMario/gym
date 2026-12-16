import {
  ApiErrorEnvelopeSchema,
  OrganizationSchema,
  PERMISSIONS,
  TENANT_HEADERS,
  UnitSchema,
} from '@shapeiro/contracts';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createPhase0TestContext,
  loginAs,
  type Phase0TestContext,
  teardownPhase0TestContext,
} from './helpers/phase0-test-harness';

describe('Fase 0 — Autorização Granular RBAC e Escopo de Unidade (RBAC-01..RBAC-05)', () => {
  let ctx: Phase0TestContext;
  let adminAToken: string;
  let staffA1Token: string;
  let viewerAToken: string;

  beforeAll(async () => {
    ctx = await createPhase0TestContext();
    adminAToken = (await loginAs(ctx.httpServer, ctx.fixtures.orgA.adminA)).accessToken;
    staffA1Token = (await loginAs(ctx.httpServer, ctx.fixtures.orgA.staffA1)).accessToken;
    viewerAToken = (await loginAs(ctx.httpServer, ctx.fixtures.orgA.viewerA)).accessToken;
  });

  afterAll(async () => {
    if (ctx) {
      await teardownPhase0TestContext(ctx);
    }
  });

  it('RBAC-01: adminA edita a unidade da academia e consulta a organização com persistência real e AuditLog', async () => {
    const orgRes = await request(ctx.httpServer)
      .get('/api/v1/organization')
      .set('Authorization', `Bearer ${adminAToken}`)
      .expect(200);

    const org = OrganizationSchema.parse(orgRes.body);
    expect(org.id).toBe(ctx.fixtures.orgA.id);

    const phone = `3899${ctx.fixtures.runId.slice(-6)}`;
    const updateRes = await request(ctx.httpServer)
      .patch(`/api/v1/units/${ctx.fixtures.orgA.unitA1Id}`)
      .set('Authorization', `Bearer ${adminAToken}`)
      .send({ phone })
      .expect(200);

    const updated = UnitSchema.parse(updateRes.body);
    expect(updated.organizationId).toBe(ctx.fixtures.orgA.id);
    expect(updated.phone).toBe(phone);

    const persisted = await ctx.prisma.unit.findFirst({
      where: { id: ctx.fixtures.orgA.unitA1Id, organizationId: ctx.fixtures.orgA.id },
    });
    expect(persisted?.phone).toBe(phone);

    const audit = await ctx.prisma.auditLog.findFirst({
      where: {
        organizationId: ctx.fixtures.orgA.id,
        actorUserId: ctx.fixtures.orgA.adminA.id,
        action: 'unit.updated',
        resourceId: ctx.fixtures.orgA.unitA1Id,
      },
    });
    expect(audit).not.toBeNull();
  });

  it('RBAC-02: viewerA pode ler unidades (200), mas é bloqueado ao tentar editar (403) sem alterar o banco', async () => {
    const listRes = await request(ctx.httpServer)
      .get('/api/v1/units')
      .set('Authorization', `Bearer ${viewerAToken}`)
      .expect(200);

    expect(Array.isArray(listRes.body.items)).toBe(true);
    expect(listRes.body.items.length).toBeGreaterThanOrEqual(1);

    const before = await ctx.prisma.unit.findFirst({ where: { id: ctx.fixtures.orgA.unitA2Id } });
    const blockedRes = await request(ctx.httpServer)
      .patch(`/api/v1/units/${ctx.fixtures.orgA.unitA2Id}`)
      .set('Authorization', `Bearer ${viewerAToken}`)
      .send({ name: 'Tentativa Viewer' })
      .expect(403);

    const err = ApiErrorEnvelopeSchema.parse(blockedRes.body);
    expect(err.error.code).toBe('PERMISSION_DENIED');

    const after = await ctx.prisma.unit.findFirst({ where: { id: ctx.fixtures.orgA.unitA2Id } });
    expect(after?.name).toBe(before?.name);

    const deniedAudit = await ctx.prisma.auditLog.findFirst({
      where: {
        organizationId: ctx.fixtures.orgA.id,
        actorUserId: ctx.fixtures.orgA.viewerA.id,
        action: 'security.permission_denied',
      },
      orderBy: { createdAt: 'desc' },
    });
    expect(deniedAudit).not.toBeNull();
  });

  it('RBAC-03: staffA1 sem privilégio administrativo é bloqueado (403) ao editar a unidade', async () => {
    const forbiddenRes = await request(ctx.httpServer)
      .patch(`/api/v1/units/${ctx.fixtures.orgA.unitA1Id}`)
      .set('Authorization', `Bearer ${staffA1Token}`)
      .send({ name: 'Unidade Staff Proibida' })
      .expect(403);

    const err = ApiErrorEnvelopeSchema.parse(forbiddenRes.body);
    expect(err.error.code).toBe('PERMISSION_DENIED');
  });

  it('RBAC-03b: criar e excluir unidade não existem mais (academia única)', async () => {
    await request(ctx.httpServer)
      .post('/api/v1/units')
      .set('Authorization', `Bearer ${adminAToken}`)
      .send({ name: 'Segunda Unidade', slug: `segunda-${ctx.fixtures.runId}` })
      .expect(404);
    await request(ctx.httpServer)
      .delete(`/api/v1/units/${ctx.fixtures.orgA.unitA2Id}`)
      .set('Authorization', `Bearer ${adminAToken}`)
      .expect(404);
    expect(await ctx.prisma.unit.count({ where: { organizationId: ctx.fixtures.orgA.id, deletedAt: null } })).toBe(2);
  });

  it('RBAC-04: staffA1 restrito a unitA1 acessa unitA1 (200) e é bloqueado ao enviar x-unit-id de unitA2 (403)', async () => {
    const allowedRes = await request(ctx.httpServer)
      .get('/api/v1/units')
      .set('Authorization', `Bearer ${staffA1Token}`)
      .set(TENANT_HEADERS.UNIT_ID, ctx.fixtures.orgA.unitA1Id)
      .expect(200);

    const visibleIds = (allowedRes.body.items as Array<{ id: string }>).map((u) => u.id);
    expect(visibleIds).toEqual([ctx.fixtures.orgA.unitA1Id]);

    const deniedRes = await request(ctx.httpServer)
      .get('/api/v1/units')
      .set('Authorization', `Bearer ${staffA1Token}`)
      .set(TENANT_HEADERS.UNIT_ID, ctx.fixtures.orgA.unitA2Id)
      .expect(403);

    const err = ApiErrorEnvelopeSchema.parse(deniedRes.body);
    expect(err.error.code).toBe('UNIT_ACCESS_DENIED');

    const unitDeniedAudit = await ctx.prisma.auditLog.findFirst({
      where: {
        organizationId: ctx.fixtures.orgA.id,
        actorUserId: ctx.fixtures.orgA.staffA1.id,
        action: 'security.cross_tenant_blocked',
        resourceId: ctx.fixtures.orgA.unitA2Id,
      },
      orderBy: { createdAt: 'desc' },
    });
    expect(unitDeniedAudit).not.toBeNull();
  });

  it('RBAC-05: revogação de permissão no papel do viewerA propaga imediatamente sem esperar expiração do JWT', async () => {
    await request(ctx.httpServer)
      .get('/api/v1/units')
      .set('Authorization', `Bearer ${viewerAToken}`)
      .expect(200);

    const unitsReadPerm = await ctx.prisma.permission.findUniqueOrThrow({
      where: { key: PERMISSIONS.UNITS_READ },
      select: { id: true },
    });

    await ctx.prisma.rolePermission.delete({
      where: {
        organizationId_roleId_permissionId: {
          organizationId: ctx.fixtures.orgA.id,
          roleId: ctx.fixtures.orgA.roleViewerId,
          permissionId: unitsReadPerm.id,
        },
      },
    });

    try {
      const revokedRes = await request(ctx.httpServer)
        .get('/api/v1/units')
        .set('Authorization', `Bearer ${viewerAToken}`)
        .expect(403);

      expect(ApiErrorEnvelopeSchema.parse(revokedRes.body).error.code).toBe(
        'PERMISSION_DENIED',
      );
    } finally {
      await ctx.prisma.rolePermission.create({
        data: {
          organizationId: ctx.fixtures.orgA.id,
          roleId: ctx.fixtures.orgA.roleViewerId,
          permissionId: unitsReadPerm.id,
        },
      });
    }
  });
});
