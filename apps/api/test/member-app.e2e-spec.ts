import {
  buildPixCode, ChargeListResponseSchema, ChargeSchema, PixSettingsResponseSchema,
  ApiErrorEnvelopeSchema, DEFAULT_ROLE_PERMISSIONS, MemberAccountSchema, MemberClassesResponseSchema, weekdayOf, MemberDetailSchema, MemberAppAccessSchema, MemberAppInviteResponseSchema, MemberAppProgressSchema,
  MemberAuthResponseSchema, MemberInviteInfoSchema, MemberTodaySchema, MemberWodSchema, ResolvedCheckinCodeSchema,
  WorkoutPlanSchema, WorkoutSessionListResponseSchema, WorkoutSessionSchema, type PermissionKey,
} from '@shapeiro/contracts';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDays, businessDateOf, businessDateToDateColumn, businessMinutesOf } from '../src/common/utils/business-time';
import { importExerciseCatalog, readCatalog } from '../src/modules/exercises/exercise-catalog';
import {
  createPhase0TestContext, loginAs, PHASE0_TEST_ALLOWED_ORIGIN, PHASE0_TEST_PASSWORD,
  type Phase0TestContext, removeOperationalData, teardownPhase0TestContext,
} from './helpers/phase0-test-harness';

const MEMBER_COOKIE = 'shapeiro_member_refresh';
const MEMBER_PASSWORD = 'SenhaDoAluno#2026';

