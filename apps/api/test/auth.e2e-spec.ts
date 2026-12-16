import { JwtService } from '@nestjs/jwt';
import {
  ApiErrorEnvelopeSchema,
  LoginResponseSchema,
  LogoutResponseSchema,
  RefreshTokenResponseSchema,
} from '@shapeiro/contracts';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createPhase0TestContext,
  extractRefreshCookie,
  extractSetCookieList,
  loginAs,
  PHASE0_TEST_ALLOWED_ORIGIN,
  type Phase0TestContext,
  teardownPhase0TestContext,
} from './helpers/phase0-test-harness';

describe('Fase 0 — Autenticação, Refresh Rotativo, Rate Limit e CSRF (AUTH-01..AUTH-08)', () => {
  let ctx: Phase0TestContext;

  beforeAll(async () => {
    ctx = await createPhase0TestContext();
  });

  afterAll(async () => {
    if (ctx) {
      await teardownPhase0TestContext(ctx);
    }
  });

  it('AUTH-01: login válido emite accessToken, cookie HttpOnly SameSite=Lax, sem passwordHash, calcula singleUnitMode e audita', async () => {
    // Tenant A (2 unidades -> singleUnitMode: false)
    const resA = await request(ctx.httpServer)
      .post('/api/v1/auth/login')
      .set('Origin', PHASE0_TEST_ALLOWED_ORIGIN)
      .send({
        email: ctx.fixtures.orgA.adminA.email,
        password: ctx.fixtures.orgA.adminA.password,
      })
      .expect(200);

    const parsedA = LoginResponseSchema.parse(resA.body);
    expect(parsedA.user.organizationId).toBe(ctx.fixtures.orgA.id);
    expect(parsedA.user.singleUnitMode).toBe(false);
    expect(parsedA.user.accessibleUnits).toHaveLength(2);
    expect(JSON.stringify(resA.body)).not.toContain('passwordHash');

    const cookieA = extractRefreshCookie(resA.headers);
    expect(cookieA.rawHeader.toLowerCase()).toContain('httponly');
    expect(cookieA.rawHeader.toLowerCase()).toContain('samesite=lax');
    expect(cookieA.rawHeader.toLowerCase()).toContain('path=/api/v1/auth');

    const loginAuditA = await ctx.prisma.auditLog.findFirst({
      where: {
        organizationId: ctx.fixtures.orgA.id,
        actorUserId: ctx.fixtures.orgA.adminA.id,
        action: 'auth.login.success',
      },
      orderBy: { createdAt: 'desc' },
    });
    expect(loginAuditA).not.toBeNull();

    // Tenant B (1 unidade -> singleUnitMode: true)
    const resB = await request(ctx.httpServer)
      .post('/api/v1/auth/login')
      .set('Origin', PHASE0_TEST_ALLOWED_ORIGIN)
      .send({
        email: ctx.fixtures.orgB.adminB.email,
        password: ctx.fixtures.orgB.adminB.password,
      })
      .expect(200);

    const parsedB = LoginResponseSchema.parse(resB.body);
    expect(parsedB.user.organizationId).toBe(ctx.fixtures.orgB.id);
    expect(parsedB.user.singleUnitMode).toBe(true);
    expect(parsedB.user.accessibleUnits).toHaveLength(1);
  });

  it('AUTH-02: senha inválida e e-mail inexistente retornam 401 genérico idêntico e auditam falha sem vazar senha', async () => {
    const wrongPassword = 'WrongPassword!NoLeak99';

    const wrongPassRes = await request(ctx.httpServer)
      .post('/api/v1/auth/login')
      .send({
        email: ctx.fixtures.orgA.adminA.email,
        password: wrongPassword,
      })
      .expect(401);

    const unknownEmailRes = await request(ctx.httpServer)
      .post('/api/v1/auth/login')
      .send({
        email: `nao-existe-${ctx.fixtures.runId}@phase0.test`,
        password: wrongPassword,
      })
      .expect(401);

    const errWrongPass = ApiErrorEnvelopeSchema.parse(wrongPassRes.body);
    const errUnknownEmail = ApiErrorEnvelopeSchema.parse(unknownEmailRes.body);

    expect(errWrongPass.error.code).toBe('INVALID_CREDENTIALS');
    expect(errUnknownEmail.error.code).toBe('INVALID_CREDENTIALS');
    expect(errWrongPass.error.message).toBe(errUnknownEmail.error.message);

    const failedAudit = await ctx.prisma.auditLog.findFirst({
      where: {
        organizationId: ctx.fixtures.orgA.id,
        resourceId: ctx.fixtures.orgA.adminA.id,
        action: 'auth.login.failed',
      },
      orderBy: { createdAt: 'desc' },
    });
    expect(failedAudit).not.toBeNull();
    expect(JSON.stringify(failedAudit?.metadata ?? {})).not.toContain(wrongPassword);
  });

  it('AUTH-03: bloqueia GET /api/v1/units sem Bearer, com Bearer malformado ou JWT expirado (401)', async () => {
    await request(ctx.httpServer).get('/api/v1/units').expect(401);

    await request(ctx.httpServer)
      .get('/api/v1/units')
      .set('Authorization', 'Bearer token-malformado-invalido')
      .expect(401);

    const expiredJwt = await new JwtService().signAsync(
      {
        sub: ctx.fixtures.orgA.adminA.id,
        orgId: ctx.fixtures.orgA.id,
        sid: 'expired-family',
      },
      {
        secret: process.env.JWT_ACCESS_SECRET,
        algorithm: 'HS256',
        expiresIn: -10,
      },
    );

    const expiredRes = await request(ctx.httpServer)
      .get('/api/v1/units')
      .set('Authorization', `Bearer ${expiredJwt}`)
      .expect(401);

    const parsed = ApiErrorEnvelopeSchema.parse(expiredRes.body);
    expect(parsed.error.code).toBe('TOKEN_EXPIRED');
  });

  it('AUTH-04 & AUTH-05: rotação de refresh token substitui registro no banco e reuso revoga toda a família com AuditLog', async () => {
    const session = await loginAs(ctx.httpServer, ctx.fixtures.orgA.adminA);
    const oldTokenHash = ctx.tokenService.hashRefreshToken(session.refreshTokenValue);

    const beforeRotation = await ctx.prisma.refreshToken.findUnique({
      where: { tokenHash: oldTokenHash },
    });
    expect(beforeRotation).not.toBeNull();
    expect(beforeRotation?.revokedAt).toBeNull();

    // AUTH-04: Rotação válida via cookie HttpOnly
    const refreshRes = await request(ctx.httpServer)
      .post('/api/v1/auth/refresh')
      .set('Origin', PHASE0_TEST_ALLOWED_ORIGIN)
      .set('Cookie', [session.refreshCookiePair])
      .expect(200);

    const parsedRefresh = RefreshTokenResponseSchema.parse(refreshRes.body);
    expect(parsedRefresh.tokens.accessToken).not.toBe(session.accessToken);

    const rotatedCookie = extractRefreshCookie(refreshRes.headers);
    expect(rotatedCookie.value).not.toBe(session.refreshTokenValue);

    const newTokenHash = ctx.tokenService.hashRefreshToken(rotatedCookie.value);
    const [oldAfterRotation, newRecord] = await Promise.all([
      ctx.prisma.refreshToken.findUnique({ where: { tokenHash: oldTokenHash } }),
      ctx.prisma.refreshToken.findUnique({ where: { tokenHash: newTokenHash } }),
    ]);

    expect(newRecord).not.toBeNull();
    expect(newRecord?.familyId).toBe(beforeRotation?.familyId);
    expect(newRecord?.revokedAt).toBeNull();
    expect(oldAfterRotation?.revokedAt).not.toBeNull();
    expect(oldAfterRotation?.replacedByTokenId).toBe(newRecord?.id);

    // AUTH-05: Reuse Detection — reenviar cookie antigo revoga toda a família em cascata
    const reuseRes = await request(ctx.httpServer)
      .post('/api/v1/auth/refresh')
      .set('Origin', PHASE0_TEST_ALLOWED_ORIGIN)
      .set('Cookie', [session.refreshCookiePair])
      .expect(401);

    const reuseErr = ApiErrorEnvelopeSchema.parse(reuseRes.body);
    expect(reuseErr.error.code).toBe('TOKEN_REVOKED');

    // Token novo da mesma família também deve estar revogado no PostgreSQL e falhar com 401
    const activeInFamily = await ctx.prisma.refreshToken.count({
      where: {
        organizationId: ctx.fixtures.orgA.id,
        familyId: beforeRotation!.familyId,
        revokedAt: null,
      },
    });
    expect(activeInFamily).toBe(0);

    await request(ctx.httpServer)
      .post('/api/v1/auth/refresh')
      .set('Origin', PHASE0_TEST_ALLOWED_ORIGIN)
      .set('Cookie', [rotatedCookie.cookiePair])
      .expect(401);

    const reuseAudit = await ctx.prisma.auditLog.findFirst({
      where: {
        organizationId: ctx.fixtures.orgA.id,
        action: 'auth.refresh.reuse_detected',
        resourceId: beforeRotation!.familyId,
      },
      orderBy: { createdAt: 'desc' },
    });
    expect(reuseAudit).not.toBeNull();
  });

  it('AUTH-06: logout revoga família de sessão, limpa cookie, invalida refresh posterior e grava AuditLog', async () => {
    const session = await loginAs(ctx.httpServer, ctx.fixtures.orgB.adminB);

    const logoutRes = await request(ctx.httpServer)
      .post('/api/v1/auth/logout')
      .set('Origin', PHASE0_TEST_ALLOWED_ORIGIN)
      .set('Authorization', `Bearer ${session.accessToken}`)
      .set('Cookie', [session.refreshCookiePair])
      .send({})
      .expect(200);

    expect(LogoutResponseSchema.parse(logoutRes.body)).toEqual({ success: true });

    const clearedCookies = extractSetCookieList(logoutRes.headers).join(';').toLowerCase();
    expect(clearedCookies).toContain('shapeiro_refresh_token=');

    await request(ctx.httpServer)
      .post('/api/v1/auth/refresh')
      .set('Origin', PHASE0_TEST_ALLOWED_ORIGIN)
      .set('Cookie', [session.refreshCookiePair])
      .expect(401);

    // Access token da família revogada também é bloqueado pelo JwtAuthGuard
    await request(ctx.httpServer)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${session.accessToken}`)
      .expect(401);

    const logoutAudit = await ctx.prisma.auditLog.findFirst({
      where: {
        organizationId: ctx.fixtures.orgB.id,
        actorUserId: ctx.fixtures.orgB.adminB.id,
        action: 'auth.logout',
      },
      orderBy: { createdAt: 'desc' },
    });
    expect(logoutAudit).not.toBeNull();
  });

  it('AUTH-08: proteção CSRF rejeita Origin não autorizada em /auth/refresh e /auth/logout com 403', async () => {
    const session = await loginAs(ctx.httpServer, ctx.fixtures.orgA.adminA);

    const refreshBlocked = await request(ctx.httpServer)
      .post('/api/v1/auth/refresh')
      .set('Origin', 'https://evil.example')
      .set('Cookie', [session.refreshCookiePair])
      .expect(403);

    expect(ApiErrorEnvelopeSchema.parse(refreshBlocked.body).error.code).toBe('FORBIDDEN');

    const logoutBlocked = await request(ctx.httpServer)
      .post('/api/v1/auth/logout')
      .set('Origin', 'https://evil.example')
      .set('Cookie', [session.refreshCookiePair])
      .send({})
      .expect(403);

    expect(ApiErrorEnvelopeSchema.parse(logoutBlocked.body).error.code).toBe('FORBIDDEN');
  });

  it('AUTH-09: refresh sem cookie e sem refreshToken retorna 401 (sessão ausente), mantendo 400 para body inválido', async () => {
    // Abertura anônima do app: sem cookie e sem body => 401, não 400 (o frontend trata 400 como falha)
    for (const send of [undefined, {}] as const) {
      const req = request(ctx.httpServer)
        .post('/api/v1/auth/refresh')
        .set('Origin', PHASE0_TEST_ALLOWED_ORIGIN);
      const res = await (send === undefined ? req : req.send(send)).expect(401);
      expect(ApiErrorEnvelopeSchema.parse(res.body).error.code).toBe('TOKEN_INVALID');
    }

    // Validação estrita do body preservada: chave desconhecida ou tipo errado => 400
    const unknownKey = await request(ctx.httpServer)
      .post('/api/v1/auth/refresh')
      .set('Origin', PHASE0_TEST_ALLOWED_ORIGIN)
      .send({ foo: 'bar' })
      .expect(400);
    expect(ApiErrorEnvelopeSchema.parse(unknownKey.body).error.code).toBe('VALIDATION_ERROR');

    const wrongType = await request(ctx.httpServer)
      .post('/api/v1/auth/refresh')
      .set('Origin', PHASE0_TEST_ALLOWED_ORIGIN)
      .send({ refreshToken: 123 })
      .expect(400);
    expect(ApiErrorEnvelopeSchema.parse(wrongType.body).error.code).toBe('VALIDATION_ERROR');

    // Token inexistente no body continua 401
    const unknownToken = await request(ctx.httpServer)
      .post('/api/v1/auth/refresh')
      .set('Origin', PHASE0_TEST_ALLOWED_ORIGIN)
      .send({ refreshToken: 'token-que-nao-existe' })
      .expect(401);
    expect(ApiErrorEnvelopeSchema.parse(unknownToken.body).error.code).toBe('TOKEN_INVALID');
  });

  it('AUTH-07: rate limiting em POST /api/v1/auth/login retorna 429 Too Many Requests com Retry-After', async () => {
    const throttledEmail = `ratelimit-${ctx.fixtures.runId}@phase0.test`;

    // Baseline Fase 0: limite de 5 requisições/min por IP + e-mail normalizado
    for (let attempt = 1; attempt <= 5; attempt += 1) {
      await request(ctx.httpServer)
        .post('/api/v1/auth/login')
        .send({ email: throttledEmail, password: 'WrongPassword!123' })
        .expect(401);
    }

    const blockedRes = await request(ctx.httpServer)
      .post('/api/v1/auth/login')
      .send({ email: throttledEmail, password: 'WrongPassword!123' })
      .expect(429);

    const parsed = ApiErrorEnvelopeSchema.parse(blockedRes.body);
    expect(parsed.error.code).toBe('RATE_LIMITED');
    expect(blockedRes.headers['retry-after']).toBeDefined();
  });
});
