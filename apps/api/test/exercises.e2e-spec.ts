import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  ApiErrorEnvelopeSchema, DEFAULT_ROLE_PERMISSIONS, ExerciseListResponseSchema, ExerciseSchema, type PermissionKey,
} from '@shapeiro/contracts';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { importExerciseCatalog, readCatalog } from '../src/modules/exercises/exercise-catalog';
import {
  createPhase0TestContext, loginAs, PHASE0_TEST_ALLOWED_ORIGIN, PHASE0_TEST_PASSWORD,
  type Phase0TestContext, removeOperationalData, teardownPhase0TestContext,
} from './helpers/phase0-test-harness';

/** PNG 1x1 válido. */
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

/** Fase 2 — biblioteca de exercícios contra a API real e o PostgreSQL de teste. */
describe('Biblioteca de exercícios (EX-01..EX-05)', () => {
  let ctx: Phase0TestContext;
  let storageDir: string;
  let instructor: string;
  let reception: string;
  let ownerB: string;
  const created = { userIds: [] as string[], roleIds: [] as string[] };
  const fullCatalog = readCatalog();
  const catalogSlice = [...fullCatalog.filter((e) => e.media.length > 0).slice(0, 3), fullCatalog.find((e) => e.media.length === 0)!];

  const call = (token: string) => ({
    get: (path: string) => request(ctx.httpServer).get(`/api/v1${path}`).set('Authorization', `Bearer ${token}`),
    post: (path: string, body: object = {}) => request(ctx.httpServer).post(`/api/v1${path}`)
      .set('Authorization', `Bearer ${token}`).set('Origin', PHASE0_TEST_ALLOWED_ORIGIN).send(body),
    patch: (path: string, body: object) => request(ctx.httpServer).patch(`/api/v1${path}`)
      .set('Authorization', `Bearer ${token}`).set('Origin', PHASE0_TEST_ALLOWED_ORIGIN).send(body),
    del: (path: string) => request(ctx.httpServer).delete(`/api/v1${path}`)
      .set('Authorization', `Bearer ${token}`).set('Origin', PHASE0_TEST_ALLOWED_ORIGIN),
    upload: (path: string, data: Buffer, type: string) => request(ctx.httpServer).post(`/api/v1${path}`)
      .set('Authorization', `Bearer ${token}`).set('Origin', PHASE0_TEST_ALLOWED_ORIGIN).set('Content-Type', type).send(data),
  });

  async function userWithRole(organizationId: string, code: string, permissions: readonly PermissionKey[]) {
    const role = await ctx.prisma.role.create({ data: {
      organizationId, code: `${code}_${ctx.fixtures.runId}`.toUpperCase().replace(/[^A-Z0-9_]/g, '_'), name: code, isSystem: false,
    } });
    const perms = await ctx.prisma.permission.findMany({ where: { key: { in: [...permissions] } } });
    await ctx.prisma.rolePermission.createMany({ data: perms.map((p) => ({ organizationId, roleId: role.id, permissionId: p.id })) });
    const email = `${code.toLowerCase()}.${ctx.fixtures.runId}@exercises.test`;
    const user = await ctx.prisma.user.create({ data: {
      organizationId, roleId: role.id, email, passwordHash: await ctx.passwordService.hash(PHASE0_TEST_PASSWORD),
      fullName: `Usuário ${code}`, status: 'ACTIVE', allUnitsAccess: true,
    } });
    created.userIds.push(user.id); created.roleIds.push(role.id);
    return (await loginAs(ctx.httpServer, { email, password: PHASE0_TEST_PASSWORD })).accessToken;
  }

  beforeAll(async () => {
    storageDir = await mkdtemp(join(tmpdir(), 'shapeiro-exercises-'));
    process.env.STORAGE_LOCAL_DIR = storageDir;
    ctx = await createPhase0TestContext();
    expect(await ctx.prisma.exercise.count({ where: { source: 'CATALOG' } })).toBe(0); // banco de teste começa limpo
    await importExerciseCatalog(ctx.prisma, catalogSlice);
    instructor = await userWithRole(ctx.fixtures.orgA.id, 'Professor', DEFAULT_ROLE_PERMISSIONS.INSTRUCTOR);
    reception = await userWithRole(ctx.fixtures.orgA.id, 'Recepcao', DEFAULT_ROLE_PERMISSIONS.RECEPTIONIST);
    ownerB = await userWithRole(ctx.fixtures.orgB.id, 'DonoB', DEFAULT_ROLE_PERMISSIONS.OWNER);
  });

  afterAll(async () => {
    if (!ctx) return;
    const orgIds = [ctx.fixtures.orgA.id, ctx.fixtures.orgB.id];
    const p = ctx.prisma;
    await removeOperationalData(p, orgIds);
    await p.exercise.deleteMany({ where: { source: 'CATALOG' } });
    await p.auditLog.deleteMany({ where: { organizationId: { in: orgIds } } });
    await p.refreshToken.deleteMany({ where: { userId: { in: created.userIds } } });
    await p.user.deleteMany({ where: { id: { in: created.userIds } } });
    await p.rolePermission.deleteMany({ where: { roleId: { in: created.roleIds } } });
    await p.role.deleteMany({ where: { id: { in: created.roleIds } } });
    await teardownPhase0TestContext(ctx);
    await rm(storageDir, { recursive: true, force: true });
    delete process.env.STORAGE_LOCAL_DIR;
  });

  it('EX-01: catálogo aparece para as duas academias; busca ignora acento; importar de novo não duplica', async () => {
    const listA = ExerciseListResponseSchema.parse((await call(instructor).get('/exercises').expect(200)).body);
    const listB = ExerciseListResponseSchema.parse((await call(ownerB).get('/exercises').expect(200)).body);
    expect(listA.meta.totalItems).toBe(catalogSlice.length);
    expect(listB.meta.totalItems).toBe(catalogSlice.length);
    const first = listA.items.find((e) => e.name === catalogSlice[0]!.name)!;
    expect(first.source).toBe('CATALOG');
    expect(first.media[0]!.url).toMatch(/^\/exercicios\/[a-z0-9-]+\.(webp|mp4)$/);
    expect(first.credit?.license).toMatch(/^CC/);
    // Os com mídia vêm primeiro; o sem mídia fica no fim, sem quebrar a lista
    expect(listA.items[0]!.media.length).toBeGreaterThan(0);
    expect(listA.items.at(-1)!.media).toEqual([]);

    const accentless = catalogSlice[0]!.name.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase();
    const search = ExerciseListResponseSchema.parse(
      (await call(instructor).get(`/exercises?q=${encodeURIComponent(accentless)}`).expect(200)).body);
    expect(search.items.map((e) => e.name)).toContain(catalogSlice[0]!.name);
    const byCategory = ExerciseListResponseSchema.parse(
      (await call(instructor).get(`/exercises?category=${catalogSlice[0]!.category}`).expect(200)).body);
    expect(byCategory.items.every((e) => e.category === catalogSlice[0]!.category)).toBe(true);
    await call(instructor).get('/exercises?category=PERNA').expect(400);

    const again = await importExerciseCatalog(ctx.prisma, catalogSlice);
    expect(again).toMatchObject({ created: 0, updated: catalogSlice.length, retired: 0 });
    expect(await ctx.prisma.exercise.count({ where: { source: 'CATALOG' } })).toBe(catalogSlice.length);
  });

  let customId: string;

  it('EX-02: professor cadastra exercício próprio; outra academia não vê; catálogo é só leitura; recepção não acessa', async () => {
    const res = await call(instructor).post('/exercises', {
      name: 'Agachamento no banco da praça', category: 'LEGS', primaryMuscles: ['QUADRICEPS', 'GLUTES'],
      equipment: ['BODYWEIGHT'], instructions: 'Desce até encostar no banco.',
    }).expect(201);
    const exercise = ExerciseSchema.parse(res.body);
    customId = exercise.id;
    expect(exercise).toMatchObject({ source: 'CUSTOM', media: [], primaryMuscles: ['QUADRICEPS', 'GLUTES'] });

    const mine = ExerciseListResponseSchema.parse((await call(instructor).get('/exercises?source=CUSTOM').expect(200)).body);
    expect(mine.items.map((e) => e.id)).toEqual([customId]);
    expect(ExerciseListResponseSchema.parse((await call(ownerB).get('/exercises?source=CUSTOM').expect(200)).body).items).toEqual([]);
    await call(ownerB).get(`/exercises/${customId}`).expect(404);
    await call(ownerB).patch(`/exercises/${customId}`, { name: 'Invadido' }).expect(404);

    const catalogId = mine.items.length ? (await ctx.prisma.exercise.findFirstOrThrow({ where: { source: 'CATALOG' } })).id : '';
    const forbidden = await call(instructor).patch(`/exercises/${catalogId}`, { name: 'Renomeado' }).expect(403);
    expect(ApiErrorEnvelopeSchema.parse(forbidden.body).error.code).toBe('FORBIDDEN');
    await call(instructor).post('/exercises', { name: 'X', category: 'LEGS' }).expect(400);
    await call(instructor).post('/exercises', { name: 'Com organização', category: 'LEGS', organizationId: 'outra' }).expect(400);
    await call(instructor).post('/exercises', { name: 'Repetido', category: 'LEGS', primaryMuscles: ['GLUTES', 'GLUTES'] }).expect(400);

    await call(reception).get('/exercises').expect(403);
    await call(reception).post('/exercises', { name: 'Sem permissão', category: 'LEGS' }).expect(403);

    const updated = ExerciseSchema.parse((await call(instructor).patch(`/exercises/${customId}`, { name: 'Agachamento no banco' }).expect(200)).body);
    expect(updated.name).toBe('Agachamento no banco');
    const audit = await ctx.prisma.auditLog.findMany({ where: { resourceId: customId }, orderBy: { createdAt: 'asc' } });
    expect(audit.map((a) => a.action)).toEqual(['exercise.created', 'exercise.updated']);
  });

  let mediaUrl: string;
  let mediaId: string;

  it('EX-03: envio de imagem confere o conteúdo; a URL assinada abre sem login e recusa assinatura trocada', async () => {
    const res = await call(instructor).upload(`/exercises/${customId}/media`, PNG, 'image/png').expect(201);
    const exercise = ExerciseSchema.parse(res.body);
    expect(exercise.media).toHaveLength(1);
    mediaId = exercise.media[0]!.id;
    mediaUrl = exercise.media[0]!.url;
    expect(mediaUrl).toMatch(/^\/exercise-media\/[^?]+\?exp=\d+&sig=[\w-]+$/);
    expect(await readdir(join(storageDir, 'org', ctx.fixtures.orgA.id, 'exercises'))).toHaveLength(1);

    const file = await request(ctx.httpServer).get(`/api/v1${mediaUrl}`).expect(200);
    expect(file.headers['content-type']).toBe('image/png');
    expect(file.headers['cross-origin-resource-policy']).toBe('cross-origin');
    expect(Buffer.compare(file.body as Buffer, PNG)).toBe(0);
    await request(ctx.httpServer).get(`/api/v1${mediaUrl.replace(/sig=[\w-]+/, 'sig=AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA')}`).expect(404);
    await request(ctx.httpServer).get(`/api/v1/exercise-media/${mediaId}`).expect(404);

    // Conteúdo que não bate com o tipo declarado, ou que não é mídia
    await call(instructor).upload(`/exercises/${customId}/media`, PNG, 'image/gif').expect(415);
    await call(instructor).upload(`/exercises/${customId}/media`, Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'), 'image/png').expect(415);
    await call(instructor).post(`/exercises/${customId}/media`, {}).expect(400);
    // Catálogo e outra academia não recebem arquivo
    const catalogId = (await ctx.prisma.exercise.findFirstOrThrow({ where: { source: 'CATALOG' } })).id;
    await call(instructor).upload(`/exercises/${catalogId}/media`, PNG, 'image/png').expect(403);
    await call(ownerB).upload(`/exercises/${customId}/media`, PNG, 'image/png').expect(404);
  });

  it('EX-04: no máximo 4 arquivos por exercício; remover apaga o arquivo do disco', async () => {
    for (let i = 0; i < 3; i += 1) await call(instructor).upload(`/exercises/${customId}/media`, PNG, 'image/png').expect(201);
    await call(instructor).upload(`/exercises/${customId}/media`, PNG, 'image/png').expect(409);
    const after = ExerciseSchema.parse((await call(instructor).del(`/exercises/${customId}/media/${mediaId}`).expect(200)).body);
    expect(after.media).toHaveLength(3);
    expect(await readdir(join(storageDir, 'org', ctx.fixtures.orgA.id, 'exercises'))).toHaveLength(3);
    await request(ctx.httpServer).get(`/api/v1${mediaUrl}`).expect(404);
  });

  it('EX-05: excluir tira da lista e invalida os links; a ação fica na auditoria', async () => {
    const current = ExerciseSchema.parse((await call(instructor).get(`/exercises/${customId}`).expect(200)).body);
    await call(instructor).del(`/exercises/${customId}`).expect(204);
    const list = ExerciseListResponseSchema.parse((await call(instructor).get('/exercises?source=CUSTOM').expect(200)).body);
    expect(list.items).toEqual([]);
    await call(instructor).get(`/exercises/${customId}`).expect(404);
    await request(ctx.httpServer).get(`/api/v1${current.media[0]!.url}`).expect(404);
    const actions = (await ctx.prisma.auditLog.findMany({ where: { resourceId: customId } })).map((a) => a.action);
    expect(actions).toContain('exercise.deleted');
    expect(actions.filter((a) => a === 'exercise.media_added')).toHaveLength(4);
  });
});