/** Fase 7 — app do aluno contra a API real e o PostgreSQL de teste. */
describe('App do aluno (MA-01..MA-07)', () => {
  let ctx: Phase0TestContext;
  let reception: string;
  let instructor: string;
  let ownerB: string;
  let unitId: string;
  const created = { userIds: [] as string[], roleIds: [] as string[] };
  const catalog = readCatalog().filter((e) => e.media.some((m) => m.kind === 'IMAGE')).slice(0, 2);
  const members: Record<string, string> = {};
  let memberToken = '';
  let memberCookie = '';
  let memberEmail = '';

  const staff = (token: string) => {
    const auth = (req: request.Test) => req.set('Authorization', `Bearer ${token}`).set(token === ownerB ? {} : { 'x-unit-id': unitId });
    const write = (req: request.Test) => auth(req).set('Origin', PHASE0_TEST_ALLOWED_ORIGIN);
    return {
      get: (path: string) => auth(request(ctx.httpServer).get(`/api/v1${path}`)),
      post: (path: string, body?: object) => write(request(ctx.httpServer).post(`/api/v1${path}`)).send(body ?? {}),
      put: (path: string, body: object) => write(request(ctx.httpServer).put(`/api/v1${path}`)).send(body),
      del: (path: string) => write(request(ctx.httpServer).delete(`/api/v1${path}`)),
    };
  };
  /** Chamadas do app (token do aluno), sempre com Origin do próprio front. */
  const app = (token: string) => ({
    get: (path: string) => request(ctx.httpServer).get(`/api/v1/member-app${path}`).set('Authorization', `Bearer ${token}`),
    post: (path: string, body?: object) => request(ctx.httpServer).post(`/api/v1/member-app${path}`)
      .set('Authorization', `Bearer ${token}`).set('Origin', PHASE0_TEST_ALLOWED_ORIGIN).send(body ?? {}),
    put: (path: string, body: object) => request(ctx.httpServer).put(`/api/v1/member-app${path}`)
      .set('Authorization', `Bearer ${token}`).set('Origin', PHASE0_TEST_ALLOWED_ORIGIN).send(body),
  });
  const authCall = (path: string, body?: object, cookie?: string) => {
    const req = request(ctx.httpServer).post(`/api/v1/member-app/auth${path}`).set('Origin', PHASE0_TEST_ALLOWED_ORIGIN);
    if (cookie) req.set('Cookie', `${MEMBER_COOKIE}=${cookie}`);
    return req.send(body ?? {});
  };
  const cookieOf = (res: request.Response): { value: string; raw: string } => {
    const header = ([] as string[]).concat(res.headers['set-cookie'] ?? []).find((c) => c.startsWith(`${MEMBER_COOKIE}=`)) ?? '';
    return { value: header.split(';')[0]!.slice(MEMBER_COOKIE.length + 1), raw: header };
  };
  const code = (res: request.Response) => ApiErrorEnvelopeSchema.parse(res.body).error.code;

  async function userWithRole(organizationId: string, roleCode: string, permissions: readonly PermissionKey[]) {
    const role = await ctx.prisma.role.create({ data: {
      organizationId, code: `${roleCode}_${ctx.fixtures.runId}`.toUpperCase().replace(/[^A-Z0-9_]/g, '_'), name: roleCode, isSystem: false,
    } });
    const perms = await ctx.prisma.permission.findMany({ where: { key: { in: [...permissions] } } });
    await ctx.prisma.rolePermission.createMany({ data: perms.map((p) => ({ organizationId, roleId: role.id, permissionId: p.id })) });
    const email = `${roleCode.toLowerCase()}.${ctx.fixtures.runId}@member-app.test`;
    const user = await ctx.prisma.user.create({ data: {
      organizationId, roleId: role.id, email, passwordHash: await ctx.passwordService.hash(PHASE0_TEST_PASSWORD),
      fullName: `Usuário ${roleCode}`, status: 'ACTIVE', allUnitsAccess: true,
    } });
    created.userIds.push(user.id); created.roleIds.push(role.id);
    return (await loginAs(ctx.httpServer, { email, password: PHASE0_TEST_PASSWORD })).accessToken;
  }

  async function invite(memberId: string): Promise<string> {
    const res = await staff(reception).post(`/members/${memberId}/app-access/invite`).expect(201);
    return MemberAppInviteResponseSchema.parse(res.body).token;
  }

  beforeAll(async () => {
    ctx = await createPhase0TestContext();
    unitId = ctx.fixtures.orgA.unitA1Id;
    await importExerciseCatalog(ctx.prisma, catalog);
    reception = await userWithRole(ctx.fixtures.orgA.id, 'Recepcao', DEFAULT_ROLE_PERMISSIONS.RECEPTIONIST);
    instructor = await userWithRole(ctx.fixtures.orgA.id, 'Professor', DEFAULT_ROLE_PERMISSIONS.INSTRUCTOR);
    ownerB = await userWithRole(ctx.fixtures.orgB.id, 'DonoB', DEFAULT_ROLE_PERMISSIONS.OWNER);
    const people = { ana: 'Ana Paula Souza', bruno: 'Bruno Costa Lima', carla: 'Carla Dias' };
    let i = 0;
    for (const [key, fullName] of Object.entries(people)) {
      members[key] = (await staff(reception).post('/members', { fullName, phone: `3899700000${i++}` }).expect(201)).body.id;
    }
    memberEmail = `ana.${ctx.fixtures.runId}@aluno.test`;
  });

  afterAll(async () => {
    if (!ctx) return;
    const orgIds = [ctx.fixtures.orgA.id, ctx.fixtures.orgB.id];
    const p = ctx.prisma;
    await removeOperationalData(p, orgIds);
    await p.exercise.deleteMany({ where: { source: 'CATALOG' } });
    await p.organizationModule.deleteMany({ where: { organizationId: { in: orgIds }, moduleKey: 'crossfit' } });
    await p.auditLog.deleteMany({ where: { organizationId: { in: orgIds } } });
    await p.refreshToken.deleteMany({ where: { userId: { in: created.userIds } } });
    await p.user.deleteMany({ where: { id: { in: created.userIds } } });
    await p.rolePermission.deleteMany({ where: { roleId: { in: created.roleIds } } });
    await p.role.deleteMany({ where: { id: { in: created.roleIds } } });
    await teardownPhase0TestContext(ctx);
  });

  it('MA-01: recepção libera, aluno ativa com o link (uso único) e o e-mail não repete', async () => {
    const none = MemberAppAccessSchema.parse((await staff(reception).get(`/members/${members.ana}/app-access`).expect(200)).body);
    expect(none.status).toBe('NONE');

    const first = await invite(members.ana!);
    const token = await invite(members.ana!); // o novo derruba o anterior
    expect(token).not.toBe(first);
    expect(MemberAppAccessSchema.parse((await staff(reception).get(`/members/${members.ana}/app-access`).expect(200)).body).status).toBe('INVITED');
    // O banco guarda só o hash do convite
    expect(await ctx.prisma.memberAppInvite.count({ where: { tokenHash: token } })).toBe(0);

    const info = MemberInviteInfoSchema.parse((await request(ctx.httpServer).get(`/api/v1/member-app/auth/invite?token=${token}`).expect(200)).body);
    expect(info).toMatchObject({ firstName: 'Ana' });
    await request(ctx.httpServer).get(`/api/v1/member-app/auth/invite?token=${first}`).expect(404);

    const res = await authCall('/activate', { token, email: memberEmail.toUpperCase(), password: MEMBER_PASSWORD }).expect(200);
    const auth = MemberAuthResponseSchema.parse(res.body);
    expect(auth.profile).toMatchObject({ memberId: members.ana, firstName: 'Ana', email: memberEmail, crossfitEnabled: false });
    expect(JSON.stringify(res.body)).not.toContain('refresh');
    const cookie = cookieOf(res);
    expect(cookie.raw).toMatch(/HttpOnly/i);
    expect(cookie.raw).toContain('Path=/api/v1/member-app/auth');
    memberToken = auth.accessToken;
    memberCookie = cookie.value;

    // Link usado não vale de novo
    expect(code(await authCall('/activate', { token, email: 'outro@aluno.test', password: MEMBER_PASSWORD }).expect(404))).toBe('NOT_FOUND');
    // Outro aluno não pode usar o mesmo e-mail
    const brunoToken = await invite(members.bruno!);
    expect(code(await authCall('/activate', { token: brunoToken, email: memberEmail, password: MEMBER_PASSWORD }).expect(409))).toBe('CONFLICT');
    // Senha curta é recusada
    await authCall('/activate', { token: brunoToken, email: `bruno.${ctx.fixtures.runId}@aluno.test`, password: '123' }).expect(400);

    const active = MemberAppAccessSchema.parse((await staff(reception).get(`/members/${members.ana}/app-access`).expect(200)).body);
    expect(active).toMatchObject({ status: 'ACTIVE', email: memberEmail });
    // A outra academia não vê nem libera alunos daqui
    await staff(ownerB).get(`/members/${members.ana}/app-access`).expect(404);
    await staff(ownerB).post(`/members/${members.ana}/app-access/invite`).expect(404);
  });

  it('MA-02: token do aluno não entra na API da equipe, e vice-versa; login não revela se o e-mail existe', async () => {
    expect(code(await staff(memberToken).get('/members').expect(401))).toBe('TOKEN_INVALID');
    expect(code(await app(reception).get('/me').expect(401))).toBe('TOKEN_INVALID');
    await request(ctx.httpServer).get('/api/v1/member-app/me').expect(401);
    await app(memberToken).get('/me').expect(200);

    const wrong = await authCall('/login', { email: memberEmail, password: 'senha-errada' }).expect(401);
    const unknown = await authCall('/login', { email: `ninguem.${ctx.fixtures.runId}@aluno.test`, password: 'senha-errada' }).expect(401);
    expect(code(wrong)).toBe('INVALID_CREDENTIALS');
    expect(unknown.body.error.message).toBe(wrong.body.error.message);

    const ok = MemberAuthResponseSchema.parse((await authCall('/login', { email: `  ${memberEmail.toUpperCase()} `, password: MEMBER_PASSWORD }).expect(200)).body);
    expect(ok.profile.memberId).toBe(members.ana);
  });

  it('MA-03: renovação troca o cookie; reusar o antigo derruba a sessão inteira', async () => {
    const res = await authCall('/refresh', undefined, memberCookie).expect(200);
    const next = cookieOf(res).value;
    expect(next).toBeTruthy();
    expect(next).not.toBe(memberCookie);
    const renewed = MemberAuthResponseSchema.parse(res.body).accessToken;
    await app(renewed).get('/me').expect(200);

    // Reuso do cookie já trocado: 401 e a família cai (o novo também para de valer)
    expect(code(await authCall('/refresh', undefined, memberCookie).expect(401))).toBe('TOKEN_REVOKED');
    await authCall('/refresh', undefined, next).expect(401);
    expect(code(await app(renewed).get('/me').expect(401))).toBe('TOKEN_REVOKED');

    // Página de outro site não renova
    await request(ctx.httpServer).post('/api/v1/member-app/auth/refresh').set('Sec-Fetch-Site', 'cross-site')
      .set('Cookie', `${MEMBER_COOKIE}=${next}`).expect(403);

    // Entra de novo e sai: o token deixa de valer na hora
    const login = await authCall('/login', { email: memberEmail, password: MEMBER_PASSWORD }).expect(200);
    const temp = MemberAuthResponseSchema.parse(login.body).accessToken;
    await authCall('/logout', undefined, cookieOf(login).value).expect(204);
    await app(temp).get('/me').expect(401);

    const fresh = await authCall('/login', { email: memberEmail, password: MEMBER_PASSWORD }).expect(200);
    memberToken = MemberAuthResponseSchema.parse(fresh.body).accessToken;
    memberCookie = cookieOf(fresh).value;
  });

  it('MA-04: treino do dia, registro pelo próprio aluno e próximo treino sugerido', async () => {
    const ex = (await ctx.prisma.exercise.findMany({ where: { source: 'CATALOG' }, orderBy: { name: 'asc' } })).map((e) => e.id);
    const body = {
      name: 'Hipertrofia A/B', goal: 'HYPERTROPHY', level: 'BEGINNER', memberId: members.ana,
      days: [
        { label: 'A', name: 'Superiores', items: [{ exerciseId: ex[0]!, sets: 3, reps: '10', loadKg: 20, restSeconds: 60 }] },
        { label: 'B', name: 'Inferiores', items: [{ exerciseId: ex[1]!, sets: 3, reps: '12', loadKg: 40, restSeconds: 90 }] },
      ],
    };
    const plan = WorkoutPlanSchema.parse((await staff(instructor).post('/workout-plans', body).expect(201)).body);
    const other = WorkoutPlanSchema.parse((await staff(instructor).post('/workout-plans', { ...body, memberId: members.bruno }).expect(201)).body);

    let today = MemberTodaySchema.parse((await app(memberToken).get('/today').expect(200)).body);
    expect(today.plan?.id).toBe(plan.id);
    expect(today.suggestedDayId).toBe(plan.days[0]!.id);
    expect(today.exercises.map((e) => e.id).sort()).toEqual([ex[0], ex[1]].sort());
    expect(today.exercises[0]!.media.length).toBeGreaterThan(0);
    expect(today).toMatchObject({ lastSession: null, sessionsThisWeek: 0, wods: [], history: [], trainedDates: [], nextClass: null, dueCharge: null });

    const itemA = plan.days[0]!.items[0]!.id;
    const logged = WorkoutSessionSchema.parse((await app(memberToken).post('/workout-sessions', {
      planId: plan.id, dayId: plan.days[0]!.id, perceivedEffort: 7,
      sets: [{ itemId: itemA, setNumber: 1, reps: 10, loadKg: 20 }, { itemId: itemA, setNumber: 2, reps: 9, loadKg: 22.5 }],
    }).expect(201)).body);
    expect(logged).toMatchObject({ selfRecorded: true, recordedByName: null, memberId: members.ana });

    today = MemberTodaySchema.parse((await app(memberToken).get('/today').expect(200)).body);
    expect(today.suggestedDayId).toBe(plan.days[1]!.id);
    expect(today.sessionsThisWeek).toBe(1);
    expect(today.lastSession?.id).toBe(logged.id);
    expect(today.trainedDates).toEqual([today.today]);
    // Última vez e maior carga, só do exercício já feito
    expect(today.history).toEqual([{
      exerciseId: ex[0], lastPerformedAt: logged.performedAt, bestLoadKg: 22.5,
      lastSets: [{ setNumber: 1, reps: 10, loadKg: 20 }, { setNumber: 2, reps: 9, loadKg: 22.5 }],
    }]);

    // Ficha de outro aluno: como se não existisse
    await app(memberToken).post('/workout-sessions', {
      planId: other.id, dayId: other.days[0]!.id, sets: [{ itemId: other.days[0]!.items[0]!.id, setNumber: 1, reps: 10 }],
    }).expect(404);

    // A equipe vê que foi o próprio aluno
    const list = WorkoutSessionListResponseSchema.parse((await staff(instructor).get(`/workout-sessions?memberId=${members.ana}`).expect(200)).body);
    expect(list.items[0]).toMatchObject({ id: logged.id, selfRecorded: true });
  });

  it('MA-05: evolução do próprio aluno, com avaliação e sem CrossFit desligado', async () => {
    const res = MemberAppProgressSchema.parse((await app(memberToken).get('/progress').expect(200)).body);
    expect(res.progress.memberId).toBe(members.ana);
    expect(res.progress.frequency.sessionsLast30).toBe(1);
    expect(res.assessment).toBeNull();
    expect(res.wods).toBeNull();
  });

  it('MA-05b: o aluno escolhe a aparência do manequim; só opções da lista; a equipe vê a escolha', async () => {
    const before = MemberAppProgressSchema.parse((await app(memberToken).get('/progress').expect(200)).body);
    expect(before.body).toEqual({ look: null, entries: [] });
    const look = { skin: 'MEDIUM', outfit: 'TANK_SHORTS', top: 'LILAC', bottom: 'BLACK' };
    const bad = ApiErrorEnvelopeSchema.parse((await app(memberToken).put('/mannequin-look', { ...look, skin: 'VERDE' }).expect(400)).body);
    expect(bad.error.code).toBe('VALIDATION_ERROR');
    await app(memberToken).put('/mannequin-look', { ...look, extra: true }).expect(400);
    expect((await app(memberToken).put('/mannequin-look', look).expect(200)).body).toEqual(look);
    expect(MemberAppProgressSchema.parse((await app(memberToken).get('/progress').expect(200)).body).body.look).toEqual(look);
    const detail = MemberDetailSchema.parse((await staff(reception).get(`/members/${members.ana}`).expect(200)).body);
    expect(detail.mannequinLook).toEqual(look);
    await request(ctx.httpServer).put('/api/v1/member-app/mannequin-look').set('Origin', PHASE0_TEST_ALLOWED_ORIGIN).send(look).expect(401);
  });

  it('MA-06: WOD — ranking com nome curto dos outros, resultado só do próprio aluno e dentro do prazo', async () => {
    expect(code(await app(memberToken).get('/wods?from=2026-12-01&to=2026-12-31').expect(403))).toBe('MODULE_DISABLED');
    await ctx.prisma.organizationModule.create({ data: { organizationId: ctx.fixtures.orgA.id, moduleKey: 'crossfit', enabled: true } });

    const { today } = MemberTodaySchema.parse((await app(memberToken).get('/today').expect(200)).body);
    const wod = { title: 'Fran', type: 'FOR_TIME', scoreType: 'TIME', timeCapSeconds: 600, description: '21-15-9 Thruster e Pull-up' };
    const current = (await staff(instructor).post('/wods', { ...wod, date: today }).expect(201)).body.id as string;
    const old = (await staff(instructor).post('/wods', { ...wod, date: addDays(today, -8) }).expect(201)).body.id as string;
    await staff(instructor).put(`/wods/${current}/results`, { memberId: members.bruno, division: 'RX', timeSeconds: 290, notes: 'Joelho doendo' }).expect(200);

    let view = MemberWodSchema.parse((await app(memberToken).get(`/wods/${current}`).expect(200)).body);
    expect(view).toMatchObject({ canSubmit: true, myResultId: null });
    expect(view.results[0]).toMatchObject({ memberName: 'Bruno L.', notes: null });

    // Mesmo mandando outro aluno no corpo, o resultado é do dono do token
    view = MemberWodSchema.parse((await app(memberToken).put(`/wods/${current}/result`,
      { memberId: members.carla, division: 'SCALED', timeSeconds: 330, notes: 'Primeira Fran' }).expect(200)).body);
    const mine = view.results.find((r) => r.memberId === members.ana);
    expect(mine).toMatchObject({ memberName: 'Ana Paula Souza', score: '5:30', notes: 'Primeira Fran' });
    expect(view.myResultId).toBe(mine!.id);
    expect(view.results.some((r) => r.memberId === members.carla)).toBe(false);
    expect((await ctx.prisma.wodResult.findUnique({ where: { id: mine!.id } }))?.selfRecorded).toBe(true);

    await app(memberToken).put(`/wods/${current}/result`, { division: 'RX' }).expect(400); // sem tempo
    const late = await app(memberToken).put(`/wods/${old}/result`, { division: 'RX', timeSeconds: 300 }).expect(400);
    expect(late.body.error.message).toContain('7 dias');
    expect(MemberWodSchema.parse((await app(memberToken).get(`/wods/${old}`).expect(200)).body).canSubmit).toBe(false);

    const t = MemberTodaySchema.parse((await app(memberToken).get('/today').expect(200)).body);
    expect(t.wods.map((w) => [w.id, w.myScore])).toEqual([[current, '5:30']]);
    expect(MemberAppProgressSchema.parse((await app(memberToken).get('/progress').expect(200)).body).wods?.recent[0]?.wodId).toBe(current);
  });

  it('MA-06b: o app obedece os módulos — sem musculação some a ficha; app desligado ninguém entra', async () => {
    const orgId = ctx.fixtures.orgA.id;
    const toggle = (moduleKey: 'workouts' | 'portals', enabled: boolean) => ctx.prisma.organizationModule.update({
      where: { organizationId_moduleKey: { organizationId: orgId, moduleKey } }, data: { enabled } });
    await toggle('workouts', false);
    try {
      expect((await app(memberToken).get('/me').expect(200)).body).toMatchObject({ workoutsEnabled: false, assessmentsEnabled: true });
      expect((await app(memberToken).get('/today').expect(200)).body.plan).toBeNull();
      expect(code(await app(memberToken).get('/workout-sessions').expect(403))).toBe('MODULE_DISABLED');
    } finally { await toggle('workouts', true); }

    await toggle('portals', false);
    try {
      expect(code(await app(memberToken).get('/me').expect(403))).toBe('MODULE_DISABLED');
    } finally { await toggle('portals', true); }
    await app(memberToken).get('/me').expect(200);
  });

  it('MA-11: academia que exige check-in — a ficha aparece, mas o treino só registra depois da entrada do dia', async () => {
    const organizationId = ctx.fixtures.orgA.id;
    const today = async () => MemberTodaySchema.parse((await app(memberToken).get('/today').expect(200)).body);
    const status = async () => (await app(memberToken).get('/checkin-status').expect(200)).body as unknown;
    const { plan, checkIn } = await today();
    expect(checkIn).toEqual({ requiredForWorkout: false, checkedInAt: null }); // desligada de fábrica
    const day = plan!.days[0]!;
    const log = () => app(memberToken).post('/workout-sessions', { planId: plan!.id, dayId: day.id, sets: [{ itemId: day.items[0]!.id, setNumber: 1, reps: 10, loadKg: 20 }] });
    await log().expect(201);

    const rule = (workoutRequiresCheckIn: boolean) => ctx.prisma.businessRuleSettings.findFirst({ where: { organizationId, unitId: null } }).then((row) => {
      const settings = { ...(row?.settings as object | undefined), workoutRequiresCheckIn };
      return row ? ctx.prisma.businessRuleSettings.update({ where: { id: row.id }, data: { settings } })
        : ctx.prisma.businessRuleSettings.create({ data: { organizationId, unitId: null, settings } });
    });
    const entry = (memberId: string, action: string, createdAt: Date) => ctx.prisma.auditLog.create({
      data: { organizationId, action, resourceType: 'member', resourceId: memberId, createdAt } });
    await rule(true);
    try {
      expect((await today()).plan?.id).toBe(plan!.id); // ver a ficha nunca depende da entrada
      const refused = await log().expect(409);
      expect(ApiErrorEnvelopeSchema.parse(refused.body).error.details?.[0]?.code).toBe('check_in_required');
      // Entrada de outro aluno, negada ou de dias atrás não serve
      await entry(members.bruno!, 'access.check_in', new Date());
      await entry(members.ana!, 'access.denied', new Date());
      await entry(members.ana!, 'access.check_in', new Date(Date.now() - 30 * 3_600_000));
      expect(await status()).toEqual({ requiredForWorkout: true, checkedInAt: null });
      await log().expect(409);

      // A equipe registra sempre
      await staff(instructor).post('/workout-sessions', { planId: plan!.id, dayId: day.id, sets: [{ itemId: day.items[0]!.id, setNumber: 1, reps: 10 }] }).expect(201);

      // Entrou há pouco (vale inclusive na virada do dia): libera
      const at = new Date(Date.now() - 60_000);
      await entry(members.ana!, 'access.manual_override', at);
      expect(await status()).toEqual({ requiredForWorkout: true, checkedInAt: at.toISOString() });
      await log().expect(201);
    } finally {
      await rule(false);
      await ctx.prisma.auditLog.deleteMany({ where: { organizationId, action: { startsWith: 'access.' } } });
    }
    await request(ctx.httpServer).get('/api/v1/member-app/checkin-status').expect(401);
  });

  it('MA-12: o limite de chamadas conta por aluno, não pelo Wi-Fi da academia', async () => {
    // O QR aceita 30 por minuto: a Carla estoura o dela e o da Ana, no mesmo IP, continua funcionando
    const carla = await authCall('/activate', { token: await invite(members.carla!), email: `carla.${ctx.fixtures.runId}@aluno.test`, password: MEMBER_PASSWORD }).expect(200);
    const carlaToken = MemberAuthResponseSchema.parse(carla.body).accessToken;
    const statuses = [];
    for (let i = 0; i < 31; i++) statuses.push((await app(carlaToken).get('/checkin-code')).status);
    expect(statuses.slice(0, 30).every((s) => s === 200)).toBe(true);
    expect(statuses.at(-1)).toBe(429);
    await app(memberToken).get('/checkin-code').expect(200);
  });

  describe('aulas e conta', () => {
    const detail = (res: request.Response) => ApiErrorEnvelopeSchema.parse(res.body).error.details?.[0]?.code;
    let owner: string;
    let brunoApp: string;
    let tomorrow: string;
    let today: string;
    let yoga: string;
    let late: string;
    let clash: string;
    let open: string;
    let timezone: string;

    beforeAll(async () => {
      const organizationId = ctx.fixtures.orgA.id;
      owner = await userWithRole(organizationId, 'DonoA', DEFAULT_ROLE_PERMISSIONS.OWNER);
      const instructorUserId = created.userIds.at(-1)!;
      timezone = (await ctx.prisma.organization.findUniqueOrThrow({ where: { id: organizationId } })).timezone;
      today = businessDateOf(new Date(), timezone);
      tomorrow = addDays(today, 1);
      const modality = async (name: string, extra = {}) =>
        (await staff(owner).post('/modalities', { name: `${name} ${ctx.fixtures.runId}`, category: 'PILATES', ...extra }).expect(201)).body.id as string;
      const [yogaMod, danceMod, openMod] = [await modality('Yoga'), await modality('Dança'), await modality('Livre', { requiresBooking: false })];
      const grade = async (modalityId: string, date: string, startMinute: number, capacity: number | null) => (await ctx.prisma.classSchedule.create({ data: {
        organizationId, modalityId, instructorUserId, weekday: weekdayOf(date), startMinute, durationMinutes: 60, capacity, validFrom: businessDateToDateColumn(today),
      } })).id;
      yoga = await grade(yogaMod, tomorrow, 7 * 60, 1);
      clash = await grade(yogaMod, tomorrow, 7 * 60 + 30, 5);
      late = await grade(danceMod, tomorrow, 20 * 60, 5);
      open = await grade(openMod, tomorrow, 12 * 60, null);
      const plan = (await staff(owner).post('/plans', { name: 'Yoga mensal', slug: `yoga-${ctx.fixtures.runId}`, billingCycle: 'MONTHLY',
        priceCents: 12_000, enrollmentFeeCents: 0, modalityIds: [yogaMod, openMod] }).expect(201)).body.id as string;
      for (const memberId of [members.ana, members.bruno]) {
        await staff(reception).post('/subscriptions/sell', { unitId, memberId, planId: plan, paymentMethod: 'PIX' }).expect(201);
      }
      const brunoAuth = await authCall('/activate', { token: await invite(members.bruno!), email: `bruno.${ctx.fixtures.runId}@aluno.test`, password: MEMBER_PASSWORD }).expect(200);
      brunoApp = MemberAuthResponseSchema.parse(brunoAuth.body).accessToken;
    });

    const classes = async (token: string) => MemberClassesResponseSchema.parse((await app(token).get('/classes').expect(200)).body);
    const one = async (token: string, scheduleId: string) => (await classes(token)).classes.find((c) => c.scheduleId === scheduleId && c.date === tomorrow)!;
    const book = (token: string, scheduleId: string, classDate = tomorrow) => app(token).post('/class-bookings', { scheduleId, classDate });

    it('MA-08: o aluno vê as aulas, reserva com as regras da recepção e nunca vê quem mais reservou', async () => {
      expect(await one(memberToken, yoga)).toMatchObject({ spotsLeft: 1, booking: null, problem: null, canCancel: false, requiresBooking: true });
      expect(await one(memberToken, late)).toMatchObject({ problem: 'PLAN_EXCLUDES_MODALITY' });
      expect(await one(memberToken, open)).toMatchObject({ requiresBooking: false, spotsLeft: null });

      const res = await book(memberToken, yoga).expect(201);
      expect(JSON.stringify(res.body)).not.toContain('Bruno');
      const mine = await one(memberToken, yoga);
      expect(mine).toMatchObject({ spotsLeft: 0, booking: { status: 'BOOKED' }, canCancel: true, lateCancel: false, problem: 'ALREADY_BOOKED' });
      expect(await one(memberToken, clash)).toMatchObject({ problem: 'TIME_CLASH' });
      expect(MemberTodaySchema.parse((await app(memberToken).get('/today').expect(200)).body).nextClass).toMatchObject({ scheduleId: yoga, date: tomorrow });

      // Turma cheia para o Bruno, sem revelar a reserva da Ana
      const seen = await one(brunoApp, yoga);
      expect(seen).toMatchObject({ spotsLeft: 0, booking: null, problem: 'FULL', canCancel: false });
      expect(JSON.stringify(await classes(brunoApp))).not.toContain('Ana Paula');

      expect(detail(await book(memberToken, yoga).expect(409))).toBe('already_booked');
      expect(detail(await book(brunoApp, yoga).expect(409))).toBe('full');
      expect(detail(await book(memberToken, clash).expect(409))).toBe('time_clash');
      const excluded = await book(memberToken, late).expect(409);
      expect(detail(excluded)).toBe('plan_excludes_modality');
      expect(excluded.body.error.message).toBe('Seu plano não inclui esta modalidade.');
      expect(detail(await book(memberToken, open).expect(409))).toBe('no_booking_needed');
      expect(detail(await book(memberToken, yoga, addDays(tomorrow, 14)).expect(409))).toBe('too_early');
      // Não dá para reservar em nome de outro aluno
      await app(memberToken).post('/class-bookings', { scheduleId: yoga, classDate: tomorrow, memberId: members.bruno }).expect(400);

      // Só o dono cancela; a vaga volta e o outro consegue
      await app(brunoApp).post(`/class-bookings/${mine.booking!.id}/cancel`).expect(404);
      await app(memberToken).post(`/class-bookings/${mine.booking!.id}/cancel`).expect(201);
      expect(await one(memberToken, yoga)).toMatchObject({ booking: null, spotsLeft: 1, problem: null });
      await book(brunoApp, yoga).expect(201);
      expect(await ctx.prisma.auditLog.count({ where: { organizationId: ctx.fixtures.orgA.id, action: 'class_booking.created', actorUserId: null } })).toBe(2);
    });

    it('MA-08b: disputa pela última vaga — só um entra; aula que já começou não aceita o aluno', async () => {
      const booking = (await one(brunoApp, yoga)).booking!;
      await app(brunoApp).post(`/class-bookings/${booking.id}/cancel`).expect(201);
      const results = await Promise.all([book(memberToken, yoga), book(brunoApp, yoga)]);
      expect(results.map((r) => r.status).sort()).toEqual([201, 409]);

      const source = await ctx.prisma.classSchedule.findUniqueOrThrow({ where: { id: yoga } });
      const started = await ctx.prisma.classSchedule.create({ data: { organizationId: source.organizationId, modalityId: source.modalityId,
        instructorUserId: source.instructorUserId, weekday: weekdayOf(today), startMinute: Math.max(0, businessMinutesOf(new Date(), timezone) - 5), durationMinutes: 60, capacity: 9, validFrom: source.validFrom } });
      const res = await book(memberToken, started.id, today).expect(409);
      expect(detail(res)).toBe('class_over');
      // A recepção ainda encaixa com a aula em andamento
      const desk = await staff(reception).post('/class-bookings', { scheduleId: started.id, classDate: today, memberId: members.ana }).expect(201);
      const id = desk.body.bookings[0].id as string;
      expect(detail(await app(memberToken).post(`/class-bookings/${id}/cancel`).expect(409))).toBe('class_started');
    });

    it('MA-08c: agenda desligada some do app', async () => {
      const where = { organizationId_moduleKey: { organizationId: ctx.fixtures.orgA.id, moduleKey: 'schedule' } };
      await ctx.prisma.organizationModule.update({ where, data: { enabled: false } });
      try {
        expect(code(await app(memberToken).get('/classes').expect(403))).toBe('MODULE_DISABLED');
        expect((await app(memberToken).get('/me').expect(200)).body.scheduleEnabled).toBe(false);
        expect((await app(memberToken).get('/today').expect(200)).body.nextClass).toBeNull();
      } finally { await ctx.prisma.organizationModule.update({ where, data: { enabled: true } }); }
    });

    it('MA-09: conta mostra o plano e só as mensalidades do próprio aluno; vencida vira aviso no início', async () => {
      const account = async (token: string) => MemberAccountSchema.parse((await app(token).get('/account').expect(200)).body);
      const before = await account(memberToken);
      expect(before.plan).toMatchObject({ name: 'Yoga mensal', priceCents: 12_000, situation: 'OK', autoRenew: true });
      expect(before.plan!.modalities).toHaveLength(2);
      expect([...before.open, ...before.paid].filter((c) => c.kind === 'MEMBERSHIP')).toHaveLength(1);

      const base = { organizationId: ctx.fixtures.orgA.id, unitId, kind: 'OTHER' as const, status: 'OPEN' as const };
      await ctx.prisma.charge.create({ data: { ...base, memberId: members.ana!, description: 'Camiseta', amountCents: 5_000, dueDate: businessDateToDateColumn(addDays(today, -4)) } });
      await ctx.prisma.charge.create({ data: { ...base, memberId: members.bruno!, description: 'Segredo do Bruno', amountCents: 777, dueDate: businessDateToDateColumn(today) } });
      const after = await account(memberToken);
      expect(after.open[0]).toMatchObject({ description: 'Camiseta', displayStatus: 'OVERDUE', daysLate: 4 });
      expect(after.plan!.situation).toBe('OVERDUE');
      expect(JSON.stringify(after)).not.toContain('Segredo');
      const due = MemberTodaySchema.parse((await app(memberToken).get('/today').expect(200)).body).dueCharge;
      // A mensalidade que vence hoje não entra na soma do que já venceu
      expect(due).toEqual({ overdue: true, count: 1, totalCents: 5_000, dueDate: addDays(today, -4) });
      await request(ctx.httpServer).get('/api/v1/member-app/account').expect(401);
    });

    it('MA-13: Pix no app — chave só do dono, código com o valor, "já paguei" avisa sem dar baixa nem liberar a entrada', async () => {
      const organizationId = ctx.fixtures.orgA.id;
      const account = async (token: string) => MemberAccountSchema.parse((await app(token).get('/account').expect(200)).body);
      const row = { organizationId, unitId, kind: 'OTHER' as const, status: 'OPEN' as const, amountCents: 15_990, dueDate: businessDateToDateColumn(addDays(today, 5)) };
      const mine = (await ctx.prisma.charge.create({ data: { ...row, memberId: members.ana!, description: 'Mensalidade Pix' } })).id;
      const his = (await ctx.prisma.charge.create({ data: { ...row, memberId: members.bruno!, description: 'Do Bruno' } })).id;

      // Sem chave cadastrada, nada muda no app
      const off = await account(memberToken);
      expect(off.pixReceiverName).toBeNull();
      expect(off.open.every((c) => c.pixCode === null)).toBe(true);
      await app(memberToken).post(`/charges/${mine}/pix-notice`).expect(409);

      // A chave decide para onde vai o dinheiro: recepção não lê nem troca
      const settings = { keyType: 'PHONE', key: '(11) 91234-5678', receiverName: 'Academia São Teste', city: 'São Paulo' };
      await staff(reception).get('/organization/pix').expect(403);
      await staff(reception).put('/organization/pix', settings).expect(403);
      expect(detail(await staff(owner).put('/organization/pix', { ...settings, keyType: 'CPF' }).expect(400))).toBeTruthy();
      const saved = PixSettingsResponseSchema.parse((await staff(owner).put('/organization/pix', settings).expect(200)).body);
      expect(saved.pix).toMatchObject({ key: '+5511912345678', receiverName: 'Academia São Teste' });
      const log = await ctx.prisma.auditLog.findFirstOrThrow({ where: { organizationId, action: 'organization.pix_updated' } });
      expect(JSON.stringify(log.metadata)).not.toContain('912345678');
      expect(PixSettingsResponseSchema.parse((await staff(ownerB).get('/organization/pix').expect(200)).body).pix).toBeNull();

      const on = await account(memberToken);
      const charge = on.open.find((c) => c.id === mine)!;
      expect(on.pixReceiverName).toBe('Academia São Teste');
      expect(charge.pixCode).toBe(buildPixCode({ key: '+5511912345678', receiverName: 'Academia São Teste', city: 'São Paulo', amountCents: 15_990, reference: mine }));
      expect(charge.pixCode).toContain('5406159.90');
      expect(charge.pixCode).toContain(mine);

      // "Já paguei" só vale para a própria cobrança, uma vez, e não mexe na situação dela
      await app(memberToken).post(`/charges/${his}/pix-notice`).expect(404);
      const noticed = MemberAccountSchema.parse((await app(memberToken).post(`/charges/${mine}/pix-notice`).expect(200)).body).open.find((c) => c.id === mine)!;
      expect(noticed.pixNoticeAt).not.toBeNull();
      const again = MemberAccountSchema.parse((await app(memberToken).post(`/charges/${mine}/pix-notice`).expect(200)).body).open.find((c) => c.id === mine)!;
      expect(again.pixNoticeAt).toBe(noticed.pixNoticeAt);
      expect(await ctx.prisma.auditLog.count({ where: { organizationId, action: 'finance.pix_notice', resourceId: mine } })).toBe(1);
      expect((await ctx.prisma.charge.findUniqueOrThrow({ where: { id: mine } })).status).toBe('OPEN');

      // Recepção: acha o aviso, tira quando não caiu e recebe quando caiu
      const warned = async () => ChargeListResponseSchema.parse((await staff(reception).get('/charges?status=pix').expect(200)).body).items;
      expect((await warned()).map((c) => c.id)).toEqual([mine]);
      await staff(ownerB).post(`/charges/${mine}/pix-notice/dismiss`).expect(404);
      expect(ChargeSchema.parse((await staff(reception).post(`/charges/${mine}/pix-notice/dismiss`).expect(200)).body).pixNoticeAt).toBeNull();
      expect(await warned()).toHaveLength(0);
      expect((await account(memberToken)).open.find((c) => c.id === mine)!.pixNoticeAt).toBeNull();
      await app(memberToken).post(`/charges/${mine}/pix-notice`).expect(200);
      const paid = ChargeSchema.parse((await staff(reception).post(`/charges/${mine}/payments`, { method: 'PIX' }).expect(201)).body);
      expect(paid).toMatchObject({ status: 'PAID', pixNoticeAt: null });
      expect(await warned()).toHaveLength(0);
      expect((await account(memberToken)).paid.find((c) => c.id === mine)).toMatchObject({ method: 'PIX', pixCode: null });

      // Estorno: volta a ficar em aberto, sem o aviso antigo
      expect(ChargeSchema.parse((await staff(owner).post(`/payments/${paid.payment!.id}/refund`, { reason: 'Pix devolvido' }).expect(201)).body)).toMatchObject({ status: 'OPEN', pixNoticeAt: null });
      expect(PixSettingsResponseSchema.parse((await staff(owner).del('/organization/pix').expect(200)).body).pix).toBeNull();
      expect((await account(memberToken)).pixReceiverName).toBeNull();
    });

    it('MA-10: trocar a senha exige a atual e derruba os outros aparelhos', async () => {
      const email = `bruno.${ctx.fixtures.runId}@aluno.test`;
      const other = await authCall('/login', { email, password: MEMBER_PASSWORD }).expect(200);
      const next = 'OutraSenha#2026';
      expect(detail(await app(brunoApp).post('/password', { currentPassword: 'errada', newPassword: next }).expect(400))).toBe('wrong_password');
      await app(brunoApp).post('/password', { currentPassword: MEMBER_PASSWORD, newPassword: 'curta' }).expect(400);
      await app(brunoApp).post('/password', { currentPassword: MEMBER_PASSWORD, newPassword: next }).expect(204);
      await app(brunoApp).get('/me').expect(200);
      await app(MemberAuthResponseSchema.parse(other.body).accessToken).get('/me').expect(401);
      await authCall('/login', { email, password: MEMBER_PASSWORD }).expect(401);
      await authCall('/login', { email, password: next }).expect(200);
    });
  });

  it('MA-07: QR de check-in vale só na academia do aluno; tirar o acesso derruba a sessão', async () => {
    const { code: qr } = (await app(memberToken).get('/checkin-code').expect(200)).body as { code: string };
    const resolved = ResolvedCheckinCodeSchema.parse((await staff(reception).post('/access/check-in-code', { code: qr }).expect(200)).body);
    expect(resolved.memberId).toBe(members.ana);
    await staff(reception).post('/access/check-in', { memberId: resolved.memberId }).expect(200);

    const tampered = qr.replace(members.ana!, members.bruno!);
    await staff(reception).post('/access/check-in-code', { code: tampered }).expect(400);
    await staff(ownerB).post('/access/check-in-code', { code: qr }).expect(400);
    await app(memberToken).get('/checkin-code').set('Authorization', `Bearer ${reception}`).expect(401);

    const revoked = MemberAppAccessSchema.parse((await staff(reception).del(`/members/${members.ana}/app-access`).expect(200)).body);
    expect(revoked.status).toBe('NONE');
    expect(code(await app(memberToken).get('/me').expect(401))).toBe('TOKEN_REVOKED');
    await authCall('/refresh', undefined, memberCookie).expect(401);
    await authCall('/login', { email: memberEmail, password: MEMBER_PASSWORD }).expect(401);
    expect(await ctx.prisma.auditLog.count({ where: { organizationId: ctx.fixtures.orgA.id, action: { startsWith: 'member_app.' } } })).toBeGreaterThanOrEqual(4);
  });
});
