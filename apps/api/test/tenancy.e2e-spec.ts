import {
  ApiErrorEnvelopeSchema,
  OrganizationBrandingSchema,
  OrganizationSchema,
  TENANT_HEADERS,
} from '@shapeiro/contracts';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createPhase0TestContext,
  loginAs,
  type Phase0TestContext,
  teardownPhase0TestContext,
} from './helpers/phase0-test-harness';

describe('Fase 0 — Isolamento Multi-Tenant e Proteções Web (TEN-01..TEN-05)', () => {
  let ctx: Phase0TestContext;
  let adminAToken: string;
  let adminBToken: string;

  beforeAll(async () => {
    ctx = await createPhase0TestContext();
    adminAToken = (await loginAs(ctx.httpServer, ctx.fixtures.orgA.adminA)).accessToken;
    adminBToken = (await loginAs(ctx.httpServer, ctx.fixtures.orgB.adminB)).accessToken;
  });

  afterAll(async () => {
    if (ctx) {
      await teardownPhase0TestContext(ctx);
    }
  });

  it('TEN-01: isolamento total em listagens — Tenant A nunca vê dados de Tenant B e vice-versa', async () => {
    const unitsA = await request(ctx.httpServer)
      .get('/api/v1/units')
      .set('Authorization', `Bearer ${adminAToken}`)
      .expect(200);

    const itemsA = unitsA.body.items as Array<{ id: string; organizationId: string }>;
    expect(itemsA.length).toBeGreaterThanOrEqual(2);
    expect(itemsA.every((unit) => unit.organizationId === ctx.fixtures.orgA.id)).toBe(true);
    expect(itemsA.some((unit) => unit.id === ctx.fixtures.orgB.unitB1Id)).toBe(false);
    expect(unitsA.body.singleUnitMode).toBe(false);

    const unitsB = await request(ctx.httpServer)
      .get('/api/v1/units')
      .set('Authorization', `Bearer ${adminBToken}`)
      .expect(200);

    const itemsB = unitsB.body.items as Array<{ id: string; organizationId: string }>;
    expect(itemsB).toHaveLength(1);
    expect(itemsB[0]?.id).toBe(ctx.fixtures.orgB.unitB1Id);
    expect(itemsB[0]?.organizationId).toBe(ctx.fixtures.orgB.id);
    expect(unitsB.body.singleUnitMode).toBe(true);

    const orgA = OrganizationSchema.parse(
      (
        await request(ctx.httpServer)
          .get('/api/v1/organization')
          .set('Authorization', `Bearer ${adminAToken}`)
          .expect(200)
      ).body,
    );
    expect(orgA.id).toBe(ctx.fixtures.orgA.id);
  });

  it('TEN-02: IDOR cross-tenant bloqueia operações do Tenant A referenciando recursos de Tenant B preservando integridade', async () => {
    const unitB1Before = await ctx.prisma.unit.findFirstOrThrow({
      where: { id: ctx.fixtures.orgB.unitB1Id, organizationId: ctx.fixtures.orgB.id },
    });

    // Tentativa de leitura/contexto cross-tenant em múltiplas rotas autenticadas
    for (const path of ['/api/v1/units', '/api/v1/organization', '/api/v1/auth/me']) {
      const res = await request(ctx.httpServer)
        .get(path)
        .set('Authorization', `Bearer ${adminAToken}`)
        .set(TENANT_HEADERS.UNIT_ID, ctx.fixtures.orgB.unitB1Id)
        .expect(403);

      expect(ApiErrorEnvelopeSchema.parse(res.body).error.code).toBe('TENANT_ACCESS_DENIED');
    }

    // Tentativa de mutação com header x-unit-id de Tenant B
    const postCrossRes = await request(ctx.httpServer)
      .patch(`/api/v1/units/${ctx.fixtures.orgA.unitA1Id}`)
      .set('Authorization', `Bearer ${adminAToken}`)
      .set(TENANT_HEADERS.UNIT_ID, ctx.fixtures.orgB.unitB1Id)
      .send({ name: 'Unidade Invasora' })
      .expect(403);

    expect(ApiErrorEnvelopeSchema.parse(postCrossRes.body).error.code).toBe(
      'TENANT_ACCESS_DENIED',
    );

    const unitB1After = await ctx.prisma.unit.findFirstOrThrow({
      where: { id: ctx.fixtures.orgB.unitB1Id, organizationId: ctx.fixtures.orgB.id },
    });
    expect(unitB1After.name).toBe(unitB1Before.name);
    expect(unitB1After.updatedAt.getTime()).toBe(unitB1Before.updatedAt.getTime());
  });

  it('TEN-03: forjamento de organizationId no body ou query string é rejeitado (400) e auditado sem afetar Tenant B', async () => {
    const forgedSlug = `forged-org-${ctx.fixtures.runId}`;

    const forgedBodyRes = await request(ctx.httpServer)
      .patch(`/api/v1/units/${ctx.fixtures.orgA.unitA1Id}`)
      .set('Authorization', `Bearer ${adminAToken}`)
      .send({
        name: 'Unidade Forjada',
        slug: forgedSlug,
        organizationId: ctx.fixtures.orgB.id,
      })
      .expect(400);

    expect(ApiErrorEnvelopeSchema.parse(forgedBodyRes.body).error.code).toBe('VALIDATION_ERROR');

    const forgedQueryRes = await request(ctx.httpServer)
      .get(`/api/v1/units?organizationId=${ctx.fixtures.orgB.id}`)
      .set('Authorization', `Bearer ${adminAToken}`)
      .expect(400);

    expect(ApiErrorEnvelopeSchema.parse(forgedQueryRes.body).error.code).toBe('VALIDATION_ERROR');

    const forgedAnywhere = await ctx.prisma.unit.findFirst({ where: { slug: forgedSlug } });
    expect(forgedAnywhere).toBeNull();

    const audit = await ctx.prisma.auditLog.findFirst({
      where: {
        organizationId: ctx.fixtures.orgA.id,
        actorUserId: ctx.fixtures.orgA.adminA.id,
        action: 'security.cross_tenant_blocked',
        resourceId: ctx.fixtures.orgB.id,
      },
      orderBy: { createdAt: 'desc' },
    });
    expect(audit).not.toBeNull();
  });

  it('TEN-04: header x-unit-id cross-tenant retorna 403 e grava security.cross_tenant_blocked no AuditLog', async () => {
    const res = await request(ctx.httpServer)
      .get('/api/v1/units')
      .set('Authorization', `Bearer ${adminAToken}`)
      .set(TENANT_HEADERS.UNIT_ID, ctx.fixtures.orgB.unitB1Id)
      .expect(403);

    expect(ApiErrorEnvelopeSchema.parse(res.body).error.code).toBe('TENANT_ACCESS_DENIED');

    const audit = await ctx.prisma.auditLog.findFirst({
      where: {
        organizationId: ctx.fixtures.orgA.id,
        actorUserId: ctx.fixtures.orgA.adminA.id,
        action: 'security.cross_tenant_blocked',
        resourceId: ctx.fixtures.orgB.unitB1Id,
      },
      orderBy: { createdAt: 'desc' },
    });
    expect(audit).not.toBeNull();
  });

  it('TEN-05: proteções contra SQLi, payloads XSS, URLs perigosas e headers de segurança Helmet', async () => {
    // 1. SQLi no login nunca gera 500 nem autentica
    const sqliLogin = await request(ctx.httpServer)
      .post('/api/v1/auth/login')
      .send({
        email: "' OR 1=1 --@phase0.test",
        password: "' OR '1'='1",
      });
    expect([400, 401]).toContain(sqliLogin.status);

    // 2. Slug com XSS/SQLi rejeitado com 400 pelo ZodValidationPipe
    const badSlugRes = await request(ctx.httpServer)
      .patch(`/api/v1/units/${ctx.fixtures.orgA.unitA1Id}`)
      .set('Authorization', `Bearer ${adminAToken}`)
      .send({
        name: 'Unidade Segura',
        slug: '<script>alert(1)</script>',
      })
      .expect(400);
    expect(ApiErrorEnvelopeSchema.parse(badSlugRes.body).error.code).toBe('VALIDATION_ERROR');

    // 3. Headers Helmet ativos e sem x-powered-by
    const headerRes = await request(ctx.httpServer)
      .get('/api/v1/units')
      .set('Authorization', `Bearer ${adminAToken}`)
      .expect(200);

    expect(headerRes.headers['x-content-type-options']).toBe('nosniff');
    expect(headerRes.headers['content-security-policy']).toBeDefined();
    expect(headerRes.headers['x-powered-by']).toBeUndefined();
    expect(headerRes.headers[TENANT_HEADERS.REQUEST_ID]).toBeDefined();

    // 4. Contrato white label (T06): URLs javascript: e data:text/html DEVEM ser rejeitadas
    const dangerousLogo = OrganizationBrandingSchema.safeParse({
      brandName: 'Shapeiro',
      logoUrl: 'javascript:alert(1)',
      faviconUrl: null,
      primaryColor: '#d95838',
      accentColor: '#267d4c',
    });
    expect(dangerousLogo.success).toBe(false);
  });
});
