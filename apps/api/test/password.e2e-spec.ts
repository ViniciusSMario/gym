import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createPhase0TestContext,
  loginAs,
  PHASE0_TEST_ALLOWED_ORIGIN,
  teardownPhase0TestContext,
  type Phase0TestContext,
} from './helpers/phase0-test-harness';

describe('Minha senha (PWD-01)', () => {
  let ctx: Phase0TestContext;

  beforeAll(async () => { ctx = await createPhase0TestContext(); });
  afterAll(async () => { if (ctx) await teardownPhase0TestContext(ctx); });

  it('PWD-01: troca a própria senha conferindo a atual; os outros aparelhos saem e a senha antiga para de valer', async () => {
    const { email, password } = ctx.fixtures.orgA.staffA1;
    const phone = await loginAs(ctx.httpServer, { email, password });
    const desk = await loginAs(ctx.httpServer, { email, password });
    const change = (token: string, body: object) => request(ctx.httpServer).post('/api/v1/auth/password')
      .set('Authorization', `Bearer ${token}`).set('Origin', PHASE0_TEST_ALLOWED_ORIGIN).send(body);

    const wrong = await change(desk.accessToken, { currentPassword: 'errada-123', newPassword: 'NovaSenha#2026' }).expect(400);
    expect(wrong.body.error.details?.[0]?.field).toBe('currentPassword');
    await change(desk.accessToken, { currentPassword: password, newPassword: password }).expect(400);
    await change(desk.accessToken, { currentPassword: password, newPassword: 'curta' }).expect(400);

    await change(desk.accessToken, { currentPassword: password, newPassword: 'NovaSenha#2026' }).expect(204);
    // O outro aparelho não renova mais; este continua
    await request(ctx.httpServer).post('/api/v1/auth/refresh').set('Origin', PHASE0_TEST_ALLOWED_ORIGIN)
      .set('Cookie', phone.refreshCookieHeader).expect(401);
    await request(ctx.httpServer).post('/api/v1/auth/refresh').set('Origin', PHASE0_TEST_ALLOWED_ORIGIN)
      .set('Cookie', desk.refreshCookieHeader).expect(200);

    await request(ctx.httpServer).post('/api/v1/auth/login').set('Origin', PHASE0_TEST_ALLOWED_ORIGIN)
      .send({ email, password }).expect(401);
    await loginAs(ctx.httpServer, { email, password: 'NovaSenha#2026' });
    const audit = await ctx.prisma.auditLog.count({ where: { action: 'auth.password_changed', actorUserId: ctx.fixtures.orgA.staffA1.id } });
    expect(audit).toBe(1);
  });
});
