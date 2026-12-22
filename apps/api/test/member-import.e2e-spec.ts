import {
  ChargeListResponseSchema, DEFAULT_ROLE_PERMISSIONS, MemberDetailSchema, MemberImportPreviewSchema, MemberImportResultSchema,
  MemberListResponseSchema, MonthlyReportSchema, MyCashResponseSchema, type MemberImportRequest, type PermissionKey,
} from '@shapeiro/contracts';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDays, addMonths, businessDateOf } from '../src/common/utils/business-time';
import { AutomationsService } from '../src/modules/whatsapp/automations.service';
import {
  createPhase0TestContext, loginAs, PHASE0_TEST_ALLOWED_ORIGIN, PHASE0_TEST_PASSWORD,
  type Phase0TestContext, removeOperationalData, teardownPhase0TestContext,
} from './helpers/phase0-test-harness';

/** Importação de alunos por planilha: confere, grava uma vez só e não inventa venda nem dinheiro. */
describe('Importação de alunos (IMP-01..IMP-05)', () => {
  let ctx: Phase0TestContext;
  let owner: string; let reception: string; let ownerB: string;
  let orgId: string; let unitId: string; let planId: string;
  const created = { userIds: [] as string[], roleIds: [] as string[] };
  const SP = 'America/Sao_Paulo';
  const today = businessDateOf(new Date(), SP);
  const br = (date: string) => date.split('-').reverse().join('/');
  const future = addDays(today, 20);
  const late = addDays(today, -10);

  const api = (token: string) => {
    const base = (req: request.Test) => req.set('Authorization', `Bearer ${token}`).set('Origin', PHASE0_TEST_ALLOWED_ORIGIN)
      .set(token === ownerB ? {} : { 'x-unit-id': unitId });
    return {
      get: (path: string) => base(request(ctx.httpServer).get(`/api/v1${path}`)),
      post: (path: string, body: object = {}) => base(request(ctx.httpServer).post(`/api/v1${path}`)).send(body),
    };
  };
  async function userWithRole(organizationId: string, code: string, permissions: readonly PermissionKey[]) {
    const role = await ctx.prisma.role.create({ data: { organizationId, code: `${code}_${ctx.fixtures.runId}`.toUpperCase().replace(/[^A-Z0-9_]/g, '_'), name: code, isSystem: false } });
    const perms = await ctx.prisma.permission.findMany({ where: { key: { in: [...permissions] } } });
    await ctx.prisma.rolePermission.createMany({ data: perms.map((p) => ({ organizationId, roleId: role.id, permissionId: p.id })) });
    const email = `${code.toLowerCase()}.${ctx.fixtures.runId}@import.test`;
    const user = await ctx.prisma.user.create({ data: {
      organizationId, roleId: role.id, email, passwordHash: await ctx.passwordService.hash(PHASE0_TEST_PASSWORD),
      fullName: `Usuário ${code}`, status: 'ACTIVE', allUnitsAccess: true,
    } });
    created.userIds.push(user.id); created.roleIds.push(role.id);
    return (await loginAs(ctx.httpServer, { email, password: PHASE0_TEST_PASSWORD })).accessToken;
  }
  const members = async () => MemberListResponseSchema.parse((await api(owner).get('/members?pageSize=100').expect(200)).body);

  const sheet: MemberImportRequest = { rows: [
    { line: 2, cells: { fullName: 'Ana Souza', phone: '(38) 99100-0001', documentNumber: '529.982.247-25', email: 'ANA@EXEMPLO.COM',
      birthDate: '05/03/1990', gender: 'F', registrationCode: '101', memberSince: '10/02/2024', planName: 'mensal', dueDate: br(future), price: '99,90', notes: 'Prefere manhã' } },
    { line: 3, cells: { fullName: 'Bruno Lima', phone: '38991000002', planName: 'Mensal', dueDate: br(late) } },
    { line: 4, cells: { fullName: 'Carla Dias', phone: '38991000003', planName: 'Mensal', dueDate: br(addDays(today, -200)) } },
    { line: 5, cells: { fullName: 'Duda Reis', planName: 'Mensal', dueDate: br(future) } },
    { line: 6, cells: { fullName: 'Ana Souza', phone: '38 99100-0001' } },
    { line: 7, cells: { phone: '38991000007' } },
  ] };

  beforeAll(async () => {
    ctx = await createPhase0TestContext();
    orgId = ctx.fixtures.orgA.id; unitId = ctx.fixtures.orgA.unitA1Id;
    owner = await userWithRole(orgId, 'Dono', DEFAULT_ROLE_PERMISSIONS.OWNER);
    reception = await userWithRole(orgId, 'Recepcao', DEFAULT_ROLE_PERMISSIONS.RECEPTIONIST);
    ownerB = await userWithRole(ctx.fixtures.orgB.id, 'DonoB', DEFAULT_ROLE_PERMISSIONS.OWNER);
    planId = (await api(owner).post('/plans', { name: 'Mensal', slug: `mensal-${ctx.fixtures.runId}`, billingCycle: 'MONTHLY',
      priceCents: 12000, enrollmentFeeCents: 5000 }).expect(201)).body.id;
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

  it('IMP-01: conferir mostra o que entra e não grava nada; só quem aprova desconto importa', async () => {
    await api(reception).post('/members/import/preview', sheet).expect(403);
    await api(reception).post('/members/import', sheet).expect(403);
    const preview = MemberImportPreviewSchema.parse((await api(owner).post('/members/import/preview', sheet).expect(200)).body);
    expect(preview.rows.map((r) => r.status)).toEqual(['READY', 'READY', 'READY', 'INCOMPLETE', 'DUPLICATE', 'ERROR']);
    expect(preview.totals).toEqual({ total: 6, ready: 3, incomplete: 1, duplicate: 1, error: 1, importing: 3, withPlan: 2, overdue: 1 });
    expect(preview.plans).toEqual([{ name: 'mensal', count: 4, matched: true, planId }]);
    expect((await members()).total).toBe(0);
    await api(owner).post('/members/import/preview', { rows: [] }).expect(400);
    await api(owner).post('/members/import/preview', { ...sheet, plans: [{ name: 'Mensal', planId: 'nao-existe' }] }).expect(400);
  });

  it('IMP-02: importa cadastro, plano, valor e vencimento; vencido vira inadimplente com a mensalidade em aberto', async () => {
    const out = MemberImportResultSchema.parse((await api(owner).post('/members/import', sheet).expect(200)).body);
    expect(out.imported).toBe(3);
    const list = await members();
    const by = Object.fromEntries(list.items.map((m) => [m.fullName, m]));
    expect(Object.fromEntries(list.items.map((m) => [m.fullName, m.access.status]))).toEqual({ 'Ana Souza': 'ACTIVE', 'Bruno Lima': 'PAST_DUE', 'Carla Dias': 'NO_PLAN' });
    expect(by['Ana Souza']).toMatchObject({ phone: '38991000001', documentNumber: '52998224725', email: 'ana@exemplo.com', birthDate: '1990-03-05',
      primaryUnitId: unitId, access: { dueDate: future } });

    const ana = MemberDetailSchema.parse((await api(owner).get(`/members/${by['Ana Souza']!.id}`).expect(200)).body);
    expect(ana.member).toMatchObject({ registrationCode: '101', gender: 'FEMALE', notes: 'Prefere manhã' });
    expect(businessDateOf(new Date(ana.member.createdAt), SP)).toBe('2024-02-10');
    expect(ana.subscriptions).toHaveLength(1);
    expect(ana.subscriptions[0]).toMatchObject({ planId, status: 'ACTIVE', priceCents: 12000, discountCents: 2010, finalPriceCents: 9990, discountStatus: 'APPROVED' });

    const charges = ChargeListResponseSchema.parse((await api(owner).get('/charges?status=all').expect(200)).body).items;
    expect(charges.map((c) => [c.memberName, c.kind, c.dueDate, c.amountCents, c.displayStatus])).toEqual([['Bruno Lima', 'MEMBERSHIP', late, 12000, 'OVERDUE']]);
  });

  it('IMP-03: receber a mensalidade atrasada do importado põe em dia pelo mesmo dia de vencimento', async () => {
    const bruno = (await members()).items.find((m) => m.fullName === 'Bruno Lima')!;
    const charge = ChargeListResponseSchema.parse((await api(reception).get(`/charges?memberId=${bruno.id}&status=open`).expect(200)).body).items[0]!;
    await api(reception).post(`/charges/${charge.id}/payments`, { method: 'PIX' }).expect(201);
    const after = (await members()).items.find((m) => m.fullName === 'Bruno Lima')!;
    expect(after.access).toMatchObject({ status: 'ACTIVE', dueDate: addMonths(late, 1) });
  });

  it('IMP-04: não conta como venda, não mexe no caixa de quem importou nem gera boas-vindas', async () => {
    const report = MonthlyReportSchema.parse((await api(owner).get(`/finance/report?month=${today.slice(0, 7)}`).expect(200)).body);
    expect(report.sales).toBe(0);
    expect(MyCashResponseSchema.parse((await api(owner).get('/cash/me').expect(200)).body).current).toBeNull();
    const clock = { today, tz: SP, academy: 'Teste', now: new Date() };
    const automations = ctx.app.get(AutomationsService);
    expect(await automations.candidates(orgId, 'WELCOME', { enabled: true, template: '', days: 0 }, clock)).toEqual([]);
  });

  it('IMP-05: mandar de novo não duplica ninguém; o incompleto entra quando a pessoa pede; outra academia não vê nada', async () => {
    const again = MemberImportResultSchema.parse((await api(owner).post('/members/import', sheet).expect(200)).body);
    expect(again.imported).toBe(0);
    // Dois envios ao mesmo tempo: um grava, o outro encontra pronto
    const both = await Promise.all([1, 2].map(() => api(owner).post('/members/import', { ...sheet, includeIncomplete: true, plans: [{ name: 'MENSAL', planId: null }] })));
    expect(both.map((r) => r.status)).toEqual([200, 200]);
    expect(both.map((r) => MemberImportResultSchema.parse(r.body).imported).sort()).toEqual([0, 1]);
    const list = await members();
    expect(list.total).toBe(4);
    expect(list.items.find((m) => m.fullName === 'Duda Reis')).toMatchObject({ phone: null, access: { status: 'NO_PLAN' } });
    expect((await api(ownerB).get('/members').expect(200)).body.total).toBe(0);
    await api(ownerB).post('/members/import/preview', { rows: sheet.rows, plans: [{ name: 'Mensal', planId }] }).expect(400);
  });
});
