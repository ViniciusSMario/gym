import { HealthCheckResponseSchema } from '@shapeiro/contracts';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createPhase0TestContext,
  type Phase0TestContext,
  teardownPhase0TestContext,
} from './helpers/phase0-test-harness';

describe('Fase 0 — Saúde da API e Contrato OpenAPI (HLT-01..HLT-02)', () => {
  let ctx: Phase0TestContext;

  beforeAll(async () => {
    ctx = await createPhase0TestContext();
  });

  afterAll(async () => {
    if (ctx) {
      await teardownPhase0TestContext(ctx);
    }
  });

  it('HLT-01: GET /api/v1/health retorna 200 confirmando API e PostgreSQL reais sem expor segredos', async () => {
    const res = await request(ctx.httpServer).get('/api/v1/health').expect(200);

    const parsed = HealthCheckResponseSchema.parse(res.body);
    expect(parsed.status).toBe('ok');
    expect(parsed.service).toBe('@shapeiro/api');
    expect(parsed.checks.database).toBe('up');

    const rawBody = JSON.stringify(res.body);
    expect(rawBody).not.toContain('DATABASE_URL');
    expect(rawBody).not.toContain('postgres://');
    expect(rawBody).not.toContain('postgresql://');
    expect(rawBody).not.toContain('stack');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  it('HLT-02: GET /api/docs-json retorna especificação OpenAPI válida com rotas da Fase 0', async () => {
    const res = await request(ctx.httpServer).get('/api/docs-json').expect(200);

    expect(res.body).toHaveProperty('openapi');
    expect(res.body).toHaveProperty('paths');

    const paths = Object.keys(res.body.paths as Record<string, unknown>);
    expect(paths).toEqual(
      expect.arrayContaining([
        '/api/v1/health',
        '/api/v1/auth/login',
        '/api/v1/auth/refresh',
        '/api/v1/auth/logout',
        '/api/v1/auth/me',
        '/api/v1/organization',
        '/api/v1/units',
      ]),
    );
  });
});
