import {
  ApiErrorEnvelopeSchema, DEFAULT_ROLE_PERMISSIONS, WorkoutPlanListResponseSchema, WorkoutPlanSchema,
  WorkoutSessionListResponseSchema, WorkoutSessionSchema, type PermissionKey, type SaveWorkoutPlanInput,
} from '@shapeiro/contracts';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { importExerciseCatalog, readCatalog } from '../src/modules/exercises/exercise-catalog';
import {
  createPhase0TestContext, loginAs, PHASE0_TEST_ALLOWED_ORIGIN, PHASE0_TEST_PASSWORD,
  type Phase0TestContext, removeOperationalData, teardownPhase0TestContext,
} from './helpers/phase0-test-harness';

/** Fase 3 — montagem de treino contra a API real e o PostgreSQL de teste. */
describe('Montagem de treino (WK-01..WK-07)', () => {
  let ctx: Phase0TestContext;
  let instructor: string;
  let reception: string;
  let ownerB: string;
  let unitId: string;
  const created = { userIds: [] as string[], roleIds: [] as string[] };
  const catalog = readCatalog().filter((e) => e.media.some((m) => m.kind === 'IMAGE')).slice(0, 3);
  const ex: string[] = [];
  let memberId: string;
  let otherMemberId: string;

  // A academia B usa a própria unidade padrão (sem cabeçalho); mandar a unidade da A seria recusado.
  const unitFor = (token: string) => (token === ownerB ? {} : { 'x-unit-id': unitId });
  const call = (token: string) => ({
    get: (path: string) => request(ctx.httpServer).get(`/api/v1${path}`).set('Authorization', `Bearer ${token}`).set(unitFor(token)),
    send: (method: 'post' | 'put' | 'patch' | 'delete', path: string, body?: object) => {
      const req = request(ctx.httpServer)[method](`/api/v1${path}`).set('Authorization', `Bearer ${token}`)
        .set('Origin', PHASE0_TEST_ALLOWED_ORIGIN).set(unitFor(token));
      return body ? req.send(body) : req;
    },
  });

  async function userWithRole(organizationId: string, code: string, permissions: readonly PermissionKey[]) {
    const role = await ctx.prisma.role.create({ data: {
      organizationId, code: `${code}_${ctx.fixtures.runId}`.toUpperCase().replace(/[^A-Z0-9_]/g, '_'), name: code, isSystem: false,
    } });
    const perms = await ctx.prisma.permission.findMany({ where: { key: { in: [...permissions] } } });
    await ctx.prisma.rolePermission.createMany({ data: perms.map((p) => ({ organizationId, roleId: role.id, permissionId: p.id })) });
    const email = `${code.toLowerCase()}.${ctx.fixtures.runId}@workouts.test`;
    const user = await ctx.prisma.user.create({ data: {
      organizationId, roleId: role.id, email, passwordHash: await ctx.passwordService.hash(PHASE0_TEST_PASSWORD),
      fullName: `Usuário ${code}`, status: 'ACTIVE', allUnitsAccess: true,
    } });
    created.userIds.push(user.id); created.roleIds.push(role.id);
    return (await loginAs(ctx.httpServer, { email, password: PHASE0_TEST_PASSWORD })).accessToken;
  }

  const template = (): SaveWorkoutPlanInput & { memberId?: string | null } => ({
    name: 'Hipertrofia iniciante', goal: 'HYPERTROPHY', level: 'BEGINNER', notes: 'Aquecer 10 min antes.',
    days: [
      { label: 'A', name: 'Peito e tríceps', items: [
        { exerciseId: ex[0]!, sets: 4, reps: '8-12', loadKg: 20, restSeconds: 90 },
        { exerciseId: ex[1]!, sets: 3, reps: '12', loadKg: 12.5, restSeconds: 60, method: 'DROP_SET', notes: 'Última série até a falha' },
      ] },
      { label: 'B', name: 'Costas', items: [{ exerciseId: ex[2]!, sets: 3, reps: '10', loadKg: null }] },
    ],
  });

  beforeAll(async () => {
    ctx = await createPhase0TestContext();
    unitId = ctx.fixtures.orgA.unitA1Id;
    expect(await ctx.prisma.exercise.count({ where: { source: 'CATALOG' } })).toBe(0);
    await importExerciseCatalog(ctx.prisma, catalog);
    ex.push(...(await ctx.prisma.exercise.findMany({ where: { source: 'CATALOG' }, orderBy: { name: 'asc' } })).map((e) => e.id));
    instructor = await userWithRole(ctx.fixtures.orgA.id, 'Professor', DEFAULT_ROLE_PERMISSIONS.INSTRUCTOR);
    reception = await userWithRole(ctx.fixtures.orgA.id, 'Recepcao', DEFAULT_ROLE_PERMISSIONS.RECEPTIONIST);
    ownerB = await userWithRole(ctx.fixtures.orgB.id, 'DonoB', DEFAULT_ROLE_PERMISSIONS.OWNER);
    const member = (name: string, phone: string) => call(reception).send('post', '/members', { fullName: name, phone }).expect(201);
    memberId = (await member('Aluna Treino', '38990000001')).body.id;
    otherMemberId = (await member('Aluno Dois', '38990000002')).body.id;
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

  let templateId: string;

  it('WK-01: professor monta um modelo A/B com séries, carga (gramas sem perder precisão), descanso e método', async () => {
    const res = await call(instructor).send('post', '/workout-plans', template()).expect(201);
    const plan = WorkoutPlanSchema.parse(res.body);
    templateId = plan.id;
    expect(plan).toMatchObject({ isTemplate: true, memberId: null, status: 'ACTIVE', createdByName: 'Usuário Professor' });
    expect(plan.days.map((d) => d.label)).toEqual(['A', 'B']);
    expect(plan.days[0]!.items[1]).toMatchObject({ loadKg: 12.5, method: 'DROP_SET', restSeconds: 60, notes: 'Última série até a falha' });
    expect(plan.days[0]!.items[0]!.exercise.thumbUrl).toMatch(/^\/exercicios\/.+\.webp$/);
    expect(plan.days[1]!.items[0]).toMatchObject({ loadKg: null, method: 'NORMAL' });

    const list = WorkoutPlanListResponseSchema.parse((await call(instructor).get('/workout-plans?scope=templates').expect(200)).body);
    expect(list.items.map((p) => [p.name, p.dayLabels, p.exerciseCount])).toEqual([['Hipertrofia iniciante', ['A', 'B'], 3]]);
  });

  it('WK-02: validações — letras repetidas, exercício inexistente ou de outra academia, carga com 3 casas, datas invertidas', async () => {
    const base = template();
    const bad = async (body: object) => ApiErrorEnvelopeSchema.parse(
      (await call(instructor).send('post', '/workout-plans', body).expect(400)).body).error.code;
    expect(await bad({ ...base, days: [base.days[0], { ...base.days[1], label: 'A' }] })).toBe('VALIDATION_ERROR');
    expect(await bad({ ...base, days: [{ label: 'A', items: [{ exerciseId: 'nao-existe', sets: 3, reps: '10' }] }] })).toBe('VALIDATION_ERROR');
    expect(await bad({ ...base, days: [{ label: 'A', items: [{ exerciseId: ex[0], sets: 3, reps: '10', loadKg: 10.125 }] }] })).toBe('VALIDATION_ERROR');
    expect(await bad({ ...base, startsOn: '2026-12-10', endsOn: '2026-12-01' })).toBe('VALIDATION_ERROR');
    expect(await bad({ ...base, days: [] })).toBe('VALIDATION_ERROR');
    expect(await bad({ ...base, organizationId: 'outra' })).toBe('VALIDATION_ERROR');

    const custom = await call(ownerB).send('post', '/exercises', { name: 'Exercício da B', category: 'LEGS' }).expect(201);
    expect(await bad({ ...base, days: [{ label: 'A', items: [{ exerciseId: custom.body.id, sets: 3, reps: '10' }] }] })).toBe('VALIDATION_ERROR');
  });

  let planId: string;

  it('WK-03: prescrever copia o modelo para o aluno; a segunda prescrição arquiva a primeira (uma ficha ativa por aluno)', async () => {
    const first = WorkoutPlanSchema.parse((await call(instructor).send('post', `/workout-plans/${templateId}/prescribe`,
      { memberId, startsOn: '2026-12-14', endsOn: '2027-02-14' }).expect(201)).body);
    expect(first).toMatchObject({ isTemplate: false, memberId, memberName: 'Aluna Treino', sourcePlanId: templateId, startsOn: '2026-12-14' });
    expect(first.days.flatMap((d) => d.items).map((i) => i.exercise.id)).toEqual([ex[0], ex[1], ex[2]]);

    const second = WorkoutPlanSchema.parse((await call(instructor).send('post', `/workout-plans/${templateId}/prescribe`, { memberId }).expect(201)).body);
    planId = second.id;
    const mine = WorkoutPlanListResponseSchema.parse((await call(instructor).get(`/workout-plans?scope=members&memberId=${memberId}`).expect(200)).body);
    expect(mine.items.map((p) => [p.id, p.status])).toEqual([[second.id, 'ACTIVE'], [first.id, 'ARCHIVED']]);
    // O modelo continua igual e ativo
    expect(WorkoutPlanSchema.parse((await call(instructor).get(`/workout-plans/${templateId}`).expect(200)).body).status).toBe('ACTIVE');
    await call(instructor).send('post', `/workout-plans/${templateId}/prescribe`, { memberId: 'nao-existe' }).expect(400);
  });

  it('WK-04: registrar treino feito guarda cargas e repetições reais; editar a ficha depois não apaga o histórico', async () => {
    const plan = WorkoutPlanSchema.parse((await call(instructor).get(`/workout-plans/${planId}`).expect(200)).body);
    const dayA = plan.days[0]!;
    const [bench, fly] = dayA.items;
    const res = await call(instructor).send('post', '/workout-sessions', {
      planId, dayId: dayA.id, perceivedEffort: 8, notes: 'Boa execução',
      sets: [
        { itemId: bench!.id, setNumber: 1, reps: 12, loadKg: 20 },
        { itemId: bench!.id, setNumber: 2, reps: 10, loadKg: 22.5 },
        { itemId: fly!.id, setNumber: 1, reps: 12, loadKg: 12.5 },
      ],
    }).expect(201);
    const session = WorkoutSessionSchema.parse(res.body);
    expect(session).toMatchObject({ memberId, dayLabel: 'A', dayName: 'Peito e tríceps', perceivedEffort: 8, recordedByName: 'Usuário Professor' });
    expect(session.volumeKg).toBe(12 * 20 + 10 * 22.5 + 12 * 12.5);

    // Série de outro dia, série repetida, data futura e modelo sem aluno são recusados
    const dayB = plan.days[1]!;
    await call(instructor).send('post', '/workout-sessions', { planId, dayId: dayA.id, sets: [{ itemId: dayB.items[0]!.id, setNumber: 1, reps: 10 }] }).expect(400);
    await call(instructor).send('post', '/workout-sessions', { planId, dayId: dayA.id, sets: [
      { itemId: bench!.id, setNumber: 1, reps: 10 }, { itemId: bench!.id, setNumber: 1, reps: 9 }] }).expect(400);
    await call(instructor).send('post', '/workout-sessions', { planId, dayId: dayA.id, performedAt: new Date(Date.now() + 86_400_000).toISOString(),
      sets: [{ itemId: bench!.id, setNumber: 1, reps: 10 }] }).expect(400);
    const tpl = WorkoutPlanSchema.parse((await call(instructor).get(`/workout-plans/${templateId}`).expect(200)).body);
    await call(instructor).send('post', '/workout-sessions', { planId: templateId, dayId: tpl.days[0]!.id,
      sets: [{ itemId: tpl.days[0]!.items[0]!.id, setNumber: 1, reps: 10 }] }).expect(400);

    // A ficha muda (dia A some, novo dia C): o registro mantém nomes e cargas
    const edited = template();
    edited.days = [edited.days[1]!, { label: 'C', name: 'Pernas', items: [{ exerciseId: ex[0]!, sets: 5, reps: '5', loadKg: 60 }] }];
    const saved = WorkoutPlanSchema.parse((await call(instructor).send('put', `/workout-plans/${planId}`, edited).expect(200)).body);
    expect(saved.days.map((d) => d.label)).toEqual(['B', 'C']);
    const history = WorkoutSessionListResponseSchema.parse((await call(instructor).get(`/workout-sessions?memberId=${memberId}`).expect(200)).body);
    expect(history.items).toHaveLength(1);
    expect(history.items[0]).toMatchObject({ dayId: null, dayLabel: 'A', dayName: 'Peito e tríceps', planName: 'Hipertrofia iniciante' });
    expect(history.items[0]!.sets.map((s) => [s.setNumber, s.reps, s.loadKg, s.itemId])).toEqual([
      [1, 12, 20, null], [2, 10, 22.5, null], [1, 12, 12.5, null], // itemId fica nulo: o item saiu da ficha
    ]);
  });

  it('WK-05: outra academia não vê nem altera; recepção não acessa treino', async () => {
    await call(ownerB).get(`/workout-plans/${planId}`).expect(404);
    await call(ownerB).send('put', `/workout-plans/${planId}`, template()).expect(404);
    await call(ownerB).send('post', `/workout-plans/${templateId}/prescribe`, { memberId }).expect(404);
    expect(WorkoutPlanListResponseSchema.parse((await call(ownerB).get('/workout-plans?scope=members').expect(200)).body).items).toEqual([]);
    await call(ownerB).get(`/workout-sessions?memberId=${memberId}`).expect(400);
    await call(reception).get('/workout-plans').expect(403);
    await call(reception).send('post', '/workout-plans', template()).expect(403);
  });

  it('WK-06: salvar ficha do aluno como modelo, reativar ficha arquivada e excluir', async () => {
    const copy = WorkoutPlanSchema.parse((await call(instructor).send('post', `/workout-plans/${planId}/save-as-template`,
      { name: 'Modelo B/C' }).expect(201)).body);
    expect(copy).toMatchObject({ isTemplate: true, name: 'Modelo B/C', sourcePlanId: planId });

    const archived = WorkoutPlanListResponseSchema.parse((await call(instructor).get(`/workout-plans?scope=members&memberId=${memberId}&status=ARCHIVED`).expect(200)).body);
    const old = archived.items[0]!;
    await call(instructor).send('patch', `/workout-plans/${old.id}/status`, { status: 'ACTIVE' }).expect(200);
    const after = WorkoutPlanListResponseSchema.parse((await call(instructor).get(`/workout-plans?scope=members&memberId=${memberId}`).expect(200)).body);
    expect(after.items.filter((p) => p.status === 'ACTIVE').map((p) => p.id)).toEqual([old.id]);

    await call(instructor).send('delete', `/workout-plans/${copy.id}`).expect(204);
    await call(instructor).get(`/workout-plans/${copy.id}`).expect(404);
    // Ficha de outro aluno não interfere
    await call(instructor).send('post', `/workout-plans/${templateId}/prescribe`, { memberId: otherMemberId }).expect(201);
    const still = WorkoutPlanListResponseSchema.parse((await call(instructor).get(`/workout-plans?scope=members&memberId=${memberId}`).expect(200)).body);
    expect(still.items.filter((p) => p.status === 'ACTIVE').map((p) => p.id)).toEqual([old.id]);
  });

  it('WK-07: apagar registro lançado por engano; tudo fica na auditoria', async () => {
    const history = WorkoutSessionListResponseSchema.parse((await call(instructor).get(`/workout-sessions?memberId=${memberId}`).expect(200)).body);
    await call(instructor).send('delete', `/workout-sessions/${history.items[0]!.id}`).expect(204);
    await call(instructor).send('delete', `/workout-sessions/${history.items[0]!.id}`).expect(404);
    const actions = (await ctx.prisma.auditLog.findMany({ where: { organizationId: ctx.fixtures.orgA.id, action: { startsWith: 'workout_' } } }))
      .map((a) => a.action);
    for (const action of ['workout_plan.created', 'workout_plan.prescribed', 'workout_plan.updated', 'workout_plan.saved_as_template',
      'workout_plan.status_changed', 'workout_plan.deleted', 'workout_session.logged', 'workout_session.deleted']) {
      expect(actions).toContain(action);
    }
  });

  it('WK-08: musculação desligada pelo dono fecha fichas e exercícios na API (MODULE_DISABLED) e volta ao religar', async () => {
    const orgId = ctx.fixtures.orgA.id;
    const toggle = (enabled: boolean) => ctx.prisma.organizationModule.update({
      where: { organizationId_moduleKey: { organizationId: orgId, moduleKey: 'workouts' } }, data: { enabled } });
    await toggle(false);
    try {
      expect((await call(instructor).get(`/workout-plans?scope=members&memberId=${memberId}`).expect(403)).body.error.code).toBe('MODULE_DISABLED');
      expect((await call(instructor).get('/exercises').expect(403)).body.error.code).toBe('MODULE_DISABLED');
    } finally {
      await toggle(true);
    }
    await call(instructor).get(`/workout-plans?scope=members&memberId=${memberId}`).expect(200);
  });

  it('WK-09: professor só grava na área da especialidade (CrossFit não monta ficha); lê normalmente', async () => {
    const organizationId = ctx.fixtures.orgA.id;
    let role = await ctx.prisma.role.findFirst({ where: { organizationId, code: 'INSTRUCTOR' } });
    if (!role) {
      role = await ctx.prisma.role.create({ data: { organizationId, code: 'INSTRUCTOR', name: 'Professor', isSystem: true } });
      const perms = await ctx.prisma.permission.findMany({ where: { key: { in: [...DEFAULT_ROLE_PERMISSIONS.INSTRUCTOR] } } });
      await ctx.prisma.rolePermission.createMany({ data: perms.map((p) => ({ organizationId, roleId: role.id, permissionId: p.id })), skipDuplicates: true });
      created.roleIds.push(role.id);
    }
    const email = `wod.${ctx.fixtures.runId}@workouts.test`;
    const user = await ctx.prisma.user.create({ data: {
      organizationId, roleId: role.id, email, passwordHash: await ctx.passwordService.hash(PHASE0_TEST_PASSWORD),
      fullName: 'Professor CrossFit', status: 'ACTIVE', allUnitsAccess: true, specialties: ['CROSSFIT'],
    } });
    created.userIds.push(user.id);
    const login = await loginAs(ctx.httpServer, { email, password: PHASE0_TEST_PASSWORD });
    expect((login.body as { user: { trainingAreas: unknown } }).user.trainingAreas).toEqual({ workouts: false, crossfit: true });
    const coach = login.accessToken;

    await call(coach).get(`/workout-plans?scope=members&memberId=${memberId}`).expect(200);
    const denied = await call(coach).send('post', '/workout-plans', template()).expect(403);
    expect(denied.body.error.code).toBe('FORBIDDEN');
    // Com musculação marcada, passa a montar ficha
    await ctx.prisma.user.update({ where: { id: user.id }, data: { specialties: ['CROSSFIT', 'STRENGTH'] } });
    await call(coach).send('post', '/workout-plans', template()).expect(201);
  });

  it('WK-10: modelo do professor é dele (privado por padrão); o da academia todos usam; dono/gestor cuida de todos (ADR-025)', async () => {
    const organizationId = ctx.fixtures.orgA.id;
    let role = await ctx.prisma.role.findFirst({ where: { organizationId, code: 'INSTRUCTOR' } });
    if (!role) {
      role = await ctx.prisma.role.create({ data: { organizationId, code: 'INSTRUCTOR', name: 'Professor', isSystem: true } });
      const perms = await ctx.prisma.permission.findMany({ where: { key: { in: [...DEFAULT_ROLE_PERMISSIONS.INSTRUCTOR] } } });
      await ctx.prisma.rolePermission.createMany({ data: perms.map((p) => ({ organizationId, roleId: role.id, permissionId: p.id })), skipDuplicates: true });
      created.roleIds.push(role.id);
    }
    const professor = async (name: string) => {
      const email = `${name}.${ctx.fixtures.runId}@workouts.test`;
      const user = await ctx.prisma.user.create({ data: {
        organizationId, roleId: role.id, email, passwordHash: await ctx.passwordService.hash(PHASE0_TEST_PASSWORD),
        fullName: `Prof ${name}`, status: 'ACTIVE', allUnitsAccess: true, specialties: ['STRENGTH'],
      } });
      created.userIds.push(user.id);
      return (await loginAs(ctx.httpServer, { email, password: PHASE0_TEST_PASSWORD })).accessToken;
    };
    const ana = await professor('ana');
    const beto = await professor('beto');
    const owner = await userWithRole(organizationId, 'DonoTreino', DEFAULT_ROLE_PERMISSIONS.OWNER);

    // Professor cria: nasce só dele. Dono cria: nasce da academia.
    const mine = WorkoutPlanSchema.parse((await call(ana).send('post', '/workout-plans', { ...template(), name: 'Modelo da Ana' }).expect(201)).body);
    expect(mine).toMatchObject({ shared: false, createdByMe: true, canEdit: true });
    const academy = WorkoutPlanSchema.parse((await call(owner).send('post', '/workout-plans', { ...template(), name: 'Modelo da casa' }).expect(201)).body);
    expect(academy).toMatchObject({ shared: true, createdByMe: true });

    // O Beto não vê o modelo particular da Ana; vê e usa o da academia, mas não muda
    await call(beto).get(`/workout-plans/${mine.id}`).expect(404);
    const seen = WorkoutPlanSchema.parse((await call(beto).get(`/workout-plans/${academy.id}`).expect(200)).body);
    expect(seen).toMatchObject({ canEdit: false, createdByMe: false });
    const list = (await call(beto).get('/workout-plans?scope=templates&owner=all&pageSize=100').expect(200)).body as { items: Array<{ id: string }> };
    expect(list.items.map((i) => i.id)).toContain(academy.id);
    expect(list.items.map((i) => i.id)).not.toContain(mine.id);
    expect((await call(beto).send('put', `/workout-plans/${academy.id}`, template()).expect(403)).body.error.code).toBe('FORBIDDEN');
    await call(beto).send('delete', `/workout-plans/${academy.id}`).expect(403);
    await call(beto).send('post', `/workout-plans/${academy.id}/prescribe`, { memberId: otherMemberId }).expect(201);
    // Cópia para si: vira modelo particular do Beto
    const copy = WorkoutPlanSchema.parse((await call(beto).send('post', `/workout-plans/${academy.id}/save-as-template`, {}).expect(201)).body);
    expect(copy).toMatchObject({ shared: false, createdByMe: true, canEdit: true });
    const onlyMine = (await call(beto).get('/workout-plans?scope=templates&owner=mine').expect(200)).body as { items: Array<{ id: string }> };
    expect(onlyMine.items.map((i) => i.id)).toEqual([copy.id]);

    // A Ana compartilha o dela: aí o Beto passa a ver
    await call(ana).send('put', `/workout-plans/${mine.id}`, { ...template(), name: 'Modelo da Ana', shared: true }).expect(200);
    await call(beto).get(`/workout-plans/${mine.id}`).expect(200);
    // O dono mexe em qualquer modelo
    await call(owner).send('patch', `/workout-plans/${copy.id}/status`, { status: 'ARCHIVED' }).expect(200);
  });
});
