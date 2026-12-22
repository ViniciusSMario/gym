import { HttpStatus, Injectable } from '@nestjs/common';
import type { CashSession as CashSessionRow, Charge as ChargeRow, Payment as PaymentRow, Prisma } from '@prisma/client';
import {
  CHARGE_LEAD_DAYS, PAYMENT_METHODS, PERMISSIONS, chargeDisplayStatus, expectedCash,
  type BusinessRuleValues, type CashEntry, type CashMovementInput, type CashSession, type CashSessionDetail,
  type CashSessionListResponse, type CashTotals, type Charge, type ChargeKind, type ChargeListResponse,
  type ChargePayment, type CreateChargeInput, type MonthlyReport, type MyCashResponse, type PaymentMethod,
} from '@shapeiro/contracts';
import { ApiException } from '../../common/exceptions/api.exception';
import {
  addDays, addMonths, businessDateOf, businessDateToDateColumn, dateColumnToBusinessDate, diffDays,
  expiryInstant, startOfBusinessDay,
} from '../../common/utils/business-time';
import type { AuthenticatedUser } from '../../common/types/request-context';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { BusinessRulesService } from '../business-rules/business-rules.service';
import type { MutationMeta } from '../members/members.service';
import { periodEndDate } from '../subscriptions/subscription-rules';

type Tx = Prisma.TransactionClient;
type Db = PrismaService | Tx;

/** Cobranças que bloqueiam a entrada quando vencidas além da tolerância (§3). */
export const BLOCKING_CHARGE_KINDS: ChargeKind[] = ['MEMBERSHIP', 'ENROLLMENT_FEE'];

