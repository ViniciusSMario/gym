import {
  AgendaResponseSchema, ApiErrorEnvelopeSchema, ClassScheduleSchema, DEFAULT_ROLE_PERMISSIONS, OccurrenceDetailSchema, UserSchema, weekdayOf,
  type PermissionKey,
} from '@shapeiro/contracts';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDays, businessDateOf, businessDateToDateColumn } from '../src/common/utils/business-time';
import {
  createPhase0TestContext, loginAs, PHASE0_TEST_ALLOWED_ORIGIN, PHASE0_TEST_PASSWORD,
  type Phase0TestContext, removeOperationalData, teardownPhase0TestContext,
} from './helpers/phase0-test-harness';

/** Reforma — agenda de aulas: professor habilitado, choque de horário, vagas, plano e presença. */
describe('Agenda de aulas (SCH-01..SCH-07)', () => {
  let ctx: Phase0TestContext;
  let orgId: string;
  let unitId: string;
  let tz: string;
  let today: string;
  let tomorrow: string;
  const tokens: Record<string, string> = {};
  const userIds: Record<string, string> = {};
  const created = { userIds: [] as string[], roleIds: [] as string[] };
  const members: Record<string, string> = {};
  const mod: Record<string, string> = {};
  let classId: string;
  let laterId: string;

  const api = (who: string) => {
    const base = (req: request.Test) => req.set('Authorization', `Bearer ${tokens[who]}`).set('Origin', PHASE0_TEST_ALLOWED_ORIGIN).set({ 'x-unit-id': unitId });
    return {
      get: (path: string) => base(request(ctx.httpServer).get(`/api/v1${path}`)),
      post: (path: string, body: object = {}) => base(request(ctx.httpServer).post(`/api/v1${path}`)).send(body),
      put: (path: string, body: object) => base(request(ctx.httpServer).put(`/api/v1${path}`)).send(body),
      patch: (path: string, body: object) => base(request(ctx.httpServer).patch(`/api/v1${path}`)).send(body),
    };
  };
  const code = (res: request.Response) => ApiErrorEnvelopeSchema.parse(res.body).error.details?.[0]?.code;

  async function userWithRole(key: string, permissions: readonly PermissionKey[], staff?: { specialties: string[]; crefNumber: string | null }) {
    const role = await ctx.prisma.role.create({ data: { organizationId: orgId, code: `${key}_${ctx.fixtures.runId}`.toUpperCase().replace(/[^A-Z0-9_]/g, '_'), name: key, isSystem: false } });
    const perms = await ctx.prisma.permission.findMany({ where: { key: { in: [...permissions] } } });
    await ctx.prisma.rolePermission.createMany({ data: perms.map((p) => ({ organizationId: orgId, roleId: role.id, permissionId: p.id })) });
    const email = `${key.toLowerCase()}.${ctx.fixtures.runId}@agenda.test`;
    const user = await ctx.prisma.user.create({ data: {
      organizationId: orgId, roleId: role.id, email, passwordHash: await ctx.passwordService.hash(PHASE0_TEST_PASSWORD),
      fullName: `Usuário ${key}`, status: 'ACTIVE', allUnitsAccess: true,
      ...(staff ? { specialties: staff.specialties as never, crefNumber: staff.crefNumber } : {}),
    } });
    created.userIds.push(user.id); created.roleIds.push(role.id);
    userIds[key] = user.id;
    tokens[key] = (await loginAs(ctx.httpServer, { email, password: PHASE0_TEST_PASSWORD })).accessToken;
  }

  beforeAll(async () => {
    ctx = await createPhase0TestContext();
    orgId = ctx.fixtures.orgA.id;
    unitId = ctx.fixtures.orgA.unitA1Id;
    tz = (await ctx.prisma.organization.findUniqueOrThrow({ where: { id: orgId } })).timezone;
    today = businessDateOf(new Date(), tz);
    tomorrow = addDays(today, 1);
    await userWithRole('Dono', DEFAULT_ROLE_PERMISSIONS.OWNER);
    await userWithRole('Recepcao', DEFAULT_ROLE_PERMISSIONS.RECEPTIONIST);
    await userWithRole('Prof', DEFAULT_ROLE_PERMISSIONS.INSTRUCTOR, { specialties: ['CROSSFIT', 'STRENGTH'], crefNumber: '012345-G/SP' });
    await userWithRole('SemCref', DEFAULT_ROLE_PERMISSIONS.INSTRUCTOR, { specialties: ['CROSSFIT'], crefNumber: null });
    await userWithRole('Outro', DEFAULT_ROLE_PERMISSIONS.INSTRUCTOR, { specialties: ['CROSSFIT'], crefNumber: '054321-G/SP' });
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
  });

  it('SCH-01: só a gestão cria modalidade; nome repetido é recusado', async () => {
    await api('Recepcao').post('/modalities', { name: 'CrossFit', category: 'CROSSFIT' }).expect(403);
    mod.cf = (await api('Dono').post('/modalities', { name: 'CrossFit', category: 'CROSSFIT', colorHex: '#D95838' }).expect(201)).body.id;
    mod.pilates = (await api('Dono').post('/modalities', { name: 'Pilates', category: 'PILATES' }).expect(201)).body.id;
    expect(code(await api('Dono').post('/modalities', { name: 'crossfit', category: 'CROSSFIT' }).expect(409))).toBe('duplicate');
    const list = (await api('Recepcao').get('/modalities').expect(200)).body as Array<{ name: string }>;
    expect(list.map((m) => m.name)).toEqual(expect.arrayContaining(['CrossFit', 'Pilates']));
  });

  it('SCH-02: grade — professor precisa da especialidade e do CREF; mesmo professor ou sala não chocam', async () => {
    const base = { modalityId: mod.cf, instructorUserId: userIds.Prof, weekdays: [weekdayOf(tomorrow)], startTime: '07:00', durationMinutes: 60, capacity: 2, room: 'Box' };
    expect(code(await api('Dono').post('/class-schedules', { ...base, modalityId: mod.pilates }).expect(400))).toBe('no_specialty');
    expect(code(await api('Dono').post('/class-schedules', { ...base, instructorUserId: userIds.SemCref }).expect(400))).toBe('no_cref');
    await api('Recepcao').post('/class-schedules', base).expect(403);
    const created = ClassScheduleSchema.array().parse((await api('Dono').post('/class-schedules', base).expect(201)).body);
    classId = created[0]!.id;
    expect(created[0]).toMatchObject({ startTime: '07:00', capacity: 2, instructor: { name: 'Usuário Prof' }, modality: { name: 'CrossFit' } });
    expect(code(await api('Dono').post('/class-schedules', { ...base, startTime: '07:30', room: null }).expect(409))).toBe('instructor_busy');
    expect(code(await api('Dono').post('/class-schedules', { ...base, startTime: '07:30', instructorUserId: userIds.Outro, room: 'box' }).expect(409))).toBe('room_busy');
    laterId = (await api('Dono').post('/class-schedules', { ...base, startTime: '08:00' }).expect(201)).body[0].id; // encostar não é choque
  });

  it('SCH-03: reserva — vaga, plano que inclui a modalidade, repetida, lotada e janela', async () => {
    const plan = async (name: string, modalityIds: string[]) => (await api('Dono').post('/plans', { name, slug: `${name.toLowerCase().replace(/\W/g, '-')}-${ctx.fixtures.runId}`,
      billingCycle: 'MONTHLY', priceCents: 15000, enrollmentFeeCents: 0, modalityIds }).expect(201)).body.id as string;
    const cfPlan = await plan('CrossFit Agenda', [mod.cf!]);
    const pilatesPlan = await plan('Pilates Agenda', [mod.pilates!]);
    let i = 0;
    for (const [key, planId] of Object.entries({ ana: cfPlan, bruno: pilatesPlan, carla: null, dani: cfPlan, eva: cfPlan })) {
      members[key] = (await api('Recepcao').post('/members', { fullName: `${key} Agenda`, phone: `389720000${i++}` }).expect(201)).body.id;
      if (planId) await api('Recepcao').post('/subscriptions/sell', { unitId, memberId: members[key], planId, paymentMethod: 'PIX' }).expect(201);
    }
    const book = (who: string, date = tomorrow) => api('Recepcao').post('/class-bookings', { scheduleId: classId, classDate: date, memberId: members[who] });
    const ok = OccurrenceDetailSchema.parse((await book('ana').expect(201)).body);
    expect(ok).toMatchObject({ booked: 1, capacity: 2 });
    expect(code(await book('ana').expect(409))).toBe('already_booked');
    expect(code(await book('bruno').expect(409))).toBe('plan_excludes_modality');
    expect(code(await book('carla').expect(409))).toBe('no_plan');
    await book('dani').expect(201);
    expect(code(await book('eva').expect(409))).toBe('full');
    expect(code(await book('eva', addDays(tomorrow, 7)).expect(409))).toBe('too_early'); // janela de 7 dias
    expect(code(await book('eva', addDays(tomorrow, 1)).expect(400))).toBe('no_class_on_date');

    const agenda = AgendaResponseSchema.parse((await api('Prof').get(`/agenda?from=${today}&to=${addDays(today, 6)}`).expect(200)).body);
    const occ = agenda.occurrences.find((o) => o.scheduleId === classId && o.date === tomorrow)!;
    expect(occ).toMatchObject({ booked: 2, startTime: '07:00', endTime: '08:00', substitute: false, canceled: false });
  });

  it('SCH-04: cancelar a reserva libera a vaga; reservar de novo reaproveita', async () => {
    const detail = OccurrenceDetailSchema.parse((await api('Recepcao').get(`/agenda/occurrence?scheduleId=${classId}&date=${tomorrow}`).expect(200)).body);
    const ana = detail.bookings.find((b) => b.member.id === members.ana)!;
    const after = OccurrenceDetailSchema.parse((await api('Recepcao').post(`/class-bookings/${ana.id}/cancel`).expect(201)).body);
    expect(after.booked).toBe(1);
    expect(after.bookings.find((b) => b.id === ana.id)).toMatchObject({ status: 'CANCELED', lateCancel: false });
    await api('Recepcao').post('/class-bookings', { scheduleId: classId, classDate: tomorrow, memberId: members.eva }).expect(201);
    expect(code(await api('Recepcao').post(`/class-bookings/${ana.id}/cancel`).expect(409))).toBe('not_booked');
  });

  it('SCH-05: substituto precisa estar habilitado e livre; aula cancelada derruba as reservas', async () => {
    const put = (body: object) => api('Dono').put('/class-occurrences', { scheduleId: classId, classDate: tomorrow, ...body });
    expect(code(await put({ canceled: false, substituteInstructorUserId: userIds.SemCref }).expect(400))).toBe('no_cref');
    const sub = OccurrenceDetailSchema.parse((await put({ canceled: false, substituteInstructorUserId: userIds.Outro }).expect(200)).body);
    expect(sub).toMatchObject({ substitute: true, instructor: { name: 'Usuário Outro' } });
    await api('Recepcao').put('/class-occurrences', { scheduleId: classId, classDate: tomorrow, canceled: true, reason: 'Feriado' }).expect(403);
    await put({ canceled: true }).expect(400); // sem motivo
    const canceled = OccurrenceDetailSchema.parse((await put({ canceled: true, reason: 'Feriado' }).expect(200)).body);
    expect(canceled).toMatchObject({ canceled: true, cancelReason: 'Feriado', booked: 0 });
    expect(canceled.bookings.every((b) => b.status === 'CANCELED')).toBe(true);
    expect(code(await api('Recepcao').post('/class-bookings', { scheduleId: classId, classDate: tomorrow, memberId: members.ana }).expect(409))).toBe('class_canceled');
  });

  it('SCH-06: presença — só depois do início, pelo professor da aula ou por quem gerencia a agenda', async () => {
    const [todayClass] = ClassScheduleSchema.array().parse((await api('Dono').post('/class-schedules', {
      modalityId: mod.cf, instructorUserId: userIds.Prof, weekdays: [weekdayOf(today)], startTime: '00:00', durationMinutes: 15, capacity: null, room: null,
    }).expect(201)).body);
    // Reserva feita antes do início (gravada direto: a aula de 00:00 já começou quando o teste roda)
    const booking = await ctx.prisma.classBooking.create({ data: { organizationId: orgId, scheduleId: todayClass!.id, memberId: members.ana!, classDate: businessDateToDateColumn(today) } });
    await api('Outro').post(`/class-bookings/${booking.id}/attendance`, { status: 'ATTENDED' }).expect(403);
    const done = OccurrenceDetailSchema.parse((await api('Prof').post(`/class-bookings/${booking.id}/attendance`, { status: 'ATTENDED' }).expect(201)).body);
    expect(done).toMatchObject({ attended: 1, booked: 1 });
    await api('Recepcao').post(`/class-bookings/${booking.id}/attendance`, { status: 'NO_SHOW' }).expect(201);
    expect(code(await api('Recepcao').post(`/class-bookings/${booking.id}/cancel`).expect(409))).toBe('not_booked');

    const future = await ctx.prisma.classBooking.findFirstOrThrow({ where: { organizationId: orgId, scheduleId: classId, memberId: members.dani } });
    expect(code(await api('Dono').post(`/class-bookings/${future.id}/attendance`, { status: 'ATTENDED' }).expect(409))).toBe('canceled');
    const later = OccurrenceDetailSchema.parse((await api('Recepcao').post('/class-bookings', { scheduleId: laterId, classDate: tomorrow, memberId: members.eva }).expect(201)).body);
    expect(code(await api('Dono').post(`/class-bookings/${later.bookings[0]!.id}/attendance`, { status: 'ATTENDED' }).expect(409))).toBe('not_started');
  });

  it('SCH-07: equipe — especialidades e CREF no cadastro; a agenda lista quem dá aula', async () => {
    const res = await api('Dono').patch(`/users/${userIds.SemCref}`, { crefNumber: '099999-P/MG', specialties: ['CROSSFIT', 'FUNCTIONAL'] }).expect(200);
    expect(UserSchema.parse(res.body)).toMatchObject({ crefNumber: '099999-P/MG', specialties: ['CROSSFIT', 'FUNCTIONAL'] });
    await api('Dono').patch(`/users/${userIds.SemCref}`, { crefNumber: '99999' }).expect(400);
    const list = (await api('Recepcao').get('/agenda/instructors').expect(200)).body as Array<{ name: string; specialties: string[] }>;
    expect(list.map((i) => i.name)).toEqual(expect.arrayContaining(['Usuário Prof', 'Usuário SemCref', 'Usuário Outro']));
    expect(list.map((i) => i.name)).not.toContain('Usuário Recepcao');
  });
});
