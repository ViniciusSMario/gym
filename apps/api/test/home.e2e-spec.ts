import { DEFAULT_ROLE_PERMISSIONS, HomeSummarySchema, MemberDetailSchema, type PermissionKey } from '@shapeiro/contracts';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { businessDateOf } from '../src/common/utils/business-time';
import {
  createPhase0TestContext, loginAs, PHASE0_TEST_ALLOWED_ORIGIN, PHASE0_TEST_PASSWORD,
  type Phase0TestContext, removeOperationalData, teardownPhase0TestContext,
} from './helpers/phase0-test-harness';

/** Reforma — início por função: cada perfil recebe só os blocos que pode ver, com números reais. */
describe('Início da equipe (HOME-01..HOME-05)', () => {
  let ctx: Phase0TestContext;
  let owner: string;
  let reception: string;
  let instructor: string;
  let nobody: string;
  let unitId: string;
  let orgTz: string;
  const created = { userIds: [] as string[], roleIds: [] as string[] };
  const members: Record<string, string> = {};

  const api = (token: string) => {
    const base = (req: request.Test) => req.set('Authorization', `Bearer ${token}`).set('Origin', PHASE0_TEST_ALLOWED_ORIGIN).set({ 'x-unit-id': unitId });
    return {
      get: (path: string) => base(request(ctx.httpServer).get(`/api/v1${path}`)),
      post: (path: string, body: object = {}) => base(request(ctx.httpServer).post(`/api/v1${path}`)).send(body),
    };
  };
  const home = async (token: string) => HomeSummarySchema.parse((await api(token).get('/home').expect(200)).body);

  async function userWithRole(code: string, permissions: readonly PermissionKey[]) {
    const organizationId = ctx.fixtures.orgA.id;
    const role = await ctx.prisma.role.create({ data: { organizationId, code: `${code}_${ctx.fixtures.runId}`.toUpperCase().replace(/[^A-Z0-9_]/g, '_'), name: code, isSystem: false } });
    const perms = await ctx.prisma.permission.findMany({ where: { key: { in: [...permissions] } } });
    if (perms.length) await ctx.prisma.rolePermission.createMany({ data: perms.map((p) => ({ organizationId, roleId: role.id, permissionId: p.id })) });
    const email = `${code.toLowerCase()}.${ctx.fixtures.runId}@home.test`;
    const user = await ctx.prisma.user.create({ data: {
      organizationId, roleId: role.id, email, passwordHash: await ctx.passwordService.hash(PHASE0_TEST_PASSWORD),
      fullName: `Usuário ${code}`, status: 'ACTIVE', allUnitsAccess: true,
    } });
    created.userIds.push(user.id); created.roleIds.push(role.id);
    return (await loginAs(ctx.httpServer, { email, password: PHASE0_TEST_PASSWORD })).accessToken;
  }

  beforeAll(async () => {
    ctx = await createPhase0TestContext();
    unitId = ctx.fixtures.orgA.unitA1Id;
    orgTz = (await ctx.prisma.organization.findUniqueOrThrow({ where: { id: ctx.fixtures.orgA.id } })).timezone;
    owner = await userWithRole('Dono', DEFAULT_ROLE_PERMISSIONS.OWNER);
    reception = await userWithRole('Recepcao', DEFAULT_ROLE_PERMISSIONS.RECEPTIONIST);
    instructor = await userWithRole('Professor', DEFAULT_ROLE_PERMISSIONS.INSTRUCTOR);
    nobody = await userWithRole('Visitante', []);

    const today = businessDateOf(new Date(), orgTz);
    const birthday = `${Number(today.slice(0, 4)) - 36}${today.slice(4)}`;
    const planId = (await api(owner).post('/plans', { name: 'Mensal Início', slug: `mensal-home-${ctx.fixtures.runId}`, billingCycle: 'MONTHLY',
      priceCents: 12000, enrollmentFeeCents: 0 }).expect(201)).body.id;
    members.ana = (await api(reception).post('/members', { fullName: 'Ana Início', phone: '38971000101' }).expect(201)).body.id;
    members.bruno = (await api(reception).post('/members', { fullName: 'Bruno Início', phone: '38971000102', birthDate: birthday }).expect(201)).body.id;
    members.carla = (await api(reception).post('/members', { fullName: 'Carla Início', phone: '38971000103' }).expect(201)).body.id;

    await api(reception).post('/cash/open', { openingCents: 0 }).expect(201);
    const sell = (memberId: string, name: string, extra: object) => api(reception).post('/subscriptions/sell', {
      unitId, memberId, planId, paymentMethod: 'CASH', ...extra,
    }).expect(201);
    await sell(members.ana!, 'Ana Início', { receivePayment: true }); // pago na hora
    await sell(members.bruno!, 'Bruno Início', {}); // fica em aberto, vence hoje
    await api(reception).post('/access/check-in', { memberId: members.ana }).expect(200);
    await api(reception).post('/access/check-in', { memberId: members.carla }).expect(200); // sem plano: barrada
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

  it('HOME-01: recepção vê entradas, quem paga hoje e aniversário; nunca faturamento nem acompanhamento', async () => {
    const h = await home(reception);
    expect(h.business).toBeNull();
    expect(h.coach).toBeNull();
    expect(h.checkIns!.today).toBe(1); // a barrada não conta
    expect(h.checkIns!.byHour.reduce((t, n) => t + n, 0)).toBe(1);
    expect(h.checkIns!.week[6]).toEqual({ date: h.today, count: 1 });
    expect(h.checkIns!.recent.slice(0, 2).map((r) => [r.member.name, r.allowed])).toEqual([['Carla Início', false], ['Ana Início', true]]);
    expect(h.desk!.dueToday.items.map((c) => [c.member.name, c.cents])).toEqual([['Bruno Início', 12000]]);
    expect(h.desk!.overdue.count).toBe(0);
    expect(h.desk!.birthdays).toEqual([{ member: expect.objectContaining({ name: 'Bruno Início' }), age: 36 }]);
  });

  it('HOME-02: professor vê o acompanhamento pelas regras (sem avaliação, sem treino), sem dinheiro', async () => {
    const h = await home(instructor);
    expect(h.desk).toBeNull();
    expect(h.business).toBeNull();
    const coach = h.coach!;
    expect(coach.activeMembers).toBe(2); // Carla não tem plano
    expect(coach.counts).toMatchObject({ NO_ASSESSMENT: 2, NO_WORKOUT: 2, NEVER_CAME: 0, ABSENT: 0 });
    expect(coach.attention.map((a) => a.member.name).sort()).toEqual(['Ana Início', 'Bruno Início']);
    expect(coach.assessmentsThisMonth).toBe(0);
  });

  it('HOME-03: dono vê o mês em números: ativos, novos, recebido, plano e frequência', async () => {
    const h = await home(owner);
    const b = h.business!;
    expect(b).toMatchObject({ activeMembers: 2, newThisMonth: 2, cancellationsThisMonth: 0, revenueToDateCents: 12000, overdueCents: 0, engagedPercent: 50 });
    expect(b.revenueMonths[5]).toEqual({ month: h.today.slice(0, 7), cents: 12000 });
    expect(b.planMix).toEqual([{ planName: 'Mensal Início', count: 2 }]);
    expect(h.coach).not.toBeNull();
    expect(h.desk).not.toBeNull();
  });

  it('HOME-04: perfil sem permissões abre o início vazio; sem login, 401', async () => {
    const h = await home(nobody);
    expect([h.checkIns, h.desk, h.coach, h.business]).toEqual([null, null, null, null]);
    await request(ctx.httpServer).get('/api/v1/home').expect(401);
  });

  it('HOME-05: plano só de CrossFit não cobra ficha de musculação; a ficha mostra as modalidades do plano', async () => {
    const modalityId = (await api(owner).post('/modalities', { name: 'CrossFit', category: 'CROSSFIT' }).expect(201)).body.id;
    const planId = (await api(owner).post('/plans', { name: 'CrossFit Início', slug: `crossfit-home-${ctx.fixtures.runId}`, billingCycle: 'MONTHLY',
      priceCents: 15000, enrollmentFeeCents: 0, modalityIds: [modalityId] }).expect(201)).body.id;
    await api(reception).post('/subscriptions/sell', {
      unitId, memberId: members.carla, planId, paymentMethod: 'CASH',
    }).expect(201);

    const detail = MemberDetailSchema.parse((await api(reception).get(`/members/${members.carla}`).expect(200)).body);
    expect(detail.subscriptions.map((s) => s.modalityCategories)).toEqual([['CROSSFIT']]);

    const coach = (await home(instructor)).coach!;
    expect(coach.activeMembers).toBe(3);
    expect(coach.counts.NO_WORKOUT).toBe(2); // Ana e Bruno (plano livre); Carla segue o WOD
    const carla = coach.attention.find((a) => a.member.name === 'Carla Início')!;
    expect(carla.alerts.map((a) => a.code)).toEqual(['NO_ASSESSMENT']);
  });
});