const brDate = (date: string) => date.split('-').reverse().join('/');
const brl = (cents: number) => (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const zeroByMethod = (): Record<PaymentMethod, number> =>
  Object.fromEntries(PAYMENT_METHODS.map((m) => [m, 0])) as Record<PaymentMethod, number>;

const CHARGE_INCLUDE = {
  member: { select: { fullName: true, phone: true } },
  payments: { orderBy: { receivedAt: 'asc' } },
} as const;
type ChargeWithRelations = ChargeRow & { member: { fullName: string; phone: string | null }; payments: PaymentRow[] };

export interface FinanceContext {
  unitId: string;
  tz: string;
  rules: BusinessRuleValues;
  today: string;
}

export interface SaleChargesInput {
  organizationId: string;
  unitId: string;
  memberId: string;
  subscriptionId: string;
  planName: string;
  startDate: string;
  periodEnd: string;
  membershipCents: number;
  enrollmentFeeCents: number;
  userId: string;
}

@Injectable()
export class FinanceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rules: BusinessRulesService,
    private readonly audit: AuditService,
  ) {}

  // ------------------------------------------------------------------ contexto

  /** Academia única (ADR-007): a unidade ativa ou, sem ela, a primeira ativa. */
  async context(organizationId: string, unitHint: string | null, db: Db = this.prisma): Promise<FinanceContext> {
    const [org, unit] = await Promise.all([
      db.organization.findUniqueOrThrow({ where: { id: organizationId }, select: { timezone: true } }),
      db.unit.findFirst({
        where: { organizationId, deletedAt: null, isActive: true, ...(unitHint ? { id: unitHint } : {}) },
        orderBy: { createdAt: 'asc' }, select: { id: true, timezone: true },
      }),
    ]);
    if (!unit) throw new ApiException(HttpStatus.BAD_REQUEST, 'VALIDATION_ERROR', 'Nenhuma unidade ativa.');
    const rules = await this.rules.resolve(organizationId, unit.id, db as Tx);
    const tz = rules.businessTimezoneSource === 'ORGANIZATION' ? org.timezone : unit.timezone;
    return { unitId: unit.id, tz, rules, today: businessDateOf(new Date(), tz) };
  }

  private async userNames(db: Db, organizationId: string, ids: Array<string | null | undefined>): Promise<Map<string, string>> {
    const unique = [...new Set(ids.filter((id): id is string => Boolean(id)))];
    if (unique.length === 0) return new Map();
    const rows = await db.user.findMany({ where: { organizationId, id: { in: unique } }, select: { id: true, fullName: true, displayName: true } });
    return new Map(rows.map((u) => [u.id, u.displayName || u.fullName]));
  }

  // ------------------------------------------------------------------ geração de cobranças

  /** Venda ativa: mensalidade do 1º período + taxa de matrícula, as duas vencendo no início. */
  async createSaleCharges(tx: Tx, input: SaleChargesInput): Promise<ChargeRow[]> {
    const due = businessDateToDateColumn(input.startDate);
    const out: ChargeRow[] = [];
    if (input.membershipCents > 0) {
      out.push(await tx.charge.create({ data: {
        organizationId: input.organizationId, unitId: input.unitId, memberId: input.memberId, subscriptionId: input.subscriptionId,
        kind: 'MEMBERSHIP', description: `Mensalidade ${input.planName} (${brDate(input.startDate)} a ${brDate(input.periodEnd)})`,
        amountCents: input.membershipCents, dueDate: due, periodStart: due, periodEnd: businessDateToDateColumn(input.periodEnd),
        createdByUserId: input.userId,
      } }));
    }
    if (input.enrollmentFeeCents > 0) {
      out.push(await tx.charge.create({ data: {
        organizationId: input.organizationId, unitId: input.unitId, memberId: input.memberId, subscriptionId: input.subscriptionId,
        kind: 'ENROLLMENT_FEE', description: `Taxa de matrícula — ${input.planName}`,
        amountCents: input.enrollmentFeeCents, dueDate: due, createdByUserId: input.userId,
      } }));
    }
    return out;
  }

  /**
   * Gera as mensalidades seguintes de planos recorrentes, a partir de CHARGE_LEAD_DAYS antes do vencimento.
   * Idempotente (índice único por assinatura + início do período); quem atrasa acumula uma por período.
   */
  async syncRenewals(organizationId: string, memberIds?: string[]): Promise<number> {
    const subs = await this.prisma.subscription.findMany({
      where: {
        organizationId, deletedAt: null, autoRenew: true, endsAt: null, status: { in: ['ACTIVE', 'PAST_DUE', 'FROZEN'] },
        currentPeriodEnd: { not: null }, ...(memberIds ? { memberId: { in: memberIds } } : {}),
      },
      include: {
        plan: true, unit: { select: { timezone: true } },
        charges: { where: { kind: 'MEMBERSHIP' }, orderBy: { periodStart: 'desc' }, take: 1 },
      },
    });
    if (subs.length === 0) return 0;
    const org = await this.prisma.organization.findUniqueOrThrow({ where: { id: organizationId }, select: { timezone: true } });
    const rulesByUnit = new Map<string, BusinessRuleValues>();
    const rows: Prisma.ChargeCreateManyInput[] = [];
    for (const sub of subs) {
      if (!rulesByUnit.has(sub.unitId)) rulesByUnit.set(sub.unitId, await this.rules.resolve(organizationId, sub.unitId));
      const rules = rulesByUnit.get(sub.unitId)!;
      const tz = rules.businessTimezoneSource === 'ORGANIZATION' ? org.timezone : sub.unit.timezone;
      const today = businessDateOf(new Date(), tz);
      const periodEndOfSub = businessDateOf(sub.currentPeriodEnd!, tz);
      const latestEnd = sub.charges[0]?.periodEnd ? dateColumnToBusinessDate(sub.charges[0].periodEnd) : null;
      let start = latestEnd && latestEnd > periodEndOfSub ? latestEnd : periodEndOfSub;
      const amount = rules.renewalPricePolicy === 'CURRENT_PLAN_PRICE'
        ? Math.max(0, sub.plan.priceCents - sub.discountCents) : sub.finalPriceCents;
      if (amount <= 0) continue;
      for (let i = 0; i < 24 && diffDays(today, start) <= CHARGE_LEAD_DAYS; i += 1) {
        const end = periodEndDate(sub.plan, start, sub.billingDay ?? Number(start.slice(8, 10)), rules);
        rows.push({
          organizationId, unitId: sub.unitId, memberId: sub.memberId, subscriptionId: sub.id, kind: 'MEMBERSHIP',
          description: `Mensalidade ${sub.plan.name} (${brDate(start)} a ${brDate(end)})`, amountCents: amount,
          dueDate: businessDateToDateColumn(start), periodStart: businessDateToDateColumn(start), periodEnd: businessDateToDateColumn(end),
        });
        start = end;
      }
    }
    if (rows.length === 0) return 0;
    const created = await this.prisma.charge.createMany({ data: rows, skipDuplicates: true });
    return created.count;
  }

  /** Mensalidade paga ou abonada estende o período até o fim da última coberta sem buraco antes dela. */
  private async extendPeriod(tx: Tx, organizationId: string, subscriptionId: string, ctx: FinanceContext): Promise<void> {
    const sub = await tx.subscription.findFirst({ where: { organizationId, id: subscriptionId, deletedAt: null } });
    if (!sub || !['ACTIVE', 'PAST_DUE', 'FROZEN'].includes(sub.status)) return;
    const charges = await tx.charge.findMany({
      where: { organizationId, subscriptionId, kind: 'MEMBERSHIP' }, orderBy: { periodStart: 'asc' },
      select: { status: true, periodStart: true, periodEnd: true },
    });
    let covered: (typeof charges)[number] | null = null;
    for (const c of charges) {
      if (c.status === 'OPEN') break;
      covered = c;
    }
    if (!covered?.periodEnd || !covered.periodStart) return;
    const newEnd = expiryInstant(dateColumnToBusinessDate(covered.periodEnd), ctx.tz, ctx.rules.expirySecondOfDay);
    if (sub.currentPeriodEnd && sub.currentPeriodEnd.getTime() >= newEnd.getTime()) return;
    await tx.subscription.update({ where: { id: sub.id }, data: {
      currentPeriodEnd: newEnd, currentPeriodStart: startOfBusinessDay(dateColumnToBusinessDate(covered.periodStart), ctx.tz),
      ...(sub.status === 'PAST_DUE' ? { status: 'ACTIVE' as const } : {}),
    } });
  }

  /** Plano cancelado: mensalidades de períodos que ainda não começaram saem; multa vira cobrança. */
  async onSubscriptionCanceled(tx: Tx, args: {
    organizationId: string; unitId: string; memberId: string; subscriptionId: string; userId: string;
    today: string; feeCents: number; planName: string; now: Date;
  }): Promise<void> {
    await tx.charge.updateMany({
      where: { organizationId: args.organizationId, subscriptionId: args.subscriptionId, kind: 'MEMBERSHIP', status: 'OPEN',
        periodStart: { gt: businessDateToDateColumn(args.today) } },
      data: { status: 'CANCELED', canceledAt: args.now, cancelReason: 'Plano cancelado antes deste período.', canceledByUserId: args.userId },
    });
    if (args.feeCents > 0) {
      await tx.charge.create({ data: {
        organizationId: args.organizationId, unitId: args.unitId, memberId: args.memberId, subscriptionId: args.subscriptionId,
        kind: 'CANCELLATION_FEE', description: `Multa de cancelamento — ${args.planName}`, amountCents: args.feeCents,
        dueDate: businessDateToDateColumn(args.today), createdByUserId: args.userId,
      } });
    }
  }

  // ------------------------------------------------------------------ mensalidades

  private serializePayment(p: PaymentRow, names: Map<string, string>): ChargePayment {
    return {
      id: p.id, method: p.method, amountCents: p.amountCents, receivedAt: p.receivedAt.toISOString(),
      receivedByName: p.receivedByUserId ? names.get(p.receivedByUserId) ?? null : null,
      refundedAt: p.refundedAt?.toISOString() ?? null, refundReason: p.refundReason,
      refundedByName: p.refundedByUserId ? names.get(p.refundedByUserId) ?? null : null,
    };
  }

  private async serializeCharges(db: Db, organizationId: string, rows: ChargeWithRelations[], today: string): Promise<Charge[]> {
    const names = await this.userNames(db, organizationId, rows.flatMap((c) => [
      c.canceledByUserId, ...c.payments.flatMap((p) => [p.receivedByUserId, p.refundedByUserId]),
    ]));
    return rows.map((c) => {
      const due = dateColumnToBusinessDate(c.dueDate);
      const display = chargeDisplayStatus(c.status, due, today);
      const valid = c.payments.find((p) => !p.refundedAt) ?? null;
      return {
        id: c.id, memberId: c.memberId, memberName: c.member.fullName, memberPhone: c.member.phone,
        subscriptionId: c.subscriptionId, kind: c.kind, description: c.description, amountCents: c.amountCents,
        dueDate: due, periodStart: c.periodStart ? dateColumnToBusinessDate(c.periodStart) : null,
        periodEnd: c.periodEnd ? dateColumnToBusinessDate(c.periodEnd) : null,
        status: c.status, displayStatus: display, daysLate: display === 'OVERDUE' ? diffDays(due, today) : 0,
        paidAt: c.paidAt?.toISOString() ?? null,
        pixNoticeAt: c.status === 'OPEN' ? c.pixNoticeAt?.toISOString() ?? null : null,
        payment: valid ? this.serializePayment(valid, names) : null,
        refunds: c.payments.filter((p) => p.refundedAt).map((p) => this.serializePayment(p, names)),
        cancelReason: c.cancelReason, canceledByName: c.canceledByUserId ? names.get(c.canceledByUserId) ?? null : null,
        createdAt: c.createdAt.toISOString(),
      };
    });
  }

  async listCharges(organizationId: string, unitHint: string | null, query: {
    status: 'open' | 'overdue' | 'pix' | 'paid' | 'all'; memberId?: string; q?: string; page: number; pageSize: number;
  }): Promise<ChargeListResponse> {
    await this.syncRenewals(organizationId, query.memberId ? [query.memberId] : undefined);
    const ctx = await this.context(organizationId, unitHint);
    const todayCol = businessDateToDateColumn(ctx.today);
    const where: Prisma.ChargeWhereInput = {
      organizationId,
      ...(query.memberId ? { memberId: query.memberId } : {}),
      ...(query.q ? { member: { fullName: { contains: query.q, mode: 'insensitive' } } } : {}),
      ...(query.status === 'open' ? { status: 'OPEN' } : {}),
      ...(query.status === 'overdue' ? { status: 'OPEN', dueDate: { lt: todayCol } } : {}),
      ...(query.status === 'pix' ? { status: 'OPEN', pixNoticeAt: { not: null } } : {}),
      ...(query.status === 'paid' ? { status: 'PAID' } : {}),
    };
    const orderBy: Prisma.ChargeOrderByWithRelationInput[] = query.status === 'paid' ? [{ paidAt: 'desc' }]
      : query.status === 'pix' ? [{ pixNoticeAt: 'asc' }]
      : query.status === 'all' ? [{ dueDate: 'desc' }, { createdAt: 'desc' }] : [{ dueDate: 'asc' }, { createdAt: 'asc' }];
    const [totalItems, sum, rows] = await Promise.all([
      this.prisma.charge.count({ where }),
      this.prisma.charge.aggregate({ where, _sum: { amountCents: true } }),
      this.prisma.charge.findMany({ where, orderBy, include: CHARGE_INCLUDE,
        skip: (query.page - 1) * query.pageSize, take: query.pageSize }),
    ]);
    return {
      items: await this.serializeCharges(this.prisma, organizationId, rows, ctx.today),
      totalItems, totalCents: sum._sum.amountCents ?? 0, today: ctx.today, timezone: ctx.tz,
    };
  }

  private async chargeById(db: Db, organizationId: string, id: string, today: string): Promise<Charge> {
    const row = await db.charge.findFirst({ where: { organizationId, id }, include: CHARGE_INCLUDE });
    if (!row) throw new ApiException(HttpStatus.NOT_FOUND, 'NOT_FOUND', 'Cobrança não encontrada.');
    return (await this.serializeCharges(db, organizationId, [row], today))[0]!;
  }

  async createCharge(organizationId: string, unitHint: string | null, user: AuthenticatedUser, input: CreateChargeInput,
    meta: MutationMeta): Promise<Charge> {
    const ctx = await this.context(organizationId, unitHint);
    const member = await this.prisma.member.findFirst({ where: { organizationId, id: input.memberId, deletedAt: null }, select: { id: true } });
    if (!member) throw new ApiException(HttpStatus.NOT_FOUND, 'NOT_FOUND', 'Aluno não encontrado.');
    const row = await this.prisma.charge.create({ data: {
      organizationId, unitId: ctx.unitId, memberId: member.id, kind: 'OTHER', description: input.description,
      amountCents: input.amountCents, dueDate: businessDateToDateColumn(input.dueDate), createdByUserId: user.userId,
    } });
    await this.audit.record({ organizationId, unitId: ctx.unitId, actorUserId: user.userId, action: 'finance.charge_created',
      resourceType: 'charge', resourceId: row.id, metadata: { memberId: member.id, amountCents: input.amountCents }, ...meta });
    return this.chargeById(this.prisma, organizationId, row.id, ctx.today);
  }

  /**
   * Recebe a cobrança inteira, em qualquer forma, sem pedir para "abrir caixa": o recebimento entra no
   * dia de quem recebe (o dia começa sozinho, com o troco da regra) e aparece no "Fechar o dia" (ADR-025).
   */
  async receiveInTx(tx: Tx, organizationId: string, ctx: FinanceContext, user: AuthenticatedUser, chargeId: string,
    method: PaymentMethod, now = new Date()): Promise<{ charge: ChargeRow; payment: PaymentRow }> {
    await tx.$queryRaw`SELECT id FROM charges WHERE organization_id = ${organizationId} AND id = ${chargeId} FOR UPDATE`;
    const charge = await tx.charge.findFirst({ where: { organizationId, id: chargeId } });
    if (!charge) throw new ApiException(HttpStatus.NOT_FOUND, 'NOT_FOUND', 'Cobrança não encontrada.');
    if (charge.status === 'PAID') throw new ApiException(HttpStatus.CONFLICT, 'CONFLICT', 'Esta cobrança já foi paga.');
    if (charge.status === 'CANCELED') throw new ApiException(HttpStatus.CONFLICT, 'CONFLICT', 'Esta cobrança foi cancelada.');
    const session = await this.daySessionFor(tx, organizationId, ctx, user.userId);
    const payment = await tx.payment.create({ data: {
      organizationId, chargeId: charge.id, memberId: charge.memberId, method, amountCents: charge.amountCents,
      receivedAt: now, receivedByUserId: user.userId, cashSessionId: session.id,
    } });
    const updated = await tx.charge.update({ where: { id: charge.id }, data: { status: 'PAID', paidAt: now } });
    if (charge.kind === 'MEMBERSHIP' && charge.subscriptionId) await this.extendPeriod(tx, organizationId, charge.subscriptionId, ctx);
    return { charge: updated, payment };
  }

  async receive(organizationId: string, unitHint: string | null, user: AuthenticatedUser, chargeId: string, method: PaymentMethod,
    meta: MutationMeta): Promise<Charge> {
    const ctx = await this.context(organizationId, unitHint);
    const out = await this.prisma.$transaction((tx) => this.receiveInTx(tx, organizationId, ctx, user, chargeId, method));
    await this.audit.record({ organizationId, unitId: ctx.unitId, actorUserId: user.userId, action: 'finance.payment_received',
      resourceType: 'payment', resourceId: out.payment.id, ...meta,
      metadata: { chargeId, memberId: out.charge.memberId, method, amountCents: out.payment.amountCents } });
    return this.chargeById(this.prisma, organizationId, chargeId, ctx.today);
  }

  /** O aluno avisou que pagou, mas o Pix não está no extrato: tira o aviso e o app volta a oferecer o pagamento. */
  async dismissPixNotice(organizationId: string, unitHint: string | null, user: AuthenticatedUser, chargeId: string, meta: MutationMeta): Promise<Charge> {
    const ctx = await this.context(organizationId, unitHint);
    const cleared = await this.prisma.charge.updateMany({ where: { organizationId, id: chargeId, status: 'OPEN', pixNoticeAt: { not: null } }, data: { pixNoticeAt: null } });
    const charge = await this.chargeById(this.prisma, organizationId, chargeId, ctx.today);
    if (cleared.count) {
      await this.audit.record({ organizationId, unitId: ctx.unitId, actorUserId: user.userId, action: 'finance.pix_notice_dismissed',
        resourceType: 'charge', resourceId: chargeId, metadata: { memberId: charge.memberId }, ...meta });
    }
    return charge;
  }

  /** Cancelar = não cobrar. Mensalidade cancelada conta como abonada (o período vale). */
  async cancelCharge(organizationId: string, unitHint: string | null, user: AuthenticatedUser, chargeId: string, reason: string,
    meta: MutationMeta): Promise<Charge> {
    const ctx = await this.context(organizationId, unitHint);
    const row = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM charges WHERE organization_id = ${organizationId} AND id = ${chargeId} FOR UPDATE`;
      const charge = await tx.charge.findFirst({ where: { organizationId, id: chargeId } });
      if (!charge) throw new ApiException(HttpStatus.NOT_FOUND, 'NOT_FOUND', 'Cobrança não encontrada.');
      if (charge.status !== 'OPEN') {
        throw new ApiException(HttpStatus.CONFLICT, 'CONFLICT', charge.status === 'PAID'
          ? 'Cobrança paga não se cancela: estorne o pagamento antes.' : 'Esta cobrança já foi cancelada.');
      }
      const updated = await tx.charge.update({ where: { id: charge.id }, data: {
        status: 'CANCELED', canceledAt: new Date(), cancelReason: reason, canceledByUserId: user.userId } });
      if (charge.kind === 'MEMBERSHIP' && charge.subscriptionId) await this.extendPeriod(tx, organizationId, charge.subscriptionId, ctx);
      return updated;
    });
    await this.audit.record({ organizationId, unitId: ctx.unitId, actorUserId: user.userId, action: 'finance.charge_canceled',
      resourceType: 'charge', resourceId: row.id, metadata: { reason, amountCents: row.amountCents, memberId: row.memberId }, ...meta });
    return this.chargeById(this.prisma, organizationId, chargeId, ctx.today);
  }

  /** Estorno: o pagamento fica no histórico, a cobrança volta a ficar em aberto e a renovação paga deixa de valer. */
  async refund(organizationId: string, unitHint: string | null, user: AuthenticatedUser, paymentId: string, reason: string,
    meta: MutationMeta): Promise<Charge> {
    const ctx = await this.context(organizationId, unitHint);
    const now = new Date();
    const out = await this.prisma.$transaction(async (tx) => {
      const found = await tx.payment.findFirst({ where: { organizationId, id: paymentId }, select: { chargeId: true } });
      if (!found) throw new ApiException(HttpStatus.NOT_FOUND, 'NOT_FOUND', 'Pagamento não encontrado.');
      await tx.$queryRaw`SELECT id FROM charges WHERE organization_id = ${organizationId} AND id = ${found.chargeId} FOR UPDATE`;
      const payment = await tx.payment.findFirstOrThrow({ where: { id: paymentId } });
      if (payment.refundedAt) throw new ApiException(HttpStatus.CONFLICT, 'CONFLICT', 'Este pagamento já foi estornado.');
      // Dinheiro devolvido sai da gaveta de quem estorna, no dia dele
      const session = await this.daySessionFor(tx, organizationId, ctx, user.userId);
      await tx.payment.update({ where: { id: payment.id }, data: {
        refundedAt: now, refundReason: reason, refundedByUserId: user.userId, refundCashSessionId: session.id } });
      const charge = await tx.charge.update({ where: { id: payment.chargeId }, data: { status: 'OPEN', paidAt: null, pixNoticeAt: null } });
      if (charge.kind === 'MEMBERSHIP' && charge.subscriptionId && charge.periodStart) {
        const first = await tx.charge.findFirst({ where: { organizationId, subscriptionId: charge.subscriptionId, kind: 'MEMBERSHIP' },
          orderBy: { periodStart: 'asc' }, select: { id: true } });
        const sub = await tx.subscription.findFirst({ where: { organizationId, id: charge.subscriptionId } });
        const rollback = expiryInstant(dateColumnToBusinessDate(charge.periodStart), ctx.tz, ctx.rules.expirySecondOfDay);
        if (first && first.id !== charge.id && sub?.currentPeriodEnd && sub.currentPeriodEnd.getTime() > rollback.getTime()
          && ['ACTIVE', 'PAST_DUE'].includes(sub.status)) {
          await tx.subscription.update({ where: { id: sub.id }, data: { currentPeriodEnd: rollback } });
        }
      }
      return { payment, charge };
    });
    await this.audit.record({ organizationId, unitId: ctx.unitId, actorUserId: user.userId, action: 'finance.payment_refunded',
      resourceType: 'payment', resourceId: paymentId, ...meta,
      metadata: { chargeId: out.charge.id, amountCents: out.payment.amountCents, method: out.payment.method, reason } });
    return this.chargeById(this.prisma, organizationId, out.charge.id, ctx.today);
  }

  // ------------------------------------------------------------------ caixa

  /** Caixa que recebe os lançamentos de quem está logado: o próprio ou, sem caixa por pessoa, o da recepção. */
  async openSessionFor(db: Db, organizationId: string, ctx: FinanceContext, userId: string): Promise<CashSessionRow | null> {
    return db.cashSession.findFirst({
      where: { organizationId, status: 'OPEN', ...(ctx.rules.cashSessionPerUser ? { userId } : { unitId: ctx.unitId }) },
      orderBy: { openedAt: 'desc' },
    });
  }

  /**
   * O dia de quem está recebendo: o que estiver em aberto ou um novo, começando com o troco da regra
   * (`cashDrawerFloatCents`). Trava a unidade para dois recebimentos ao mesmo tempo não abrirem dois dias.
   */
  async daySessionFor(tx: Tx, organizationId: string, ctx: FinanceContext, userId: string): Promise<CashSessionRow> {
    const open = await this.openSessionFor(tx, organizationId, ctx, userId);
    if (open) return open;
    await tx.$queryRaw`SELECT id FROM units WHERE organization_id = ${organizationId} AND id = ${ctx.unitId} FOR UPDATE`;
    return (await this.openSessionFor(tx, organizationId, ctx, userId))
      ?? tx.cashSession.create({ data: { organizationId, unitId: ctx.unitId, userId, openingCents: ctx.rules.cashDrawerFloatCents } });
  }

  private async totalsFor(db: Db, organizationId: string, sessions: CashSessionRow[]): Promise<Map<string, CashTotals>> {
    const ids = sessions.map((s) => s.id);
    const out = new Map<string, CashTotals>();
    if (ids.length === 0) return out;
    const [payments, movements] = await Promise.all([
      db.payment.findMany({ where: { organizationId, OR: [{ cashSessionId: { in: ids } }, { refundCashSessionId: { in: ids } }] },
        select: { cashSessionId: true, refundCashSessionId: true, method: true, amountCents: true } }),
      db.cashMovement.findMany({ where: { organizationId, cashSessionId: { in: ids } }, select: { cashSessionId: true, type: true, amountCents: true } }),
    ]);
    for (const s of sessions) {
      const byMethod = zeroByMethod();
      let receivedCents = 0; let refundedCents = 0; let cashIn = 0; let cashOut = 0; let supplyCents = 0; let withdrawalCents = 0;
      for (const p of payments) {
        if (p.cashSessionId === s.id) { byMethod[p.method] += p.amountCents; receivedCents += p.amountCents; if (p.method === 'CASH') cashIn += p.amountCents; }
        if (p.refundCashSessionId === s.id) { byMethod[p.method] -= p.amountCents; refundedCents += p.amountCents; if (p.method === 'CASH') cashOut += p.amountCents; }
      }
      for (const m of movements) {
        if (m.cashSessionId !== s.id) continue;
        if (m.type === 'SUPPLY') supplyCents += m.amountCents; else withdrawalCents += m.amountCents;
      }
      out.set(s.id, { byMethod, receivedCents, refundedCents, supplyCents, withdrawalCents,
        expectedCashCents: expectedCash({ openingCents: s.openingCents, cashInCents: cashIn, cashRefundCents: cashOut, supplyCents, withdrawalCents }) });
    }
    return out;
  }

  private async serializeSessions(db: Db, organizationId: string, rows: CashSessionRow[]): Promise<CashSession[]> {
    const [totals, names] = await Promise.all([
      this.totalsFor(db, organizationId, rows), this.userNames(db, organizationId, rows.map((r) => r.userId)),
    ]);
    return rows.map((s) => ({
      id: s.id, userId: s.userId, userName: names.get(s.userId) ?? 'Usuário removido', status: s.status,
      openedAt: s.openedAt.toISOString(), openingCents: s.openingCents, closedAt: s.closedAt?.toISOString() ?? null,
      countedCents: s.countedCents, differenceCents: s.differenceCents, closeNote: s.closeNote,
      reopenedAt: s.reopenedAt?.toISOString() ?? null, reopenReason: s.reopenReason, alert: s.alert,
      totals: totals.get(s.id)!,
    }));
  }

  private async sessionDetail(db: Db, organizationId: string, row: CashSessionRow): Promise<CashSessionDetail> {
    const [base] = await this.serializeSessions(db, organizationId, [row]);
    const [payments, movements] = await Promise.all([
      db.payment.findMany({ where: { organizationId, OR: [{ cashSessionId: row.id }, { refundCashSessionId: row.id }] },
        include: { charge: { select: { description: true } }, member: { select: { fullName: true } } } }),
      db.cashMovement.findMany({ where: { organizationId, cashSessionId: row.id } }),
    ]);
    const names = await this.userNames(db, organizationId, [
      ...payments.flatMap((p) => [p.receivedByUserId, p.refundedByUserId]), ...movements.map((m) => m.createdByUserId),
    ]);
    const entries: CashEntry[] = [];
    for (const p of payments) {
      if (p.cashSessionId === row.id) entries.push({ id: `${p.id}:in`, at: p.receivedAt.toISOString(), type: 'RECEIPT', method: p.method,
        amountCents: p.amountCents, description: p.charge.description, memberName: p.member.fullName,
        byName: p.receivedByUserId ? names.get(p.receivedByUserId) ?? null : null });
      if (p.refundCashSessionId === row.id && p.refundedAt) entries.push({ id: `${p.id}:out`, at: p.refundedAt.toISOString(), type: 'REFUND',
        method: p.method, amountCents: -p.amountCents, description: `Estorno: ${p.charge.description}`, memberName: p.member.fullName,
        byName: p.refundedByUserId ? names.get(p.refundedByUserId) ?? null : null });
    }
    for (const m of movements) entries.push({ id: m.id, at: m.createdAt.toISOString(), type: m.type, method: 'CASH',
      amountCents: m.type === 'SUPPLY' ? m.amountCents : -m.amountCents, description: m.reason, memberName: null,
      byName: m.createdByUserId ? names.get(m.createdByUserId) ?? null : null });
    entries.sort((a, b) => b.at.localeCompare(a.at));
    return { ...base!, entries };
  }

  async myCash(organizationId: string, unitHint: string | null, user: AuthenticatedUser): Promise<MyCashResponse> {
    const ctx = await this.context(organizationId, unitHint);
    const current = await this.openSessionFor(this.prisma, organizationId, ctx, user.userId);
    const recent = await this.prisma.cashSession.findMany({
      where: { organizationId, status: 'CLOSED', ...(ctx.rules.cashSessionPerUser ? { userId: user.userId } : { unitId: ctx.unitId }) },
      orderBy: { openedAt: 'desc' }, take: 10,
    });
    return {
      current: current ? await this.sessionDetail(this.prisma, organizationId, current) : null,
      recent: await this.serializeSessions(this.prisma, organizationId, recent),
      perUser: ctx.rules.cashSessionPerUser,
    };
  }

  async openCash(organizationId: string, unitHint: string | null, user: AuthenticatedUser, openingCents: number,
    meta: MutationMeta): Promise<MyCashResponse> {
    const ctx = await this.context(organizationId, unitHint);
    const row = await this.prisma.$transaction(async (tx) => {
      // Serializa aberturas da mesma academia (a regra "um por pessoa" também tem índice único no banco)
      await tx.$queryRaw`SELECT id FROM units WHERE organization_id = ${organizationId} AND id = ${ctx.unitId} FOR UPDATE`;
      const existing = await this.openSessionFor(tx, organizationId, ctx, user.userId);
      if (existing) {
        throw new ApiException(HttpStatus.CONFLICT, 'CONFLICT', ctx.rules.cashSessionPerUser
          ? 'Você já tem um caixa aberto.' : 'O caixa da recepção já está aberto.');
      }
      return tx.cashSession.create({ data: { organizationId, unitId: ctx.unitId, userId: user.userId, openingCents } });
    });
    await this.audit.record({ organizationId, unitId: ctx.unitId, actorUserId: user.userId, action: 'cash.opened',
      resourceType: 'cash_session', resourceId: row.id, metadata: { openingCents }, ...meta });
    return this.myCash(organizationId, unitHint, user);
  }

  async addMovement(organizationId: string, unitHint: string | null, user: AuthenticatedUser, input: CashMovementInput,
    meta: MutationMeta): Promise<MyCashResponse> {
    const ctx = await this.context(organizationId, unitHint);
    const row = await this.prisma.$transaction(async (tx) => {
      const session = await this.daySessionFor(tx, organizationId, ctx, user.userId);
      await tx.$queryRaw`SELECT id FROM cash_sessions WHERE id = ${session.id} FOR UPDATE`;
      if (input.type === 'WITHDRAWAL') {
        const totals = (await this.totalsFor(tx, organizationId, [session])).get(session.id)!;
        if (input.amountCents > totals.expectedCashCents) {
          throw new ApiException(HttpStatus.BAD_REQUEST, 'VALIDATION_ERROR',
            `A sangria passa do dinheiro que deveria estar na gaveta (${brl(totals.expectedCashCents)}).`,
            [{ field: 'amountCents', code: 'withdrawal_exceeds_cash', message: 'Valor maior que o dinheiro do caixa.' }]);
        }
      }
      return tx.cashMovement.create({ data: { organizationId, cashSessionId: session.id, type: input.type,
        amountCents: input.amountCents, reason: input.reason, createdByUserId: user.userId } });
    });
    await this.audit.record({ organizationId, unitId: ctx.unitId, actorUserId: user.userId, action: 'cash.movement',
      resourceType: 'cash_session', resourceId: row.cashSessionId, metadata: { type: input.type, amountCents: input.amountCents, reason: input.reason }, ...meta });
    return this.myCash(organizationId, unitHint, user);
  }

  async closeCash(organizationId: string, unitHint: string | null, user: AuthenticatedUser, countedCents: number, note: string | null,
    meta: MutationMeta): Promise<{ session: CashSession; differenceCents: number }> {
    const ctx = await this.context(organizationId, unitHint);
    const isManager = user.permissions.includes(PERMISSIONS.FINANCE_READ);
    const row = await this.prisma.$transaction(async (tx) => {
      const session = await this.openSessionFor(tx, organizationId, ctx, user.userId);
      if (!session) throw new ApiException(HttpStatus.CONFLICT, 'CONFLICT', 'Você ainda não recebeu nada neste dia: não há o que fechar.');
      await tx.$queryRaw`SELECT id FROM cash_sessions WHERE id = ${session.id} FOR UPDATE`;
      const totals = (await this.totalsFor(tx, organizationId, [session])).get(session.id)!;
      const difference = countedCents - totals.expectedCashCents;
      if (difference !== 0 && ctx.rules.cashDifferenceBlocksClose && !isManager) {
        throw new ApiException(HttpStatus.CONFLICT, 'CONFLICT',
          `A contagem não bate com o esperado (diferença de ${brl(difference)}). Conte de novo ou chame o gerente.`,
          [{ field: 'countedCents', code: 'cash_difference', message: brl(difference) }]);
      }
      return tx.cashSession.update({ where: { id: session.id }, data: {
        status: 'CLOSED', closedAt: new Date(), closedByUserId: user.userId, countedCents, expectedCents: totals.expectedCashCents,
        differenceCents: difference, closeNote: note, alert: difference !== 0 && ctx.rules.cashDifferenceAlertsManager,
      } });
    });
    await this.audit.record({ organizationId, unitId: ctx.unitId, actorUserId: user.userId, action: 'cash.closed',
      resourceType: 'cash_session', resourceId: row.id, ...meta,
      metadata: { countedCents, expectedCents: row.expectedCents, differenceCents: row.differenceCents } });
    const [session] = await this.serializeSessions(this.prisma, organizationId, [row]);
    return { session: session!, differenceCents: row.differenceCents ?? 0 };
  }

  async listSessions(organizationId: string, unitHint: string | null, query: { from?: string; to?: string; page: number; pageSize: number }):
    Promise<CashSessionListResponse> {
    const ctx = await this.context(organizationId, unitHint);
    const where: Prisma.CashSessionWhereInput = {
      organizationId,
      ...(query.from || query.to ? { openedAt: {
        ...(query.from ? { gte: startOfBusinessDay(query.from, ctx.tz) } : {}),
        ...(query.to ? { lt: startOfBusinessDay(addDays(query.to, 1), ctx.tz) } : {}),
      } } : {}),
    };
    const [totalItems, rows] = await Promise.all([
      this.prisma.cashSession.count({ where }),
      this.prisma.cashSession.findMany({ where, orderBy: [{ status: 'desc' }, { openedAt: 'desc' }],
        skip: (query.page - 1) * query.pageSize, take: query.pageSize }),
    ]);
    return { items: await this.serializeSessions(this.prisma, organizationId, rows), totalItems };
  }

  /** Detalhe de um caixa: o próprio, ou qualquer um para quem tem o financeiro geral. */
  async getSession(organizationId: string, user: AuthenticatedUser, id: string): Promise<CashSessionDetail> {
    const row = await this.prisma.cashSession.findFirst({ where: { organizationId, id } });
    if (!row || (row.userId !== user.userId && !user.permissions.includes(PERMISSIONS.FINANCE_READ))) {
      throw new ApiException(HttpStatus.NOT_FOUND, 'NOT_FOUND', 'Caixa não encontrado.');
    }
    return this.sessionDetail(this.prisma, organizationId, row);
  }

  async reopen(organizationId: string, unitHint: string | null, user: AuthenticatedUser, id: string, reason: string,
    meta: MutationMeta): Promise<CashSessionDetail> {
    const ctx = await this.context(organizationId, unitHint);
    const isManager = user.permissions.includes(PERMISSIONS.FINANCE_READ);
    const row = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM units WHERE organization_id = ${organizationId} AND id = ${ctx.unitId} FOR UPDATE`;
      const session = await tx.cashSession.findFirst({ where: { organizationId, id } });
      if (!session || (session.userId !== user.userId && !isManager)) {
        throw new ApiException(HttpStatus.NOT_FOUND, 'NOT_FOUND', 'Caixa não encontrado.');
      }
      if (ctx.rules.closedCashReopenRequiresManager && !isManager) {
        throw new ApiException(HttpStatus.FORBIDDEN, 'FORBIDDEN', 'Só o gerente ou o dono reabre um caixa fechado.');
      }
      if (session.status !== 'CLOSED') throw new ApiException(HttpStatus.CONFLICT, 'CONFLICT', 'Este caixa já está aberto.');
      const other = await this.openSessionFor(tx, organizationId, ctx, session.userId);
      if (other) {
        throw new ApiException(HttpStatus.CONFLICT, 'CONFLICT', ctx.rules.cashSessionPerUser
          ? 'Essa pessoa já tem outro caixa aberto: feche-o antes de reabrir este.' : 'Já há um caixa aberto na recepção.');
      }
      return tx.cashSession.update({ where: { id }, data: {
        status: 'OPEN', closedAt: null, closedByUserId: null, countedCents: null, expectedCents: null, differenceCents: null,
        alert: false, reopenedAt: new Date(), reopenedByUserId: user.userId, reopenReason: reason,
      } });
    });
    await this.audit.record({ organizationId, unitId: ctx.unitId, actorUserId: user.userId, action: 'cash.reopened',
      resourceType: 'cash_session', resourceId: id, metadata: { reason, ownerUserId: row.userId }, ...meta });
    return this.sessionDetail(this.prisma, organizationId, row);
  }

  // ------------------------------------------------------------------ relatório do mês

  async monthlyReport(organizationId: string, unitHint: string | null, month: string): Promise<MonthlyReport> {
    await this.syncRenewals(organizationId);
    const ctx = await this.context(organizationId, unitHint);
    const first = `${month}-01`;
    const next = addMonths(first, 1, 1);
    const from = startOfBusinessDay(first, ctx.tz);
    const to = startOfBusinessDay(next, ctx.tz);
    const todayCol = businessDateToDateColumn(ctx.today);

    const [received, refunded, dueRows, overdue, sales, cancels, sessions] = await Promise.all([
      this.prisma.payment.findMany({ where: { organizationId, receivedAt: { gte: from, lt: to } },
        select: { amountCents: true, method: true, receivedAt: true, charge: { select: { kind: true } } } }),
      this.prisma.payment.findMany({ where: { organizationId, refundedAt: { gte: from, lt: to } },
        select: { amountCents: true, method: true, refundedAt: true, charge: { select: { kind: true } } } }),
      this.prisma.charge.findMany({ where: { organizationId, status: { not: 'CANCELED' },
        dueDate: { gte: businessDateToDateColumn(first), lt: businessDateToDateColumn(next) } },
        select: { amountCents: true, status: true, dueDate: true } }),
      this.prisma.charge.findMany({ where: { organizationId, status: 'OPEN', dueDate: { lt: todayCol } }, select: { memberId: true, amountCents: true } }),
      this.prisma.subscription.count({ where: { organizationId, deletedAt: null, createdAt: { gte: from, lt: to }, importedAt: null, discountStatus: { not: 'REJECTED' } } }),
      this.prisma.subscription.findMany({ where: { organizationId, status: 'CANCELED', canceledAt: { gte: from, lt: to },
        NOT: { cancelReason: { startsWith: 'DISCOUNT_REJECTED' } } }, select: { cancelReason: true } }),
      this.prisma.cashSession.findMany({ where: { organizationId, openedAt: { gte: from, lt: to } },
        select: { userId: true, differenceCents: true, alert: true } }),
    ]);

    const byMethod = zeroByMethod();
    const byKind: Record<ChargeKind, number> = { MEMBERSHIP: 0, ENROLLMENT_FEE: 0, CANCELLATION_FEE: 0, OTHER: 0 };
    const daily = new Map<string, number>();
    let receivedCents = 0; let refundedCents = 0;
    for (const p of received) {
      receivedCents += p.amountCents; byMethod[p.method] += p.amountCents; byKind[p.charge.kind] += p.amountCents;
      const d = businessDateOf(p.receivedAt, ctx.tz); daily.set(d, (daily.get(d) ?? 0) + p.amountCents);
    }
    for (const p of refunded) {
      refundedCents += p.amountCents; byMethod[p.method] -= p.amountCents; byKind[p.charge.kind] -= p.amountCents;
      const d = businessDateOf(p.refundedAt!, ctx.tz); daily.set(d, (daily.get(d) ?? 0) - p.amountCents);
    }
    const days: Array<{ date: string; cents: number }> = [];
    for (let d = first; d < next; d = addDays(d, 1)) days.push({ date: d, cents: daily.get(d) ?? 0 });

    const due = { totalCents: 0, paidCents: 0, openCents: 0, overdueCents: 0, count: dueRows.length, paidCount: 0, overdueCount: 0 };
    for (const c of dueRows) {
      due.totalCents += c.amountCents;
      if (c.status === 'PAID') { due.paidCents += c.amountCents; due.paidCount += 1; continue; }
      due.openCents += c.amountCents;
      if (c.dueDate.getTime() < todayCol.getTime()) { due.overdueCents += c.amountCents; due.overdueCount += 1; }
    }

    const reasonLabel = new Map(ctx.rules.cancellationReasons.map((r) => [r.code, r.label]));
    const cancelCounts = new Map<string, number>();
    for (const c of cancels) {
      const code = (c.cancelReason ?? '').split(':')[0]!.trim();
      const label = reasonLabel.get(code) ?? (code || 'Sem motivo');
      cancelCounts.set(label, (cancelCounts.get(label) ?? 0) + 1);
    }

    const names = await this.userNames(this.prisma, organizationId, sessions.map((s) => s.userId));
    const cashByUser = new Map<string, { userName: string; sessions: number; differenceCents: number; alerts: number }>();
    for (const s of sessions) {
      const entry = cashByUser.get(s.userId) ?? { userName: names.get(s.userId) ?? 'Usuário removido', sessions: 0, differenceCents: 0, alerts: 0 };
      entry.sessions += 1; entry.differenceCents += s.differenceCents ?? 0; if (s.alert) entry.alerts += 1;
      cashByUser.set(s.userId, entry);
    }

    return {
      month, timezone: ctx.tz,
      received: { netCents: receivedCents - refundedCents, receivedCents, refundedCents, count: received.length, byMethod, byKind, daily: days },
      due,
      overdueNow: { members: new Set(overdue.map((o) => o.memberId)).size, cents: overdue.reduce((sum, o) => sum + o.amountCents, 0) },
      sales,
      cancellations: [...cancelCounts.entries()].map(([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count),
      cash: [...cashByUser.values()].sort((a, b) => a.userName.localeCompare(b.userName, 'pt-BR')),
    };
  }
}
