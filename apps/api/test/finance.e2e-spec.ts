import {
  ApiErrorEnvelopeSchema, CashSessionDetailSchema, CashSessionListResponseSchema, CashSessionSchema, ChargeListResponseSchema,
  ChargeSchema, DEFAULT_ROLE_PERMISSIONS, MonthlyReportSchema, MyCashResponseSchema, SellPlanResponseSchema,
  type Charge, type PermissionKey,
} from '@shapeiro/contracts';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDays, businessDateOf, businessDateToDateColumn, expiryInstant, startOfBusinessDay } from '../src/common/utils/business-time';
import {
  createPhase0TestContext, loginAs, PHASE0_TEST_ALLOWED_ORIGIN, PHASE0_TEST_PASSWORD,
  type Phase0TestContext, removeOperationalData, teardownPhase0TestContext,
} from './helpers/phase0-test-harness';

/** Fase 8 — mensalidades, caixa da recepção, inadimplência e relatório do mês. */
describe('Mensalidades e caixa (FIN-01..FIN-07)', () => {
  let ctx: Phase0TestContext;
  let owner: string;
  let reception: string;
  let ownerB: string;
  let orgId: string;
  let unitId: string;
  let planId: string;
  const created = { userIds: [] as string[], roleIds: [] as string[] };
  const members: Record<string, string> = {};
  const subs: Record<string, string> = {};
  const SP = 'America/Sao_Paulo';
  const today = () => businessDateOf(new Date(), SP);

  const api = (token: string) => {
    const base = (req: request.Test) => req.set('Authorization', `Bearer ${token}`).set('Origin', PHASE0_TEST_ALLOWED_ORIGIN)
      .set(token === ownerB ? {} : { 'x-unit-id': unitId });
    return {
      get: (path: string) => base(request(ctx.httpServer).get(`/api/v1${path}`)),
      post: (path: string, body: object = {}) => base(request(ctx.httpServer).post(`/api/v1${path}`)).send(body),
      put: (path: string, body: object) => base(request(ctx.httpServer).put(`/api/v1${path}`)).send(body),
    };
  };
  const err = (res: request.Response) => ApiErrorEnvelopeSchema.parse(res.body).error;

  async function userWithRole(organizationId: string, code: string, permissions: readonly PermissionKey[]) {
    const role = await ctx.prisma.role.create({ data: { organizationId, code: `${code}_${ctx.fixtures.runId}`.toUpperCase().replace(/[^A-Z0-9_]/g, '_'), name: code, isSystem: false } });
    const perms = await ctx.prisma.permission.findMany({ where: { key: { in: [...permissions] } } });
    await ctx.prisma.rolePermission.createMany({ data: perms.map((p) => ({ organizationId, roleId: role.id, permissionId: p.id })) });
    const email = `${code.toLowerCase()}.${ctx.fixtures.runId}@finance.test`;
    const user = await ctx.prisma.user.create({ data: {
      organizationId, roleId: role.id, email, passwordHash: await ctx.passwordService.hash(PHASE0_TEST_PASSWORD),
      fullName: `Usuário ${code}`, status: 'ACTIVE', allUnitsAccess: true,
    } });
    created.userIds.push(user.id); created.roleIds.push(role.id);
    return (await loginAs(ctx.httpServer, { email, password: PHASE0_TEST_PASSWORD })).accessToken;
  }

  const chargesOf = async (memberId: string, status = 'all'): Promise<Charge[]> =>
    ChargeListResponseSchema.parse((await api(reception).get(`/charges?memberId=${memberId}&status=${status}`).expect(200)).body).items;
  const access = async (memberId: string) => (await api(reception).get(`/access/members/${memberId}`).expect(200)).body;
  const sell = (memberId: string, name: string, extra: object = {}) => api(reception).post('/subscriptions/sell', {
    unitId, memberId, planId, paymentMethod: 'CASH', ...extra,
  });

  beforeAll(async () => {
    ctx = await createPhase0TestContext();
    orgId = ctx.fixtures.orgA.id;
    unitId = ctx.fixtures.orgA.unitA1Id;
    owner = await userWithRole(orgId, 'Dono', DEFAULT_ROLE_PERMISSIONS.OWNER);
    reception = await userWithRole(orgId, 'Recepcao', DEFAULT_ROLE_PERMISSIONS.RECEPTIONIST);
    ownerB = await userWithRole(ctx.fixtures.orgB.id, 'DonoB', DEFAULT_ROLE_PERMISSIONS.OWNER);
    planId = (await api(owner).post('/plans', { name: 'Mensal', slug: `mensal-${ctx.fixtures.runId}`, billingCycle: 'MONTHLY',
      priceCents: 12000, enrollmentFeeCents: 5000 }).expect(201)).body.id;
    let i = 0;
    for (const [key, fullName] of Object.entries({ ana: 'Ana Souza', bruno: 'Bruno Lima', carla: 'Carla Dias' })) {
      members[key] = (await api(reception).post('/members', { fullName, phone: `3897100000${i++}` }).expect(201)).body.id;
    }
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

  it('FIN-01: "receber agora" não pede nada antes: o dia de quem vende abre sozinho com o troco da regra (ADR-025)', async () => {
    await api(owner).put('/business-rules', { settings: { cashDrawerFloatCents: 10000 } }).expect(200);
    expect(MyCashResponseSchema.parse((await api(reception).get('/cash/me').expect(200)).body).current).toBeNull();

    const sale = SellPlanResponseSchema.parse((await sell(members.ana!, 'Ana Souza', { receivePayment: true }).expect(201)).body);
    // O primeiro recebimento abriu o dia com R$ 100 de troco; abrir "de novo" não cria outro
    expect(err(await api(reception).post('/cash/open', { openingCents: 0 }).expect(409)).message).toContain('já tem um caixa aberto');
    subs.ana = sale.subscription.id;
    expect(sale.receivedCents).toBe(17000);
    const charges = await chargesOf(members.ana!);
    expect(charges.map((c) => [c.kind, c.status, c.amountCents, c.payment?.method]).sort()).toEqual([
      ['ENROLLMENT_FEE', 'PAID', 5000, 'CASH'], ['MEMBERSHIP', 'PAID', 12000, 'CASH'],
    ]);
    const membership = charges.find((c) => c.kind === 'MEMBERSHIP')!;
    expect(membership.periodStart).toBe(today());
    expect(membership.payment?.receivedByName).toBe('Usuário Recepcao');

    const cash = MyCashResponseSchema.parse((await api(reception).get('/cash/me').expect(200)).body);
    expect(cash.current).toMatchObject({ status: 'OPEN', openingCents: 10000 });
    expect(cash.current!.totals).toMatchObject({ receivedCents: 17000, expectedCashCents: 27000 });
    expect(cash.current!.totals.byMethod.CASH).toBe(17000);
    expect(cash.current!.entries.filter((e) => e.type === 'RECEIPT')).toHaveLength(2);

    // Sem "receber agora": as duas cobranças ficam em aberto, vencendo hoje
    const saleB = SellPlanResponseSchema.parse((await sell(members.bruno!, 'Bruno Lima', { paymentMethod: 'PIX' }).expect(201)).body);
    subs.bruno = saleB.subscription.id;
    expect(saleB.receivedCents).toBe(0);
    const open = await chargesOf(members.bruno!, 'open');
    expect(open.map((c) => c.displayStatus)).toEqual(['DUE_TODAY', 'DUE_TODAY']);
    expect((await access(members.bruno!)).status).toBe('ACTIVE');
  });

  it('FIN-02: mensalidade vencida além da tolerância bloqueia a entrada; receber libera', async () => {
    // Simula que a venda do Bruno foi há 10 dias e ele não pagou
    await ctx.prisma.charge.updateMany({ where: { organizationId: orgId, memberId: members.bruno },
      data: { dueDate: businessDateToDateColumn(addDays(today(), -10)) } });
    await ctx.prisma.charge.updateMany({ where: { organizationId: orgId, memberId: members.bruno, kind: 'MEMBERSHIP' },
      data: { periodStart: businessDateToDateColumn(addDays(today(), -10)) } });
    const blocked = await access(members.bruno!);
    expect(blocked).toMatchObject({ allowed: false, status: 'PAST_DUE' });
    expect(blocked.reason).toContain('mensalidade vencida há 10 dias');

    const overdue = ChargeListResponseSchema.parse((await api(reception).get('/charges?status=overdue').expect(200)).body);
    expect(overdue.items.filter((c) => c.memberId === members.bruno).map((c) => c.daysLate)).toEqual([10, 10]);
    expect(overdue.totalCents).toBe(17000);

    const [first, second] = await chargesOf(members.bruno!, 'open');
    const paid = ChargeSchema.parse((await api(reception).post(`/charges/${first!.id}/payments`, { method: 'PIX' }).expect(201)).body);
    expect(paid).toMatchObject({ status: 'PAID', displayStatus: 'PAID' });
    expect(err(await api(reception).post(`/charges/${first!.id}/payments`, { method: 'PIX' }).expect(409)).message).toContain('já foi paga');
    // Ainda falta uma: continua bloqueado
    expect((await access(members.bruno!)).status).toBe('PAST_DUE');
    await api(reception).post(`/charges/${second!.id}/payments`, { method: 'CARD' }).expect(201);
    expect(await access(members.bruno!)).toMatchObject({ allowed: true, status: 'ACTIVE' });
    // Forma de pagamento fora da lista é recusada
    await api(reception).post(`/charges/${second!.id}/payments`, { method: 'BITCOIN' }).expect(400);
  });

  it('FIN-03: renovação gera a mensalidade 7 dias antes; pagar estende o plano; estorno desfaz', async () => {
    // A Ana está a 3 dias do vencimento
    const end = addDays(today(), 3);
    await ctx.prisma.subscription.update({ where: { id: subs.ana }, data: {
      currentPeriodStart: startOfBusinessDay(addDays(end, -30), SP), currentPeriodEnd: expiryInstant(end, SP) } });
    await ctx.prisma.charge.updateMany({ where: { subscriptionId: subs.ana, kind: 'MEMBERSHIP' }, data: {
      dueDate: businessDateToDateColumn(addDays(end, -30)), periodStart: businessDateToDateColumn(addDays(end, -30)), periodEnd: businessDateToDateColumn(end) } });

    const open = await chargesOf(members.ana!, 'open');
    expect(open).toHaveLength(1);
    const renewal = open[0]!;
    expect(renewal).toMatchObject({ kind: 'MEMBERSHIP', amountCents: 12000, dueDate: end, periodStart: end, displayStatus: 'UPCOMING' });
    // Idempotente: listar de novo não duplica
    expect(await chargesOf(members.ana!, 'open')).toHaveLength(1);

    await api(reception).post(`/charges/${renewal.id}/payments`, { method: 'PIX' }).expect(201);
    const sub = await ctx.prisma.subscription.findUniqueOrThrow({ where: { id: subs.ana } });
    expect(businessDateOf(sub.currentPeriodEnd!, SP)).toBe(renewal.periodEnd);

    // Estorno: só quem tem permissão e com motivo
    const paymentId = (await chargesOf(members.ana!)).find((c) => c.id === renewal.id)!.payment!.id;
    await api(reception).post(`/payments/${paymentId}/refund`, { reason: 'Pagou em duplicidade' }).expect(403);
    await api(owner).post(`/payments/${paymentId}/refund`, { reason: 'x' }).expect(400);
    const refunded = ChargeSchema.parse((await api(owner).post(`/payments/${paymentId}/refund`, { reason: 'Pagou em duplicidade' }).expect(201)).body);
    expect(refunded).toMatchObject({ status: 'OPEN', payment: null });
    expect(refunded.refunds[0]).toMatchObject({ refundReason: 'Pagou em duplicidade', refundedByName: 'Usuário Dono' });
    const rolled = await ctx.prisma.subscription.findUniqueOrThrow({ where: { id: subs.ana } });
    expect(businessDateOf(rolled.currentPeriodEnd!, SP)).toBe(end);
    expect(err(await api(owner).post(`/payments/${paymentId}/refund`, { reason: 'De novo' }).expect(409)).message).toContain('já foi estornado');

    // Estorno em dinheiro sai da gaveta de quem estorna: o dia do dono abre sozinho e registra a saída
    const cashPayment = (await chargesOf(members.ana!)).find((c) => c.kind === 'ENROLLMENT_FEE')!.payment!.id;
    await api(owner).post(`/payments/${cashPayment}/refund`, { reason: 'Desistiu da matrícula' }).expect(201);
    const ownerDay = MyCashResponseSchema.parse((await api(owner).get('/cash/me').expect(200)).body).current!;
    // os dois estornos (Pix de 120 e dinheiro de 50) ficam no dia; só o de dinheiro sai da gaveta
    expect(ownerDay.totals).toMatchObject({ refundedCents: 17000, expectedCashCents: 10000 - 5000 });
    expect(ownerDay.entries.map((e) => e.type)).toEqual(['REFUND', 'REFUND']);
  });

  it('FIN-04: quem atrasa acumula uma mensalidade por período', async () => {
    const lastEnd = addDays(today(), -40);
    await ctx.prisma.subscription.update({ where: { id: subs.bruno }, data: {
      currentPeriodStart: startOfBusinessDay(addDays(lastEnd, -30), SP), currentPeriodEnd: expiryInstant(lastEnd, SP) } });
    await ctx.prisma.charge.updateMany({ where: { subscriptionId: subs.bruno, kind: 'MEMBERSHIP' }, data: {
      dueDate: businessDateToDateColumn(addDays(lastEnd, -30)), periodStart: businessDateToDateColumn(addDays(lastEnd, -30)), periodEnd: businessDateToDateColumn(lastEnd) } });
    const open = await chargesOf(members.bruno!, 'open');
    expect(open.length).toBeGreaterThanOrEqual(2);
    expect(open[0]).toMatchObject({ dueDate: lastEnd, displayStatus: 'OVERDUE', daysLate: 40 });
    expect(open[1]!.periodStart).toBe(open[0]!.periodEnd);
    expect((await access(members.bruno!)).status).toBe('PAST_DUE');
    // Pagar a mais antiga estende o plano só até o fim dela; ainda inadimplente por causa da seguinte
    await api(reception).post(`/charges/${open[0]!.id}/payments`, { method: 'PIX' }).expect(201);
    const sub = await ctx.prisma.subscription.findUniqueOrThrow({ where: { id: subs.bruno } });
    expect(businessDateOf(sub.currentPeriodEnd!, SP)).toBe(open[0]!.periodEnd);
  });

  it('FIN-05: caixa — sangria, reforço, fechamento com diferença, alerta, reabertura e cada um vê o seu', async () => {
    await api(reception).post('/cash/movements', { type: 'WITHDRAWAL', amountCents: 999_999, reason: 'Depósito no banco' }).expect(400);
    await api(reception).post('/cash/movements', { type: 'SUPPLY', amountCents: 5000, reason: 'Troco extra' }).expect(201);
    const after = MyCashResponseSchema.parse((await api(reception).post('/cash/movements', { type: 'WITHDRAWAL', amountCents: 20000, reason: 'Depósito no banco' }).expect(201)).body);
    // fundo 100 + dinheiro 170 + reforço 50 − sangria 200 = 120
    expect(after.current!.totals.expectedCashCents).toBe(12000);
    const sessionId = after.current!.id;

    const closed = (await api(reception).post('/cash/close', { countedCents: 11500, note: 'Faltou troco' }).expect(201)).body;
    expect(closed.differenceCents).toBe(-500);
    expect(CashSessionSchema.parse(closed.session)).toMatchObject({ status: 'CLOSED', alert: true, closeNote: 'Faltou troco' });
    expect(MyCashResponseSchema.parse((await api(reception).get('/cash/me').expect(200)).body).current).toBeNull();

    // Recepção não vê os caixas dos outros nem reabre (regra padrão: só gerente)
    await api(reception).get('/cash-sessions').expect(403);
    await api(reception).post(`/cash-sessions/${sessionId}/reopen`, { reason: 'Contei errado' }).expect(403);
    const ownerSession = MyCashResponseSchema.parse((await api(owner).get('/cash/me').expect(200)).body).current!.id;
    await api(reception).get(`/cash-sessions/${ownerSession}`).expect(404);
    CashSessionDetailSchema.parse((await api(reception).get(`/cash-sessions/${sessionId}`).expect(200)).body);
    const list = CashSessionListResponseSchema.parse((await api(owner).get(`/cash-sessions?from=${today()}&to=${today()}`).expect(200)).body);
    expect(list.items.map((s) => s.id).sort()).toEqual([sessionId, ownerSession].sort());

    // Diferença bloqueia o fechamento quando a academia liga a regra
    await api(owner).put('/business-rules', { settings: { cashDifferenceBlocksClose: true } }).expect(200);
    const reopened = CashSessionDetailSchema.parse((await api(owner).post(`/cash-sessions/${sessionId}/reopen`, { reason: 'Recontagem' }).expect(201)).body);
    expect(reopened).toMatchObject({ status: 'OPEN', reopenReason: 'Recontagem', differenceCents: null, alert: false });
    const blocked = await api(reception).post('/cash/close', { countedCents: 11500 }).expect(409);
    expect(err(blocked).details?.[0]?.code).toBe('cash_difference');
    await api(reception).post('/cash/close', { countedCents: 12000 }).expect(201);
    await api(owner).put('/business-rules', { settings: { cashDifferenceBlocksClose: false } }).expect(200);
  });

  it('FIN-06: cobrança avulsa, cancelamento só pelo gerente/dono e plano cancelado limpa as futuras', async () => {
    const extra = ChargeSchema.parse((await api(reception).post('/charges', {
      memberId: members.carla, description: 'Diária', amountCents: 3000, dueDate: today() }).expect(201)).body);
    expect(extra).toMatchObject({ kind: 'OTHER', status: 'OPEN', displayStatus: 'DUE_TODAY' });
    await api(reception).post('/charges', { memberId: members.carla, description: 'Diária', amountCents: 0, dueDate: today() }).expect(400);
    await api(reception).post(`/charges/${extra.id}/cancel`, { reason: 'Lançada errado' }).expect(403);
    const canceled = ChargeSchema.parse((await api(owner).post(`/charges/${extra.id}/cancel`, { reason: 'Lançada errado' }).expect(201)).body);
    expect(canceled).toMatchObject({ status: 'CANCELED', cancelReason: 'Lançada errado', canceledByName: 'Usuário Dono' });
    const paid = (await chargesOf(members.ana!)).find((c) => c.status === 'PAID')!;
    expect(err(await api(owner).post(`/charges/${paid.id}/cancel`, { reason: 'Teste' }).expect(409)).message).toContain('estorne');

    // A Ana tem a renovação (período que ainda não começou) em aberto: cancelar o plano tira essa cobrança
    const renewal = (await chargesOf(members.ana!, 'open')).find((c) => c.kind === 'MEMBERSHIP')!;
    await api(reception).post(`/subscriptions/${subs.ana}/cancel`, { reasonCode: 'PRICE' }).expect(200);
    const after = (await chargesOf(members.ana!)).find((c) => c.id === renewal.id)!;
    expect(after).toMatchObject({ status: 'CANCELED', cancelReason: 'Plano cancelado antes deste período.' });
  });

  it('FIN-07: relatório do mês só para gerente/dono; a outra academia não vê nada', async () => {
    const month = today().slice(0, 7);
    await api(reception).get(`/finance/report?month=${month}`).expect(403);
    await api(owner).get('/finance/report?month=2026-13').expect(400);
    const report = MonthlyReportSchema.parse((await api(owner).get(`/finance/report?month=${month}`).expect(200)).body);
    const payments = await ctx.prisma.payment.findMany({ where: { organizationId: orgId } });
    const inMonth = (d: Date | null) => d !== null && businessDateOf(d, SP).startsWith(month);
    const received = payments.filter((p) => inMonth(p.receivedAt)).reduce((s, p) => s + p.amountCents, 0);
    const refunded = payments.filter((p) => inMonth(p.refundedAt)).reduce((s, p) => s + p.amountCents, 0);
    expect(report.received).toMatchObject({ receivedCents: received, refundedCents: refunded, netCents: received - refunded });
    expect(Object.values(report.received.byMethod).reduce((a, b) => a + b, 0)).toBe(received - refunded);
    expect(report.received.daily.find((d) => d.date === today())!.cents).toBe(received - refunded);
    const overdue = await ctx.prisma.charge.findMany({ where: { organizationId: orgId, status: 'OPEN', dueDate: { lt: businessDateToDateColumn(today()) } } });
    expect(report.overdueNow).toEqual({ members: new Set(overdue.map((c) => c.memberId)).size, cents: overdue.reduce((a, c) => a + c.amountCents, 0) });
    expect(report.cancellations).toEqual([{ reason: 'Preço', count: 1 }]);
    expect(report.cash.find((c) => c.userName === 'Usuário Recepcao')).toMatchObject({ sessions: 1, differenceCents: 0 });

    // Isolamento entre academias
    const other = ChargeListResponseSchema.parse((await api(ownerB).get('/charges?status=all').expect(200)).body);
    expect(other.items).toHaveLength(0);
    const charge = (await chargesOf(members.bruno!, 'open'))[0]!;
    await api(ownerB).post('/cash/open', { openingCents: 0 }).expect(201);
    await api(ownerB).post(`/charges/${charge.id}/payments`, { method: 'PIX' }).expect(404);
    await api(ownerB).post(`/charges/${charge.id}/cancel`, { reason: 'Invasão' }).expect(404);
    await api(ownerB).post('/charges', { memberId: members.carla, description: 'Diária', amountCents: 100, dueDate: today() }).expect(404);
    const bReport = MonthlyReportSchema.parse((await api(ownerB).get(`/finance/report?month=${month}`).expect(200)).body);
    expect(bReport.received.receivedCents).toBe(0);
  });

  it('FIN-09: Pix entra no dia de quem recebe (aparece no "Fechar o dia" por forma) sem mexer no dinheiro da gaveta', async () => {
    const charge = (await api(owner).post('/charges', { memberId: members.carla, description: 'Diária', amountCents: 2500, dueDate: today() }).expect(201)).body;
    const mine = MyCashResponseSchema.parse((await api(owner).get('/cash/me').expect(200)).body).current;
    if (mine) await api(owner).post('/cash/close', { countedCents: mine.totals.expectedCashCents }).expect(201);
    const paid = (await api(owner).post(`/charges/${charge.id}/payments`, { method: 'PIX' }).expect(201)).body;
    expect(paid.status).toBe('PAID');
    const day = MyCashResponseSchema.parse((await api(owner).get('/cash/me').expect(200)).body).current!;
    expect(day.totals.byMethod.PIX).toBe(2500);
    expect(day.totals.expectedCashCents).toBe(10000);
    const payment = await ctx.prisma.payment.findFirst({ where: { chargeId: charge.id } });
    expect(payment?.cashSessionId).toBe(day.id);
  });

  it('FIN-10: diária vale só o dia da compra; no dia seguinte o plano encerra (não vira inadimplência nem renova)', async () => {
    const daily = (await api(owner).post('/plans', { name: 'Diária', slug: `diaria-${ctx.fixtures.runId}`, billingCycle: 'DAILY',
      priceCents: 3500, autoRenew: true, maxDependents: 2, freezeMaxDays: 10 }).expect(201)).body;
    // o servidor força as regras da diária mesmo se o formulário mandar outra coisa
    expect(daily).toMatchObject({ autoRenew: false, maxDependents: 0, freezeMaxDays: 0 });
    const davi = (await api(reception).post('/members', { fullName: 'Davi Rocha', phone: '38971000009' }).expect(201)).body.id as string;
    const sale = SellPlanResponseSchema.parse((await api(reception).post('/subscriptions/sell', {
      unitId, memberId: davi, planId: daily.id, paymentMethod: 'PIX', receivePayment: true,
    }).expect(201)).body);
    expect(sale.receivedCents).toBe(3500);
    const sub = await ctx.prisma.subscription.findUniqueOrThrow({ where: { id: sale.subscription.id } });
    expect(businessDateOf(sub.currentPeriodEnd!, SP)).toBe(today());
    expect(await access(davi)).toMatchObject({ allowed: true, status: 'ACTIVE' });

    // Dia seguinte: simula que a diária foi ontem
    const yesterday = addDays(today(), -1);
    await ctx.prisma.subscription.update({ where: { id: sub.id }, data: {
      startsAt: startOfBusinessDay(yesterday, SP), currentPeriodStart: startOfBusinessDay(yesterday, SP), currentPeriodEnd: expiryInstant(yesterday, SP) } });
    await ctx.prisma.charge.updateMany({ where: { subscriptionId: sub.id }, data: {
      dueDate: businessDateToDateColumn(yesterday), periodStart: businessDateToDateColumn(yesterday), periodEnd: businessDateToDateColumn(yesterday) } });
    expect(await access(davi)).toMatchObject({ allowed: false, status: 'NO_PLAN', reasonCode: 'EXPIRED' });
    // e não gera "próxima diária" para cobrar
    expect(await chargesOf(davi, 'open')).toHaveLength(0);
  });
});
