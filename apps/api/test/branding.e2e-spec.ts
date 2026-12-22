import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { LocalStorageService } from '../src/modules/storage/local-storage.service';
import { existsSync } from 'node:fs';
import { createPhase0TestContext, loginAs, type Phase0TestContext, teardownPhase0TestContext } from './helpers/phase0-test-harness';

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

describe('Marca da academia', () => {
  let ctx: Phase0TestContext;
  let admin: string;
  let viewer: string;

  const upload = (token: string, kind: string, body: Buffer, type = 'image/png') => request(ctx.httpServer)
    .post(`/api/v1/organization/brand-images/${kind}`).set('Authorization', `Bearer ${token}`).set('Content-Type', type).send(body);
  const fileOf = (url: string) => ctx.app.get(LocalStorageService).pathOf(`org/${ctx.fixtures.orgA.id}/brand/${url.split('/').pop()!}`);

  beforeAll(async () => {
    ctx = await createPhase0TestContext();
    admin = (await loginAs(ctx.httpServer, ctx.fixtures.orgA.adminA)).accessToken;
    viewer = (await loginAs(ctx.httpServer, ctx.fixtures.orgA.viewerA)).accessToken;
  });
  afterAll(async () => { if (ctx) await teardownPhase0TestContext(ctx); });

  it('não revela marca nenhuma quando há mais de uma academia no banco', async () => {
    const res = await request(ctx.httpServer).get('/api/v1/branding').expect(200);
    expect(res.body).toEqual({ name: null, tagline: null, logoUrl: null, iconUrl: null, primaryColor: null });
  });

  it('recusa quem não pode editar, tipo desconhecido e arquivo que não é imagem', async () => {
    await upload(viewer, 'logo', PNG).expect(403);
    await request(ctx.httpServer).post('/api/v1/organization/brand-images/logo').set('Content-Type', 'image/png').send(PNG).expect(401);
    await upload(admin, 'banner', PNG).expect(400);
    await upload(admin, 'logo', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script/></svg>')).expect(415);
    await upload(admin, 'logo', PNG, 'image/jpeg').expect(415);
    await upload(admin, 'logo', Buffer.from('<svg/>'), 'image/svg+xml').expect(400);
  });

  it('envia, serve sem login, troca apagando a antiga e remove', async () => {
    const first = (await upload(admin, 'logo', PNG).expect(200)).body.branding.logoUrl as string;
    const icon = (await upload(admin, 'icon', PNG).expect(200)).body.branding.faviconUrl as string;
    expect(first).toMatch(/^\/branding\/files\/[0-9a-f-]{36}\.png$/);

    const file = await request(ctx.httpServer).get(`/api/v1${first}`).expect(200);
    expect(file.headers['content-type']).toBe('image/png');
    expect(file.headers['cache-control']).toContain('immutable');
    expect(Buffer.compare(file.body as Buffer, PNG)).toBe(0);

    const second = (await upload(admin, 'logo', PNG).expect(200)).body.branding.logoUrl as string;
    expect(second).not.toBe(first);
    expect(existsSync(fileOf(first))).toBe(false);
    await request(ctx.httpServer).get(`/api/v1${first}`).expect(404);

    await request(ctx.httpServer).patch('/api/v1/organization').set('Authorization', `Bearer ${admin}`)
      .send({ branding: { logoUrl: null, faviconUrl: null } }).expect(200);
    expect(existsSync(fileOf(second))).toBe(false);
    expect(existsSync(fileOf(icon))).toBe(false);
  });

  it('não entrega nome inventado nem caminho fora da pasta', async () => {
    for (const name of ['00000000-0000-4000-8000-000000000000.png', 'x.png', '..%2f..%2fsegredo.png']) {
      await request(ctx.httpServer).get(`/api/v1/branding/files/${name}`).expect(404);
    }
  });

  it('com uma academia só, devolve a marca dela sem login', async () => {
    const { orgA, orgB } = ctx.fixtures;
    await ctx.prisma.organization.update({ where: { id: orgB.id }, data: { deletedAt: new Date() } });
    try {
      const org = await ctx.prisma.organization.findUniqueOrThrow({ where: { id: orgA.id } });
      const res = await request(ctx.httpServer).get('/api/v1/branding').expect(200);
      expect(res.body).toMatchObject({ name: org.brandName, primaryColor: org.primaryColor });
      expect(Object.keys(res.body).sort()).toEqual(['iconUrl', 'logoUrl', 'name', 'primaryColor', 'tagline']);
    } finally {
      await ctx.prisma.organization.update({ where: { id: orgB.id }, data: { deletedAt: null } });
    }
  });
});
