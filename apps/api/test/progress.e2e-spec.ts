import {
  ApiErrorEnvelopeSchema, DEFAULT_ROLE_PERMISSIONS, GoalSchema, MemberProgressSchema, WorkoutPlanSchema, type PermissionKey,
} from '@shapeiro/contracts';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { importExerciseCatalog, readCatalog } from '../src/modules/exercises/exercise-catalog';
import {
  createPhase0TestContext, loginAs, PHASE0_TEST_ALLOWED_ORIGIN, PHASE0_TEST_PASSWORD,
  type Phase0TestContext, removeOperationalData, teardownPhase0TestContext,
} from './helpers/phase0-test-harness';

const DAY = 86_400_000;

/** Fase 5 — ficha e evolução do aluno contra a API real e o PostgreSQL de teste. */
describe('Evolução do aluno (PR-01..PR-05)', () => {
  let ctx: Phase0TestContext;
  let instructor: string;
  let reception: string;
  let ownerB: string;
  let unitId: string;
  let memberId: string;
  let benchId: string;
  const created = { userIds: [] as string[], roleIds: [] as string[] };
  const catalog = readCatalog().slice(0, 2);

  const unitFor = (token: string) => (token === ownerB ? {} : { 'x-unit-id': unitId });
  const call = (token: string) => {
    const auth = (req: request.Test) => req.set('Authorization', `Bearer ${token}`).set(unitFor(token));
    const write = (req: request.Test) => auth(req).set('Origin', PHASE0_TEST_ALLOWED_ORIGIN);
    return {
      get: (path: string) => auth(request(ctx.httpServer).get(`/api/v1${path}`)),
      post: (path: string, body: object) => write(request(ctx.httpServer).post(`/api/v1${path}`)).send(body),
      put: (path: string, body: object) => write(request(ctx.httpServer).put(`/api/v1${path}`)).send(body),
      patch: (path: string, body: object) => write(request(ctx.httpServer).patch(`/api/v1${path}`)).send(body),
      del: (path: string) => write(request(ctx.httpServer).delete(`/api/v1${path}`)),
    };
  };

  async function userWithRole(organizationId: string, code: string, permissions: readonly PermissionKey[]) {
    const role = await ctx.prisma.role.create({ data: {
      organizationId, code: `${code}_${ctx.fixtures.runId}`.toUpperCase().replace(/[^A-Z0-9_]/g, '_'), name: code, isSystem: false,
    } });
    const perms = await ctx.prisma.permission.findMany({ where: { key: { in: [...permissions] } } });
    await ctx.prisma.rolePermission.createMany({ data: perms.map((p) => ({ organizationId, roleId: role.id, permissionId: p.id })) });
    const email = `${code.toLowerCase()}.${ctx.fixtures.runId}@progress.test`;
    const user = await ctx.prisma.user.create({ data: {
      organizationId, roleId: role.id, email, passwordHash: await ctx.passwordService.hash(PHASE0_TEST_PASSWORD),
      fullName: `Usuário ${code}`, status: 'ACTIVE', allUnitsAccess: true,
    } });
    created.userIds.push(user.id); created.roleIds.push(role.id);
    return (await loginAs(ctx.httpServer, { email, password: PHASE0_TEST_PASSWORD })).accessToken;
  }

  const progress = async (token = instructor) => MemberProgressSchema.parse((await call(token).get(`/members/${memberId}/progress`).expect(200)).body);

  beforeAll(async () => {
    ctx = await createPhase0TestContext();
    unitId = ctx.fixtures.orgA.unitA1Id;
    expect(await ctx.prisma.exercise.count({ where: { source: 'CATALOG' } })).toBe(0);
    await importExerciseCatalog(ctx.prisma, catalog);
    benchId = (await ctx.prisma.exercise.findFirstOrThrow({ where: { externalId: catalog[0]!.externalId } })).id;
    instructor = await userWithRole(ctx.fixtures.orgA.id, 'Professor', DEFAULT_ROLE_PERMISSIONS.INSTRUCTOR);
    reception = await userWithRole(ctx.fixtures.orgA.id, 'Recepcao', DEFAULT_ROLE_PERMISSIONS.RECEPTIONIST);
    ownerB = await userWithRole(ctx.fixtures.orgB.id, 'DonoB', DEFAULT_ROLE_PERMISSIONS.OWNER);
    memberId = (await call(reception).post('/members', { fullName: 'Aluna Evolução', phone: '38990000021', birthDate: '1995-03-10' }).expect(201)).body.id;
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
  });

  it('PR-01: aluno sem histórico — 12 semanas zeradas; objetivo e meta semanal são salvos', async () => {
    const empty = await progress();
    expect(empty.frequency.weeks).toHaveLength(12);
    expect(empty.frequency.weeks.every((w) => w.sessions === 0 && w.checkIns === 0)).toBe(true);
    expect(new Set(empty.frequency.weeks.map((w) => new Date(`${w.weekStart}T00:00:00Z`).getUTCDay()))).toEqual(new Set([1])); // segundas
    expect(empty).toMatchObject({ records: [], loads: [], goals: [], profile: { goal: null, weeklyTarget: null } });

    const saved = (await call(instructor).put(`/members/${memberId}/training-profile`, { goal: 'STRENGTH', weeklyTarget: 3, notes: 'Foco em supino' }).expect(200)).body;
    expect(saved).toMatchObject({ goal: 'STRENGTH', weeklyTarget: 3 });
    await call(instructor).put(`/members/${memberId}/training-profile`, { goal: 'STRENGTH', weeklyTarget: 9, notes: null }).expect(400);
    expect((await progress()).profile).toMatchObject({ goal: 'STRENGTH', weeklyTarget: 3, notes: 'Foco em supino' });
  });

  it('PR-02: frequência — treinos registrados e check-ins por semana, últimos 30 dias e último treino', async () => {
    const plan = WorkoutPlanSchema.parse((await call(instructor).post('/workout-plans', {
      memberId, name: 'Força A', goal: 'STRENGTH', level: 'INTERMEDIATE',
      days: [{ label: 'A', items: [{ exerciseId: benchId, sets: 3, reps: '5', loadKg: 60 }] }],
    }).expect(201)).body);
    const item = plan.days[0]!.items[0]!;
    const log = (daysAgo: number, sets: Array<[number, number | null]>) => call(instructor).post('/workout-sessions', {
      planId: plan.id, dayId: plan.days[0]!.id, performedAt: new Date(Date.now() - daysAgo * DAY).toISOString(),
      sets: sets.map(([reps, loadKg], i) => ({ itemId: item.id, setNumber: i + 1, reps, loadKg })),
    }).expect(201);
    await log(40, [[10, 60], [5, 70]]);
    await log(9, [[8, 65]]);
    await log(2, [[3, 72.5], [12, 40]]);
    await log(0, [[5, 70]]);
    for (const daysAgo of [0, 2, 9, 45]) {
      await ctx.prisma.auditLog.create({ data: {
        organizationId: ctx.fixtures.orgA.id, action: 'access.check_in', resourceType: 'member', resourceId: memberId,
        createdAt: new Date(Date.now() - daysAgo * DAY), metadata: {},
      } });
    }
    const p = await progress();
    expect(p.frequency.sessionsLast30).toBe(3);
    expect(p.frequency.checkInsLast30).toBe(3);
    expect(p.frequency.weeks.reduce((n, w) => n + w.sessions, 0)).toBe(4); // 40 dias atrás ainda está nas 12 semanas
    expect(p.frequency.weeks.reduce((n, w) => n + w.checkIns, 0)).toBe(4);
    expect(p.frequency.weeks.at(-1)!.sessions).toBeGreaterThanOrEqual(1);
    expect(p.frequency.weeksOnTarget).toBeTypeOf('number');
    expect(new Date(p.frequency.lastSessionAt!).getTime()).toBeGreaterThan(Date.now() - 60_000);
  });

  it('PR-03: recordes pessoais (melhor carga e 1RM estimado) e evolução de carga por dia', async () => {
    const p = await progress();
    expect(p.records).toHaveLength(1);
    expect(p.records[0]).toMatchObject({
      exerciseId: benchId, bestLoadKg: 72.5, bestLoadReps: 3, best1RmKg: 82.3, maxReps: 12, sessions: 4,
    });
    const series = p.loads[0]!;
    expect(series.points).toHaveLength(4);
    expect(series.points.map((pt) => pt.maxLoadKg)).toEqual([70, 65, 72.5, 70]);
    expect(series.points.map((pt) => pt.est1RmKg)).toEqual([81.7, 82.3, 79.8, 81.7]); // Epley: 70×5, 65×8, 72,5×3, 70×5
    expect(series.points.map((pt) => pt.date)).toEqual([...series.points.map((pt) => pt.date)].sort());
  });

  it('PR-04: metas com prazo — valor inicial congelado, progresso pela última avaliação e pela maior carga', async () => {
    await call(instructor).post('/assessments', { memberId, assessedOn: '2026-11-01', sex: 'FEMALE', weightKg: 90, measurements: { WAIST: 92 } }).expect(201);
    const weight = GoalSchema.parse((await call(instructor).post('/member-goals', {
      memberId, type: 'WEIGHT', targetValue: 85, deadline: '2027-03-01',
    }).expect(201)).body);
    expect(weight).toMatchObject({ unit: 'kg', direction: 'DOWN', startValue: 90, currentValue: 90, progressPercent: 0, reached: false, status: 'ACTIVE' });
    expect(weight.daysLeft).toBeGreaterThan(0);

    const lift = GoalSchema.parse((await call(instructor).post('/member-goals', { memberId, type: 'LIFT', exerciseId: benchId, targetValue: 80 }).expect(201)).body);
    expect(lift).toMatchObject({ direction: 'UP', startValue: 72.5, currentValue: 72.5, progressPercent: 0, exerciseName: catalog[0]!.name });

    const waist = GoalSchema.parse((await call(instructor).post('/member-goals', { memberId, type: 'MEASUREMENT', site: 'WAIST', targetValue: 80 }).expect(201)).body);
    expect(waist).toMatchObject({ unit: 'cm', direction: 'DOWN', startValue: 92 });

    // Nova avaliação e treino mais pesado movem o progresso
    await call(instructor).post('/assessments', { memberId, assessedOn: '2026-12-01', sex: 'FEMALE', weightKg: 87.5, measurements: { WAIST: 86 } }).expect(201);
    const p = await progress();
    const byType = Object.fromEntries(p.goals.map((g) => [g.type, g]));
    expect(byType.WEIGHT).toMatchObject({ currentValue: 87.5, progressPercent: 50 });
    expect(byType.MEASUREMENT).toMatchObject({ currentValue: 86, progressPercent: 50 });

    // Validações
    const bad = async (body: object) => ApiErrorEnvelopeSchema.parse((await call(instructor).post('/member-goals', body).expect(400)).body).error.code;
    expect(await bad({ memberId, type: 'CUSTOM' })).toBe('VALIDATION_ERROR');
    expect(await bad({ memberId, type: 'MEASUREMENT', targetValue: 80 })).toBe('VALIDATION_ERROR');
    expect(await bad({ memberId, type: 'WEIGHT' })).toBe('VALIDATION_ERROR');
    expect(await bad({ memberId, type: 'LIFT', exerciseId: 'nao-existe', targetValue: 80 })).toBe('VALIDATION_ERROR');
    expect(await bad({ memberId, type: 'WEIGHT', targetValue: 80.555 })).toBe('VALIDATION_ERROR');

    const custom = GoalSchema.parse((await call(instructor).post('/member-goals', { memberId, type: 'CUSTOM', title: 'Fazer 10 barras fixas' }).expect(201)).body);
    expect(custom).toMatchObject({ unit: null, targetValue: null, progressPercent: null, title: 'Fazer 10 barras fixas' });

    // Concluir, reabrir, mudar o valor e excluir
    const done = GoalSchema.parse((await call(instructor).patch(`/member-goals/${custom.id}`, { status: 'ACHIEVED' }).expect(200)).body);
    expect(done.achievedAt).not.toBeNull();
    const reopened = GoalSchema.parse((await call(instructor).patch(`/member-goals/${custom.id}`, { status: 'ACTIVE' }).expect(200)).body);
    expect(reopened.achievedAt).toBeNull();
    await call(instructor).patch(`/member-goals/${custom.id}`, { targetValue: 10 }).expect(400);
    const moved = GoalSchema.parse((await call(instructor).patch(`/member-goals/${lift.id}`, { targetValue: 72 }).expect(200)).body);
    expect(moved).toMatchObject({ reached: true, progressPercent: 100 });
    await call(instructor).del(`/member-goals/${custom.id}`).expect(204);
    expect((await progress()).goals).toHaveLength(3);
  });

  it('PR-05: outra academia não vê nem mexe; recepção não acessa a evolução', async () => {
    const goalId = (await progress()).goals[0]!.id;
    await call(ownerB).get(`/members/${memberId}/progress`).expect(400);
    await call(ownerB).patch(`/member-goals/${goalId}`, { status: 'CANCELED' }).expect(404);
    await call(ownerB).del(`/member-goals/${goalId}`).expect(404);
    await call(ownerB).post('/member-goals', { memberId, type: 'CUSTOM', title: 'x' }).expect(400);
    await call(reception).get(`/members/${memberId}/progress`).expect(403);
    await call(reception).post('/member-goals', { memberId, type: 'CUSTOM', title: 'x' }).expect(403);
    const actions = (await ctx.prisma.auditLog.findMany({ where: { organizationId: ctx.fixtures.orgA.id, action: { startsWith: 'member_' } } }))
      .map((a) => a.action);
    for (const action of ['member_training_profile.updated', 'member_goal.created', 'member_goal.updated', 'member_goal.deleted']) {
      expect(actions).toContain(action);
    }
  });
});
