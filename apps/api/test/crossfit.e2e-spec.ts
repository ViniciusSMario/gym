import {
  ApiErrorEnvelopeSchema, DEFAULT_ROLE_PERMISSIONS, MemberProgressSchema, MemberWodHistorySchema, WodDetailSchema, WodListResponseSchema, type PermissionKey,
} from '@shapeiro/contracts';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createPhase0TestContext, loginAs, PHASE0_TEST_ALLOWED_ORIGIN, PHASE0_TEST_PASSWORD,
  type Phase0TestContext, removeOperationalData, teardownPhase0TestContext,
} from './helpers/phase0-test-harness';

/** Fase 6 — CrossFit contra a API real e o PostgreSQL de teste. */
describe('CrossFit (CF-01..CF-06)', () => {
  let ctx: Phase0TestContext;
  let coach: string;
  let reception: string;
  let ownerB: string;
  let unitId: string;
  const members: Record<string, string> = {};
  const created = { userIds: [] as string[], roleIds: [] as string[] };
  let franId = '';

  const call = (token: string) => {
    const auth = (req: request.Test) => req.set('Authorization', `Bearer ${token}`).set(token === ownerB ? {} : { 'x-unit-id': unitId });
    const write = (req: request.Test) => auth(req).set('Origin', PHASE0_TEST_ALLOWED_ORIGIN);
    return {
      get: (path: string) => auth(request(ctx.httpServer).get(`/api/v1${path}`)),
      post: (path: string, body: object) => write(request(ctx.httpServer).post(`/api/v1${path}`)).send(body),
      put: (path: string, body: object) => write(request(ctx.httpServer).put(`/api/v1${path}`)).send(body),
      del: (path: string) => write(request(ctx.httpServer).delete(`/api/v1${path}`)),
    };
  };

  async function userWithRole(organizationId: string, code: string, permissions: readonly PermissionKey[]) {
    const role = await ctx.prisma.role.create({ data: {
      organizationId, code: `${code}_${ctx.fixtures.runId}`.toUpperCase().replace(/[^A-Z0-9_]/g, '_'), name: code, isSystem: false,
    } });
    const perms = await ctx.prisma.permission.findMany({ where: { key: { in: [...permissions] } } });
    await ctx.prisma.rolePermission.createMany({ data: perms.map((p) => ({ organizationId, roleId: role.id, permissionId: p.id })) });
    const email = `${code.toLowerCase()}.${ctx.fixtures.runId}@crossfit.test`;
    const user = await ctx.prisma.user.create({ data: {
      organizationId, roleId: role.id, email, passwordHash: await ctx.passwordService.hash(PHASE0_TEST_PASSWORD),
      fullName: `Usuário ${code}`, status: 'ACTIVE', allUnitsAccess: true,
    } });
    created.userIds.push(user.id); created.roleIds.push(role.id);
    return (await loginAs(ctx.httpServer, { email, password: PHASE0_TEST_PASSWORD })).accessToken;
  }

  const fran = (date: string) => ({
    date, title: 'Fran', type: 'FOR_TIME', scoreType: 'TIME', timeCapSeconds: 600, benchmarkName: 'Fran',
    description: '21-15-9 Thruster (43/30 kg) e Pull-up', scaledDescription: 'Thruster 30/20 kg e ring row',
  });
  const detail = async (id: string) => WodDetailSchema.parse((await call(coach).get(`/wods/${id}`).expect(200)).body);

  beforeAll(async () => {
    ctx = await createPhase0TestContext();
    unitId = ctx.fixtures.orgA.unitA1Id;
    coach = await userWithRole(ctx.fixtures.orgA.id, 'Coach', DEFAULT_ROLE_PERMISSIONS.INSTRUCTOR);
    reception = await userWithRole(ctx.fixtures.orgA.id, 'Recepcao', DEFAULT_ROLE_PERMISSIONS.RECEPTIONIST);
    ownerB = await userWithRole(ctx.fixtures.orgB.id, 'DonoB', DEFAULT_ROLE_PERMISSIONS.OWNER);
    for (const name of ['Ana', 'Bruno', 'Carla', 'Davi']) {
      members[name] = (await call(reception).post('/members', { fullName: `${name} CrossFit`, phone: `389900001${name.length}${Object.keys(members).length}` }).expect(201)).body.id;
    }
  });

  afterAll(async () => {
    if (!ctx) return;
    const orgIds = [ctx.fixtures.orgA.id, ctx.fixtures.orgB.id];
    const p = ctx.prisma;
    await removeOperationalData(p, orgIds);
    await p.organizationModule.deleteMany({ where: { organizationId: { in: orgIds }, moduleKey: 'crossfit' } });
    await p.auditLog.deleteMany({ where: { organizationId: { in: orgIds } } });
    await p.refreshToken.deleteMany({ where: { userId: { in: created.userIds } } });
    await p.user.deleteMany({ where: { id: { in: created.userIds } } });
    await p.rolePermission.deleteMany({ where: { roleId: { in: created.roleIds } } });
    await p.role.deleteMany({ where: { id: { in: created.roleIds } } });
    await teardownPhase0TestContext(ctx);
  });

  it('CF-01: com o módulo desligado, tudo responde 403 MODULE_DISABLED; ligado, funciona', async () => {
    const res = await call(coach).get('/wods?from=2026-12-01&to=2026-12-31').expect(403);
    expect(ApiErrorEnvelopeSchema.parse(res.body).error.code).toBe('MODULE_DISABLED');
    await call(coach).post('/wods', fran('2026-11-02')).expect(403);
    await ctx.prisma.organizationModule.create({ data: { organizationId: ctx.fixtures.orgA.id, moduleKey: 'crossfit', enabled: true } });
    const list = WodListResponseSchema.parse((await call(coach).get('/wods?from=2026-12-01&to=2026-12-31').expect(200)).body);
    expect(list.items).toEqual([]);
    expect(list.today).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('CF-02: cria WODs de cada formato; validações de formato, pontuação e período', async () => {
    const amrap = WodDetailSchema.parse((await call(coach).post('/wods', {
      date: '2026-12-10', title: 'Cindy', type: 'AMRAP', scoreType: 'ROUNDS_REPS', durationSeconds: 1200, timeCapSeconds: 300,
      benchmarkName: 'cindy', description: '5 pull-ups, 10 push-ups, 15 squats',
    }).expect(201)).body);
    expect(amrap).toMatchObject({ durationSeconds: 1200, timeCapSeconds: null, benchmarkName: 'cindy', resultCount: 0 });
    await call(coach).post('/wods', { date: '2026-12-11', title: 'Tabata', type: 'TABATA', scoreType: 'REPS', workSeconds: 20, restSeconds: 10, rounds: 8, description: 'Air squat' }).expect(201);
    await call(coach).post('/wods', { date: '2026-12-11', title: 'EMOM', type: 'EMOM', scoreType: 'NONE', intervalSeconds: 60, rounds: 12, description: '3 power cleans' }).expect(201);

    const bad = async (body: object) => ApiErrorEnvelopeSchema.parse((await call(coach).post('/wods', body).expect(400)).body).error.code;
    expect(await bad({ ...fran('2026-12-12'), scoreType: 'ROUNDS_REPS' })).toBe('VALIDATION_ERROR');
    expect(await bad({ date: '2026-12-12', title: 'x', type: 'AMRAP', scoreType: 'ROUNDS_REPS', description: 'x' })).toBe('VALIDATION_ERROR');
    expect(await bad({ ...fran('2026-12-12'), description: '' })).toBe('VALIDATION_ERROR');
    await call(coach).get('/wods?from=2026-01-01&to=2026-12-31').expect(400);

    const week = WodListResponseSchema.parse((await call(coach).get('/wods?from=2026-12-07&to=2026-12-13').expect(200)).body);
    expect(week.items.map((w) => w.title)).toEqual(['Cindy', 'Tabata', 'EMOM']);
  });

  it('CF-03: resultados — ranking com RX na frente, CAP no fim, empate dividido e correção do mesmo aluno', async () => {
    const first = WodDetailSchema.parse((await call(coach).post('/wods', fran('2026-11-02')).expect(201)).body);
    const put = (body: object) => call(coach).put(`/wods/${first.id}/results`, body);
    await put({ memberId: members.Ana, division: 'RX', timeSeconds: 300 }).expect(200);
    await put({ memberId: members.Bruno, division: 'RX', timeSeconds: 300 }).expect(200);
    await put({ memberId: members.Carla, division: 'RX', capped: true, reps: 80 }).expect(200);
    await put({ memberId: members.Davi, division: 'SCALED', timeSeconds: 200 }).expect(200);
    const corrected = WodDetailSchema.parse((await put({ memberId: members.Ana, division: 'RX', timeSeconds: 290 }).expect(200)).body);
    expect(corrected.resultCount).toBe(4);
    expect(corrected.results.map((r) => [r.memberName.split(' ')[0], r.score, r.rank, r.firstTime])).toEqual([
      ['Ana', '4:50', 1, true], ['Bruno', '5:00', 2, true], ['Carla', 'CAP + 80 reps', 3, true], ['Davi', '3:20', 4, true],
    ]);

    const err = async (body: object) => ApiErrorEnvelopeSchema.parse((await put(body).expect(400)).body).error.details[0]?.field;
    expect(await err({ memberId: members.Ana, division: 'RX', timeSeconds: 700 })).toBe('timeSeconds'); // acima do cap
    expect(await err({ memberId: members.Ana, division: 'RX', capped: true })).toBe('reps');
    expect(await err({ memberId: members.Ana, division: 'RX' })).toBe('timeSeconds');
    expect(await err({ memberId: 'nao-existe', division: 'RX', timeSeconds: 100 })).toBe('memberId');

    // Pontuação não muda depois de lançado
    await call(coach).put(`/wods/${first.id}`, { ...fran('2026-11-02'), scoreType: 'REPS' }).expect(409);
    await call(coach).put(`/wods/${first.id}`, { ...fran('2026-11-02'), title: 'Fran (teste)' }).expect(200);
  });

  it('CF-04: benchmark repetido — PR quando melhora, quadro dos melhores e histórico do aluno', async () => {
    const again = WodDetailSchema.parse((await call(coach).post('/wods', { ...fran('2026-12-14'), benchmarkName: ' FRAN ' }).expect(201)).body);
    franId = again.id;
    await call(coach).put(`/wods/${franId}/results`, { memberId: members.Ana, division: 'RX', timeSeconds: 270 }).expect(200); // melhorou
    await call(coach).put(`/wods/${franId}/results`, { memberId: members.Bruno, division: 'RX', timeSeconds: 320 }).expect(200); // piorou
    await call(coach).put(`/wods/${franId}/results`, { memberId: members.Davi, division: 'RX', timeSeconds: 400 }).expect(200); // 1ª vez em RX
    const d = await detail(franId);
    const by = Object.fromEntries(d.results.map((r) => [r.memberName.split(' ')[0], r]));
    expect(by.Ana).toMatchObject({ isPr: true, firstTime: false });
    expect(by.Bruno).toMatchObject({ isPr: false, firstTime: false });
    expect(by.Davi).toMatchObject({ isPr: false, firstTime: true });
    expect(d.benchmarkTimes).toBe(2);
    expect(d.benchmarkBoard.map((b) => [b.memberName.split(' ')[0], b.score, b.rank])).toEqual([
      ['Ana', '4:30', 1], ['Bruno', '5:00', 2], ['Davi', '6:40', 3], ['Carla', 'CAP + 80 reps', 4],
    ]);

    const history = MemberWodHistorySchema.parse((await call(coach).get(`/members/${members.Ana}/wod-results`).expect(200)).body);
    expect(history.benchmarks).toEqual([{ name: 'FRAN', scoreType: 'TIME', best: '4:30', bestDivision: 'RX', bestDate: '2026-12-14', times: 2 }]);
    expect(history.recent.map((r) => [r.date, r.score, r.rank, r.participants, r.isPr])).toEqual([
      ['2026-12-14', '4:30', 1, 3, true], ['2026-11-02', '4:50', 1, 4, false],
    ]);
  });

  it('CF-04b: WOD com resultado conta como treino feito na evolução do aluno', async () => {
    const progress = MemberProgressSchema.parse((await call(coach).get(`/members/${members.Ana}/progress?weeks=12`).expect(200)).body);
    // Ana não tem ficha registrada: o último treino é o WOD mais recente (data do WOD, meio-dia no fuso da academia)
    const tz = (await ctx.prisma.organization.findUniqueOrThrow({ where: { id: ctx.fixtures.orgA.id } })).timezone;
    const day = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(progress.frequency.lastSessionAt!));
    expect(day).toBe('2026-12-14');
    const counted = progress.frequency.weeks.reduce((t, w) => t + w.sessions, 0);
    const wods = await ctx.prisma.wodResult.count({ where: { memberId: members.Ana, wod: { date: { gte: new Date(`${progress.frequency.weeks[0]!.weekStart}T00:00:00.000Z`) } } } });
    expect(counted).toBe(wods);
  });

  it('CF-05: remover resultado e excluir WOD (com os resultados)', async () => {
    const d = await detail(franId);
    const davi = d.results.find((r) => r.memberId === members.Davi)!;
    const after = WodDetailSchema.parse((await call(coach).del(`/wods/${franId}/results/${davi.id}`).expect(200)).body);
    expect(after.resultCount).toBe(2);
    await call(coach).del(`/wods/${franId}`).expect(204);
    await call(coach).get(`/wods/${franId}`).expect(404);
    expect(await ctx.prisma.wodResult.count({ where: { wodId: franId } })).toBe(0);
  });

  it('CF-06: outra academia não vê; recepção não acessa; tudo na auditoria', async () => {
    const wods = WodListResponseSchema.parse((await call(coach).get('/wods?from=2026-11-01&to=2026-12-31').expect(200)).body);
    const id = wods.items[0]!.id;
    await ctx.prisma.organizationModule.create({ data: { organizationId: ctx.fixtures.orgB.id, moduleKey: 'crossfit', enabled: true } });
    await call(ownerB).get(`/wods/${id}`).expect(404);
    await call(ownerB).put(`/wods/${id}/results`, { memberId: members.Ana, division: 'RX', timeSeconds: 100 }).expect(404);
    expect(WodListResponseSchema.parse((await call(ownerB).get('/wods?from=2026-11-01&to=2026-12-31').expect(200)).body).items).toEqual([]);
    await call(ownerB).get(`/members/${members.Ana}/wod-results`).expect(400);
    await call(reception).get('/wods?from=2026-11-01&to=2026-12-31').expect(403);
    const actions = new Set((await ctx.prisma.auditLog.findMany({ where: { organizationId: ctx.fixtures.orgA.id, action: { startsWith: 'wod' } } })).map((a) => a.action));
    expect([...actions].sort()).toEqual(['wod.created', 'wod.deleted', 'wod.updated', 'wod_result.deleted', 'wod_result.saved']);
  });
});
