import {
  ApiErrorEnvelopeSchema, AssessmentListResponseSchema, AssessmentSchema, DEFAULT_ROLE_PERMISSIONS,
  type CreateAssessmentInput, type PermissionKey,
} from '@shapeiro/contracts';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createPhase0TestContext, loginAs, PHASE0_TEST_ALLOWED_ORIGIN, PHASE0_TEST_PASSWORD,
  type Phase0TestContext, removeOperationalData, teardownPhase0TestContext,
} from './helpers/phase0-test-harness';

/** PNG 1x1 válido. */
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

/** Fase 4 — avaliação física contra a API real e o PostgreSQL de teste. */
describe('Avaliação física (AV-01..AV-06)', () => {
  let ctx: Phase0TestContext;
  let storageDir: string;
  let instructor: string;
  let reception: string;
  let ownerB: string;
  let unitId: string;
  let memberId: string;
  let firstId: string;
  const created = { userIds: [] as string[], roleIds: [] as string[] };

  const unitFor = (token: string) => (token === ownerB ? {} : { 'x-unit-id': unitId });
  const call = (token: string) => {
    const auth = (req: request.Test) => req.set('Authorization', `Bearer ${token}`).set(unitFor(token));
    const write = (req: request.Test) => auth(req).set('Origin', PHASE0_TEST_ALLOWED_ORIGIN);
    return {
      get: (path: string) => auth(request(ctx.httpServer).get(`/api/v1${path}`)),
      post: (path: string, body: object) => write(request(ctx.httpServer).post(`/api/v1${path}`)).send(body),
      put: (path: string, body: object) => write(request(ctx.httpServer).put(`/api/v1${path}`)).send(body),
      del: (path: string) => write(request(ctx.httpServer).delete(`/api/v1${path}`)),
      upload: (path: string, data: Buffer, type: string) => write(request(ctx.httpServer).post(`/api/v1${path}`)).set('Content-Type', type).send(data),
    };
  };

  async function userWithRole(organizationId: string, code: string, permissions: readonly PermissionKey[]) {
    const role = await ctx.prisma.role.create({ data: {
      organizationId, code: `${code}_${ctx.fixtures.runId}`.toUpperCase().replace(/[^A-Z0-9_]/g, '_'), name: code, isSystem: false,
    } });
    const perms = await ctx.prisma.permission.findMany({ where: { key: { in: [...permissions] } } });
    await ctx.prisma.rolePermission.createMany({ data: perms.map((p) => ({ organizationId, roleId: role.id, permissionId: p.id })) });
    const email = `${code.toLowerCase()}.${ctx.fixtures.runId}@assessments.test`;
    const user = await ctx.prisma.user.create({ data: {
      organizationId, roleId: role.id, email, passwordHash: await ctx.passwordService.hash(PHASE0_TEST_PASSWORD),
      fullName: `Usuário ${code}`, status: 'ACTIVE', allUnitsAccess: true,
    } });
    created.userIds.push(user.id); created.roleIds.push(role.id);
    return (await loginAs(ctx.httpServer, { email, password: PHASE0_TEST_PASSWORD })).accessToken;
  }

  const base = (overrides: Partial<CreateAssessmentInput> = {}): CreateAssessmentInput => ({
    memberId, assessedOn: '2026-11-02', sex: 'MALE', weightKg: 82.4, heightCm: 178.5, restingHeartRate: 64, systolic: 120, diastolic: 80,
    protocol: 'POLLOCK_7',
    skinfolds: { CHEST: 10, MIDAXILLARY: 12, TRICEPS: 9, SUBSCAPULAR: 14, ABDOMINAL: 20, SUPRAILIAC: 15, THIGH: 13 },
    measurements: { WAIST: 86.5, HIPS: 100, ARM_RELAXED_RIGHT: 34.2, ARM_RELAXED_LEFT: 33.6, THIGH_RIGHT: 57, THIGH_LEFT: 56.5 },
    anamnesis: { parq: [false, false, false, false, false, false, true], goals: 'Hipertrofia', injuries: 'Tendinite no ombro direito' },
    ...overrides,
  });

  beforeAll(async () => {
    storageDir = await mkdtemp(join(tmpdir(), 'shapeiro-assessments-'));
    process.env.STORAGE_LOCAL_DIR = storageDir;
    ctx = await createPhase0TestContext();
    unitId = ctx.fixtures.orgA.unitA1Id;
    instructor = await userWithRole(ctx.fixtures.orgA.id, 'Professor', DEFAULT_ROLE_PERMISSIONS.INSTRUCTOR);
    reception = await userWithRole(ctx.fixtures.orgA.id, 'Recepcao', DEFAULT_ROLE_PERMISSIONS.RECEPTIONIST);
    ownerB = await userWithRole(ctx.fixtures.orgB.id, 'DonoB', DEFAULT_ROLE_PERMISSIONS.OWNER);
    const member = await call(reception).post('/members', { fullName: 'Aluno Avaliado', phone: '38990000011', birthDate: '1990-06-15' }).expect(201);
    memberId = member.body.id;
  });

  afterAll(async () => {
    if (!ctx) return;
    const orgIds = [ctx.fixtures.orgA.id, ctx.fixtures.orgB.id];
    const p = ctx.prisma;
    await removeOperationalData(p, orgIds);
    await p.auditLog.deleteMany({ where: { organizationId: { in: orgIds } } });
    await p.refreshToken.deleteMany({ where: { userId: { in: created.userIds } } });
    await p.user.deleteMany({ where: { id: { in: created.userIds } } });
    await p.rolePermission.deleteMany({ where: { roleId: { in: created.roleIds } } });
    await p.role.deleteMany({ where: { id: { in: created.roleIds } } });
    await teardownPhase0TestContext(ctx);
    await rm(storageDir, { recursive: true, force: true });
    delete process.env.STORAGE_LOCAL_DIR;
  });

  it('AV-01: professor registra avaliação; o servidor calcula IMC, % de gordura (Pollock 7), massas e cintura/quadril', async () => {
    const res = await call(instructor).post('/assessments', base()).expect(201);
    const a = AssessmentSchema.parse(res.body);
    firstId = a.id;
    expect(a).toMatchObject({ age: 36, weightKg: 82.4, heightCm: 178.5, assessedByName: 'Usuário Professor' });
    expect(a.measurements).toMatchObject({ ARM_RELAXED_RIGHT: 34.2, ARM_RELAXED_LEFT: 33.6 });
    expect(a.composition).toEqual({ bmi: 25.9, bodyFatPercent: 14.4, fatMassKg: 11.9, leanMassKg: 70.5, waistHipRatio: 0.87, skinfoldSumMm: 93 });
    expect(a.anamnesis).toMatchObject({ parq: [false, false, false, false, false, false, true], injuries: 'Tendinite no ombro direito', smoker: null });
  });

  it('AV-02: validações — dobras faltando, bioimpedância sem %, pressão invertida, data futura, valores fora da faixa', async () => {
    const bad = async (body: object) => ApiErrorEnvelopeSchema.parse((await call(instructor).post('/assessments', body).expect(400)).body).error.code;
    expect(await bad(base({ skinfolds: { CHEST: 10 } }))).toBe('VALIDATION_ERROR');
    expect(await bad(base({ protocol: 'BIOIMPEDANCE', skinfolds: {} }))).toBe('VALIDATION_ERROR');
    expect(await bad(base({ systolic: 80, diastolic: 120 }))).toBe('VALIDATION_ERROR');
    expect(await bad(base({ assessedOn: '2099-01-01' }))).toBe('VALIDATION_ERROR');
    expect(await bad(base({ weightKg: 82.456 }))).toBe('VALIDATION_ERROR');
    expect(await bad(base({ measurements: { WAIST: 900 } }))).toBe('VALIDATION_ERROR');
    expect(await bad({ ...base(), memberId: 'nao-existe' })).toBe('VALIDATION_ERROR');
  });

  it('AV-03: segunda avaliação por bioimpedância; a lista vem da mais recente e mostra a evolução', async () => {
    await call(instructor).post('/assessments', base({
      assessedOn: '2026-12-02', weightKg: 80.1, protocol: 'BIOIMPEDANCE', bodyFatPercentInput: 12.8, skinfolds: {},
      measurements: { WAIST: 83, HIPS: 99, ARM_RELAXED_RIGHT: 35.4, ARM_RELAXED_LEFT: 35 },
    })).expect(201);
    const list = AssessmentListResponseSchema.parse((await call(instructor).get(`/assessments?memberId=${memberId}`).expect(200)).body);
    expect(list.items.map((a) => [a.assessedOn, a.composition.bodyFatPercent])).toEqual([['2026-12-02', 12.8], ['2026-11-02', 14.4]]);
    expect(list.items[0]!.measurements.ARM_RELAXED_RIGHT! - list.items[1]!.measurements.ARM_RELAXED_RIGHT!).toBeCloseTo(1.2);

    // Corrigir a primeira (PUT) mantém o id e recalcula
    const fixed = AssessmentSchema.parse((await call(instructor).put(`/assessments/${firstId}`, { ...base({ weightKg: 83 }), memberId: undefined }).expect(200)).body);
    expect(fixed).toMatchObject({ id: firstId, weightKg: 83 });
    expect(fixed.composition.bmi).toBe(26);
  });

  it('AV-04: fotos — envia frente, troca pela nova, link assinado curto entrega a imagem; tipo falso é recusado', async () => {
    let a = AssessmentSchema.parse((await call(instructor).upload(`/assessments/${firstId}/photos?pose=FRONT`, PNG, 'image/png').expect(201)).body);
    a = AssessmentSchema.parse((await call(instructor).upload(`/assessments/${firstId}/photos?pose=FRONT`, PNG, 'image/png').expect(201)).body);
    expect(a.photos.map((p) => p.pose)).toEqual(['FRONT']);
    expect(await readdir(join(storageDir, 'org', ctx.fixtures.orgA.id, 'assessments'))).toHaveLength(1); // a anterior foi apagada do disco
    const url = a.photos[0]!.url;
    expect(url).toMatch(/^\/assessment-photo\/[^?]+\?exp=\d+&sig=[\w-]+$/);
    const file = await request(ctx.httpServer).get(`/api/v1${url}`).expect(200);
    expect(file.headers['content-type']).toBe('image/png');
    expect(file.headers['cache-control']).toBe('private, no-store');
    expect(Buffer.compare(file.body as Buffer, PNG)).toBe(0);
    // Assinatura de foto não abre a rota de mídia de exercício, e vice-versa
    await request(ctx.httpServer).get(`/api/v1${url.replace('/assessment-photo/', '/exercise-media/')}`).expect(404);
    await request(ctx.httpServer).get(`/api/v1/assessment-photo/${a.photos[0]!.id}`).expect(404);

    await call(instructor).upload(`/assessments/${firstId}/photos?pose=BACK`, PNG, 'image/jpeg').expect(415);
    await call(instructor).upload(`/assessments/${firstId}/photos?pose=TOP`, PNG, 'image/png').expect(400);
    a = AssessmentSchema.parse((await call(instructor).upload(`/assessments/${firstId}/photos?pose=SIDE`, PNG, 'image/png').expect(201)).body);
    a = AssessmentSchema.parse((await call(instructor).del(`/assessments/${firstId}/photos/${a.photos.find((p) => p.pose === 'SIDE')!.id}`).expect(200)).body);
    expect(a.photos.map((p) => p.pose)).toEqual(['FRONT']);
  });

  it('AV-05: outra academia não vê; recepção não acessa avaliação', async () => {
    await call(ownerB).get(`/assessments/${firstId}`).expect(404);
    await call(ownerB).put(`/assessments/${firstId}`, { ...base(), memberId: undefined }).expect(404);
    await call(ownerB).upload(`/assessments/${firstId}/photos?pose=BACK`, PNG, 'image/png').expect(404);
    await call(ownerB).get(`/assessments?memberId=${memberId}`).expect(400);
    await call(reception).get(`/assessments?memberId=${memberId}`).expect(403);
    await call(reception).post('/assessments', base()).expect(403);
  });

  it('AV-06: excluir apaga a avaliação e as fotos do disco; tudo fica na auditoria', async () => {
    await call(instructor).del(`/assessments/${firstId}`).expect(204);
    await call(instructor).get(`/assessments/${firstId}`).expect(404);
    expect(await readdir(join(storageDir, 'org', ctx.fixtures.orgA.id, 'assessments'))).toHaveLength(0);
    expect(await ctx.prisma.assessmentPhoto.count({ where: { assessmentId: firstId } })).toBe(0);
    const actions = (await ctx.prisma.auditLog.findMany({ where: { organizationId: ctx.fixtures.orgA.id, action: { startsWith: 'assessment.' } } }))
      .map((a) => a.action);
    for (const action of ['assessment.created', 'assessment.updated', 'assessment.photo_added', 'assessment.photo_removed', 'assessment.deleted']) {
      expect(actions).toContain(action);
    }
  });
});
