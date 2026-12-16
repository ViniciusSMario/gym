import {
  ApiErrorEnvelopeSchema, DEFAULT_ROLE_PERMISSIONS, MemberDetailSchema, MemberAppAccessSchema, MemberAppInviteResponseSchema, MemberAppProgressSchema,
  MemberAuthResponseSchema, MemberInviteInfoSchema, MemberTodaySchema, MemberWodSchema, ResolvedCheckinCodeSchema,
  WorkoutPlanSchema, WorkoutSessionListResponseSchema, WorkoutSessionSchema, type PermissionKey,
} from '@shapeiro/contracts';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDays } from '../src/common/utils/business-time';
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
    expect(today).toMatchObject({ lastSession: null, sessionsThisWeek: 0, wods: [] });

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
