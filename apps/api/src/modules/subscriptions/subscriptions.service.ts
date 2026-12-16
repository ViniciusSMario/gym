import { HttpStatus, Injectable } from '@nestjs/common';
import type { Prisma, Subscription as SubscriptionRow } from '@prisma/client';
import {
  PERMISSIONS, type BusinessRuleValues, type CancelSubscriptionInput, type CancelSubscriptionResponse,
  type FreezeResult, type PendingDiscountList, type ReviewDiscountInput,
  type SellPlanInput, type SellPlanResponse,
} from '@shapeiro/contracts';
import { z } from 'zod';
import { FreezeSubscriptionSchema, UnfreezeSubscriptionSchema } from '@shapeiro/contracts';
import { ApiException } from '../../common/exceptions/api.exception';
import {
  addDays, ageOn, businessDateOf, businessDateToDateColumn, dateColumnToBusinessDate, diffDays,
  expiryInstant, startOfBusinessDay,
} from '../../common/utils/business-time';
import type { AuthenticatedUser } from '../../common/types/request-context';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { BusinessRulesService } from '../business-rules/business-rules.service';
import { FinanceService } from '../finance/finance.service';
import type { MutationMeta } from '../members/members.service';
import {
  decideDiscount, earlyTerminationFeeCents, evaluateFreeze, periodEndDate,
  resolveCancellationReason,
} from './subscription-rules';
import { serializeSubscription } from './subscription.serializer';

type Tx = Prisma.TransactionClient;
export type FreezeInput = z.infer<typeof FreezeSubscriptionSchema>;
export type UnfreezeInput = z.infer<typeof UnfreezeSubscriptionSchema>;

@Injectable()
export class SubscriptionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rules: BusinessRulesService,
    private readonly audit: AuditService,
    private readonly finance: FinanceService,
  ) {}

  private isSupervisor(user: AuthenticatedUser): boolean {
    return user.permissions.includes(PERMISSIONS.SUBSCRIPTIONS_DISCOUNT_APPROVE);
  }

  private timeZoneFor(rules: BusinessRuleValues, unitTz: string, orgTz: string): string {
    return rules.businessTimezoneSource === 'ORGANIZATION' ? orgTz : unitTz;
  }

  private assertUnitAccess(user: AuthenticatedUser, unitId: string) {
    if (!user.allUnitsAccess && !user.accessibleUnitIds.includes(unitId)) {
      throw new ApiException(HttpStatus.FORBIDDEN, 'UNIT_ACCESS_DENIED', 'Sem acesso a esta unidade.');
    }
  }

  // ------------------------------------------------------------------ §5 venda

  async sell(organizationId: string, user: AuthenticatedUser, input: SellPlanInput, meta: MutationMeta): Promise<SellPlanResponse> {
    this.assertUnitAccess(user, input.unitId);
    const now = new Date();
    const result = await this.prisma.$transaction(async (tx) => {
      // Trava o aluno: duas vendas simultâneas para a mesma pessoa não passam juntas
      await tx.$queryRaw`SELECT id FROM members WHERE organization_id = ${organizationId} AND id = ${input.memberId} FOR UPDATE`;
      const [org, unit, member, plan] = await Promise.all([
        tx.organization.findUniqueOrThrow({ where: { id: organizationId }, select: { name: true, timezone: true } }),
        tx.unit.findFirst({ where: { organizationId, id: input.unitId, deletedAt: null, isActive: true } }),
        tx.member.findFirst({ where: { organizationId, id: input.memberId, deletedAt: null }, include: { legalGuardianMember: { select: { fullName: true } } } }),
        tx.plan.findFirst({ where: { organizationId, id: input.planId, deletedAt: null } }),
      ]);
      if (!unit) throw new ApiException(HttpStatus.BAD_REQUEST, 'VALIDATION_ERROR', 'Unidade inválida ou inativa.',
        [{ field: 'unitId', code: 'invalid_unit', message: 'Unidade não encontrada.' }]);
      if (!member) throw new ApiException(HttpStatus.NOT_FOUND, 'NOT_FOUND', 'Aluno não encontrado.');
      if (!plan || !plan.isActive) throw new ApiException(HttpStatus.BAD_REQUEST, 'VALIDATION_ERROR', 'Plano inválido ou inativo.',
        [{ field: 'planId', code: 'invalid_plan', message: 'Plano não encontrado.' }]);
      if (member.status === 'BLOCKED') {
        throw new ApiException(HttpStatus.CONFLICT, 'CONFLICT', 'Aluno bloqueado: desbloqueie antes de vender um plano.');
      }

      const rules = await this.rules.resolve(organizationId, unit.id, tx);
      if (rules.restrictPlanSaleToUnit && plan.unitId && plan.unitId !== unit.id) {
        throw new ApiException(HttpStatus.CONFLICT, 'CONFLICT', 'Este plano é vendido só em outra unidade.',
          [{ field: 'planId', code: 'plan_other_unit', message: 'Plano de outra unidade (§12).' }]);
      }
      const tz = this.timeZoneFor(rules, unit.timezone, org.timezone);
      const today = businessDateOf(now, tz);

      // Menor de idade: exige um responsável legal cadastrado (§14)
      if (rules.requireGuardianForMinors && member.birthDate) {
        const age = ageOn(dateColumnToBusinessDate(member.birthDate), today);
        if (age < rules.minorAgeYears) {
          const guardianName = member.legalGuardianMember?.fullName ?? member.legalGuardianName;
          if (!guardianName) {
            throw new ApiException(HttpStatus.CONFLICT, 'CONFLICT', 'Aluno menor de idade sem responsável legal cadastrado.',
              [{ field: 'memberId', code: 'guardian_required', message: 'Cadastre o responsável antes da venda.' }]);
          }
        }
      }

      // Uma assinatura vigente por aluno; reativar/renovar é venda nova ligada à anterior (§6)
      const current = await tx.subscription.findMany({
        where: {
          organizationId, memberId: member.id, deletedAt: null,
          status: { in: ['PENDING', 'ACTIVE', 'PAST_DUE', 'FROZEN'] },
          OR: [{ currentPeriodEnd: null }, { currentPeriodEnd: { gte: now } }],
        },
        select: { id: true },
      });
      if (input.previousSubscriptionId) {
        const previous = await tx.subscription.findFirst({ where: { organizationId, id: input.previousSubscriptionId, memberId: member.id, deletedAt: null } });
        if (!previous) throw new ApiException(HttpStatus.BAD_REQUEST, 'VALIDATION_ERROR', 'Assinatura anterior não encontrada para este aluno.',
          [{ field: 'previousSubscriptionId', code: 'invalid_previous', message: 'Assinatura anterior inválida.' }]);
      }
      if (current.length > 0) {
        throw new ApiException(HttpStatus.CONFLICT, 'CONFLICT',
          'O aluno já tem um plano vigente. Cancele-o ou espere o fim do período para vender outro; troca de plano ainda não está disponível.',
          [{ field: 'memberId', code: 'active_subscription', message: 'Aluno com plano vigente.' }]);
      }

      if (rules.subscriptionStartPolicy === 'SALE_DATE' && input.startsAt) {
        throw new ApiException(HttpStatus.BAD_REQUEST, 'VALIDATION_ERROR', 'Nesta academia o plano começa no dia da venda.',
          [{ field: 'startsAt', code: 'start_is_sale_date', message: 'Data de início não editável.' }]);
      }
      const startsAt = input.startsAt ? new Date(input.startsAt) : now;
      const startDate = businessDateOf(startsAt, tz);
      if (diffDays(today, startDate) < 0) {
        throw new ApiException(HttpStatus.BAD_REQUEST, 'VALIDATION_ERROR', 'O plano não pode começar no passado.',
          [{ field: 'startsAt', code: 'start_in_past', message: 'Início anterior a hoje.' }]);
      }
      const billingDay = Number(startDate.slice(8, 10));
      const dueDate = periodEndDate(plan, startDate, billingDay, rules);
      const currentPeriodEnd = expiryInstant(dueDate, tz, rules.expirySecondOfDay);

      const discount = decideDiscount({
        priceCents: plan.priceCents, discountCents: input.discountCents ?? 0,
        enrollmentFeeCents: plan.enrollmentFeeCents, enrollmentFeeDiscountCents: input.enrollmentFeeDiscountCents ?? 0,
      }, rules, this.isSupervisor(user));
      const pending = discount.status === 'PENDING';
      const hasDiscount = discount.status !== 'NONE';

      const subscription = await tx.subscription.create({
        data: {
          organizationId, unitId: unit.id, memberId: member.id, planId: plan.id,
          previousSubscriptionId: input.previousSubscriptionId ?? null,
          status: pending ? 'PENDING' : 'ACTIVE',
          priceCents: plan.priceCents, discountCents: input.discountCents ?? 0, finalPriceCents: discount.finalPriceCents,
          enrollmentFeeCents: plan.enrollmentFeeCents, enrollmentFeeDiscountCents: input.enrollmentFeeDiscountCents ?? 0,
          discountReason: hasDiscount ? input.discountReason ?? null : null,
          discountStatus: discount.status,
          discountGivenByUserId: hasDiscount ? user.userId : null,
          discountApprovedByUserId: discount.status === 'APPROVED' ? user.userId : null,
          currency: plan.currency, billingDay, startsAt,
          endsAt: plan.autoRenew ? null : currentPeriodEnd,
          currentPeriodStart: startOfBusinessDay(startDate, tz), currentPeriodEnd, autoRenew: plan.autoRenew,
        },
      });
      if (!pending) await tx.member.update({ where: { id: member.id }, data: { status: 'ACTIVE' } });
      const totalDiscount = (input.discountCents ?? 0) + (input.enrollmentFeeDiscountCents ?? 0);

      // Mensalidade do 1º período e taxa de matrícula viram cobranças (Fase 8); venda pendente só gera na aprovação
      let receivedCents = 0;
      if (!pending) {
        const charges = await this.finance.createSaleCharges(tx, {
          organizationId, unitId: unit.id, memberId: member.id, subscriptionId: subscription.id, planName: plan.name,
          startDate, periodEnd: dueDate, membershipCents: discount.finalPriceCents, enrollmentFeeCents: discount.feeFinalCents,
          userId: user.userId,
        });
        if (input.receivePayment && charges.length > 0) {
          const ctx = { unitId: unit.id, tz, rules, today };
          for (const charge of charges) {
            const out = await this.finance.receiveInTx(tx, organizationId, ctx, user, charge.id, input.paymentMethod, now);
            receivedCents += out.payment.amountCents;
          }
        }
      }
      return { subscription, discount, totalDiscount, receivedCents };
    });

    await this.audit.record({
      organizationId, unitId: input.unitId, actorUserId: user.userId, action: 'subscription.sold',
      resourceType: 'subscription', resourceId: result.subscription.id, ...meta,
      metadata: { memberId: input.memberId, planId: input.planId, discountStatus: result.discount.status,
        discountPercent: Math.round(result.discount.percent * 100) / 100, paymentMethod: input.paymentMethod,
        receivedCents: result.receivedCents },
    });
    return {
      subscription: serializeSubscription(result.subscription),
      discount: { status: result.discount.status, percent: result.discount.percent, totalCents: result.totalDiscount },
      receivedCents: result.receivedCents,
    };
  }

  // ------------------------------------------------------------------ §7 desconto

  async pendingDiscounts(organizationId: string, user: AuthenticatedUser): Promise<PendingDiscountList> {
    const rows = await this.prisma.subscription.findMany({
      where: {
        organizationId, deletedAt: null, status: 'PENDING', discountStatus: 'PENDING',
        ...(user.allUnitsAccess ? {} : { unitId: { in: user.accessibleUnitIds } }),
      },
      include: {
        member: { select: { fullName: true } }, plan: { select: { name: true } },
        discountGivenByUser: { select: { fullName: true, displayName: true } },
        enrollments: { where: { deletedAt: null }, select: { enrollmentFeeCents: true, discountCents: true }, take: 1 },
      },
      orderBy: { createdAt: 'asc' },
    });
    return {
      items: rows.map((s) => ({
        subscriptionId: s.id, memberId: s.memberId, memberName: s.member.fullName, planName: s.plan.name,
        priceCents: s.priceCents, discountCents: s.discountCents,
        enrollmentFeeCents: s.enrollments[0]?.enrollmentFeeCents ?? 0,
        enrollmentFeeDiscountCents: s.enrollments[0]?.discountCents ?? 0,
        discountReason: s.discountReason,
        givenByName: s.discountGivenByUser?.displayName || s.discountGivenByUser?.fullName || null,
        createdAt: s.createdAt.toISOString(),
      })),
    };
  }

  private async lockSubscription(tx: Tx, organizationId: string, user: AuthenticatedUser, subscriptionId: string) {
    await tx.$queryRaw`SELECT id FROM subscriptions WHERE organization_id = ${organizationId} AND id = ${subscriptionId} FOR UPDATE`;
    const sub = await tx.subscription.findFirst({
      where: { organizationId, id: subscriptionId, deletedAt: null },
      include: { unit: { select: { timezone: true } }, plan: { select: { freezeMaxDays: true, name: true } },
        organization: { select: { timezone: true } } },
    });
    if (!sub) throw new ApiException(HttpStatus.NOT_FOUND, 'NOT_FOUND', 'Assinatura não encontrada.');
    this.assertUnitAccess(user, sub.unitId);
    const rules = await this.rules.resolve(organizationId, sub.unitId, tx);
    const tz = this.timeZoneFor(rules, sub.unit.timezone, sub.organization.timezone);
    return { sub, rules, tz };
  }

  async reviewDiscount(organizationId: string, user: AuthenticatedUser, subscriptionId: string, input: ReviewDiscountInput,
    meta: MutationMeta): Promise<SellPlanResponse['subscription']> {
    const now = new Date();
    const updated = await this.prisma.$transaction(async (tx) => {
      const { sub, rules, tz } = await this.lockSubscription(tx, organizationId, user, subscriptionId);
      if (sub.status !== 'PENDING' || sub.discountStatus !== 'PENDING') {
        throw new ApiException(HttpStatus.CONFLICT, 'CONFLICT', 'Esta venda não tem desconto aguardando aprovação.');
      }
      if (input.decision === 'APPROVE') {
        // Aprovado depois do dia da venda: o período começa na aprovação, sem o aluno perder dias
        let period: Partial<SubscriptionRow> = {};
        if (sub.startsAt.getTime() < now.getTime() && businessDateOf(sub.startsAt, tz) !== businessDateOf(now, tz)) {
          const plan = await tx.plan.findUniqueOrThrow({ where: { id: sub.planId } });
          const startDate = businessDateOf(now, tz);
          const billingDay = Number(startDate.slice(8, 10));
          const end = expiryInstant(periodEndDate(plan, startDate, billingDay, rules), tz, rules.expirySecondOfDay);
          period = { startsAt: now, billingDay, currentPeriodStart: startOfBusinessDay(startDate, tz), currentPeriodEnd: end,
            endsAt: sub.autoRenew ? null : end };
        }
        const row = await tx.subscription.update({
          where: { id: sub.id },
          data: { ...period, status: 'ACTIVE', discountStatus: 'APPROVED', discountApprovedByUserId: user.userId },
        });
        await tx.member.updateMany({ where: { organizationId, id: sub.memberId, status: { not: 'BLOCKED' } }, data: { status: 'ACTIVE' } });
        const plan = await tx.plan.findUniqueOrThrow({ where: { id: sub.planId }, select: { name: true } });
        await this.finance.createSaleCharges(tx, {
          organizationId, unitId: row.unitId, memberId: row.memberId, subscriptionId: row.id, planName: plan.name,
          startDate: businessDateOf(row.currentPeriodStart ?? row.startsAt, tz), periodEnd: businessDateOf(row.currentPeriodEnd!, tz),
          membershipCents: row.finalPriceCents,
          enrollmentFeeCents: Math.max(0, row.enrollmentFeeCents - row.enrollmentFeeDiscountCents),
          userId: user.userId,
        });
        return row;
      }
      const reason = `DISCOUNT_REJECTED${input.note ? `: ${input.note}` : ''}`;
      const row = await tx.subscription.update({
        where: { id: sub.id },
        data: { status: 'CANCELED', discountStatus: 'REJECTED', discountApprovedByUserId: user.userId,
          canceledAt: now, cancelReason: reason, autoRenew: false },
      });
      return row;
    });
    await this.audit.record({ organizationId, unitId: updated.unitId, actorUserId: user.userId,
      action: input.decision === 'APPROVE' ? 'subscription.discount_approved' : 'subscription.discount_rejected',
      resourceType: 'subscription', resourceId: updated.id, metadata: { note: input.note ?? null }, ...meta });
    return serializeSubscription(updated);
  }

  // ------------------------------------------------------------------ §8 congelamento

  async freeze(organizationId: string, user: AuthenticatedUser, subscriptionId: string, input: FreezeInput, meta: MutationMeta): Promise<FreezeResult> {
    const now = new Date();
    const out = await this.prisma.$transaction(async (tx) => {
      const { sub, rules, tz } = await this.lockSubscription(tx, organizationId, user, subscriptionId);
      if (!['ACTIVE', 'PAST_DUE', 'FROZEN'].includes(sub.status) || !sub.currentPeriodEnd) {
        throw new ApiException(HttpStatus.CONFLICT, 'CONFLICT', 'Só é possível congelar um plano ativo.');
      }
      const today = businessDateOf(now, tz);
      if (input.startsAt < today) {
        throw new ApiException(HttpStatus.BAD_REQUEST, 'VALIDATION_ERROR', 'O congelamento não pode começar no passado.',
          [{ field: 'startsAt', code: 'start_in_past', message: 'Início anterior a hoje.' }]);
      }
      const freezes = await tx.subscriptionFreeze.findMany({ where: { organizationId, subscriptionId: sub.id } });
      const overlapping = freezes.find((f) => {
        const end = dateColumnToBusinessDate(f.actualEndedAt ?? f.endsAt);
        return f.usedDays !== 0 && dateColumnToBusinessDate(f.startsAt) <= input.endsAt && end >= input.startsAt;
      });
      if (overlapping) {
        throw new ApiException(HttpStatus.CONFLICT, 'CONFLICT', 'Já existe um congelamento nesse período.');
      }
      const evaluation = evaluateFreeze(rules, sub.plan.freezeMaxDays, businessDateOf(sub.startsAt, tz),
        freezes.map((f) => ({
          startsAt: dateColumnToBusinessDate(f.startsAt), days: f.days, usedDays: f.usedDays,
          actualEndedAt: f.actualEndedAt ? dateColumnToBusinessDate(f.actualEndedAt) : null,
        })), input.startsAt, input.endsAt);
      if (evaluation.exceedsLimits && !this.isSupervisor(user)) {
        const labels: Record<string, string> = {
          min_days: `mínimo de ${rules.freezeMinDaysPerRequest} dias por pedido`,
          max_days_per_year: `máximo de ${evaluation.maxDaysPerYear} dias por ano (restam ${evaluation.remainingDays})`,
          max_requests_per_year: `máximo de ${rules.freezeMaxRequestsPerYear} pedidos por ano`,
        };
        throw new ApiException(HttpStatus.FORBIDDEN, 'FORBIDDEN',
          `Fora do limite da academia (${evaluation.violations.map((v) => labels[v]).join('; ')}). Só o gerente ou o dono pode liberar.`,
          evaluation.violations.map((v) => ({ field: 'endsAt', code: v, message: labels[v] ?? v })));
      }
      await tx.subscriptionFreeze.create({
        data: { organizationId, subscriptionId: sub.id, startsAt: businessDateToDateColumn(input.startsAt),
          endsAt: businessDateToDateColumn(input.endsAt), days: evaluation.requestedDays, reason: input.reason,
          registeredByUserId: user.userId },
      });
      // Os dias congelados estendem o vencimento: o aluno não perde dias pagos
      const dueDate = businessDateOf(sub.currentPeriodEnd, tz);
      const newEnd = expiryInstant(addDays(dueDate, evaluation.requestedDays), tz, rules.expirySecondOfDay);
      const startsNow = input.startsAt === today;
      const row = await tx.subscription.update({
        where: { id: sub.id },
        data: {
          currentPeriodEnd: newEnd, endsAt: sub.endsAt ? newEnd : null,
          frozenAt: startOfBusinessDay(input.startsAt, tz), frozenUntil: expiryInstant(input.endsAt, tz, rules.expirySecondOfDay),
          ...(startsNow ? { status: 'FROZEN' as const } : {}),
        },
      });
      return { row, evaluation };
    });
    await this.audit.record({ organizationId, unitId: out.row.unitId, actorUserId: user.userId, action: 'subscription.frozen',
      resourceType: 'subscription', resourceId: out.row.id, ...meta,
      metadata: { startsAt: input.startsAt, endsAt: input.endsAt, days: out.evaluation.requestedDays,
        overLimit: out.evaluation.exceedsLimits, reason: input.reason } });
    return {
      subscription: serializeSubscription(out.row), freezeDays: out.evaluation.requestedDays,
      remainingDaysInYear: Math.max(0, out.evaluation.remainingDays - out.evaluation.requestedDays),
    };
  }

  /** Descongelar antes da data devolve ao saldo os dias não usados (§8). */
  async unfreeze(organizationId: string, user: AuthenticatedUser, subscriptionId: string, input: UnfreezeInput, meta: MutationMeta) {
    const now = new Date();
    const out = await this.prisma.$transaction(async (tx) => {
      const { sub, rules, tz } = await this.lockSubscription(tx, organizationId, user, subscriptionId);
      const today = businessDateOf(now, tz);
      const open = (await tx.subscriptionFreeze.findMany({
        where: { organizationId, subscriptionId: sub.id, actualEndedAt: null },
        orderBy: { startsAt: 'asc' },
      })).find((f) => dateColumnToBusinessDate(f.endsAt) >= today);
      if (!open || !sub.currentPeriodEnd) {
        throw new ApiException(HttpStatus.CONFLICT, 'CONFLICT', 'Não há congelamento em andamento ou agendado.');
      }
      const start = dateColumnToBusinessDate(open.startsAt);
      const usedDays = Math.max(0, Math.min(open.days, diffDays(start, today)));
      const returned = open.days - usedDays;
      const endedAt = today < start ? start : today;
      await tx.subscriptionFreeze.update({
        where: { id: open.id },
        data: { usedDays, actualEndedAt: businessDateToDateColumn(endedAt) },
      });
      const newEnd = expiryInstant(addDays(businessDateOf(sub.currentPeriodEnd, tz), -returned), tz, rules.expirySecondOfDay);
      const row = await tx.subscription.update({
        where: { id: sub.id },
        data: { currentPeriodEnd: newEnd, endsAt: sub.endsAt ? newEnd : null, frozenAt: null, frozenUntil: null,
          ...(sub.status === 'FROZEN' ? { status: 'ACTIVE' as const } : {}) },
      });
      return { row, usedDays, returned };
    });
    await this.audit.record({ organizationId, unitId: out.row.unitId, actorUserId: user.userId, action: 'subscription.unfrozen',
      resourceType: 'subscription', resourceId: out.row.id, ...meta,
      metadata: { usedDays: out.usedDays, returnedDays: out.returned, reason: input.reason } });
    return { subscription: serializeSubscription(out.row), usedDays: out.usedDays, returnedDays: out.returned };
  }

  // ------------------------------------------------------------------ §9 cancelamento

  async cancel(organizationId: string, user: AuthenticatedUser, subscriptionId: string, input: CancelSubscriptionInput,
    meta: MutationMeta): Promise<CancelSubscriptionResponse> {
    const now = new Date();
    const out = await this.prisma.$transaction(async (tx) => {
      const { sub, rules, tz } = await this.lockSubscription(tx, organizationId, user, subscriptionId);
      if (sub.status === 'CANCELED' || sub.status === 'EXPIRED') {
        throw new ApiException(HttpStatus.CONFLICT, 'CONFLICT', 'Esta assinatura já está encerrada.');
      }
      if (sub.status === 'PENDING') {
        throw new ApiException(HttpStatus.CONFLICT, 'CONFLICT', 'Venda aguardando aprovação de desconto: rejeite o desconto em vez de cancelar.');
      }
      const reason = resolveCancellationReason(rules, input.reasonCode, input.reasonText);
      const today = businessDateOf(now, tz);
      const noticeEnd = expiryInstant(addDays(today, rules.cancellationNoticeDays), tz, rules.expirySecondOfDay);
      const paidEnd = sub.currentPeriodEnd;
      let accessUntil: Date | null = rules.cancellationNoticeDays > 0 ? noticeEnd : null;
      if (rules.accessUntilEndOfPaidPeriod && paidEnd && paidEnd.getTime() > now.getTime()
        && (!accessUntil || paidEnd.getTime() > accessUntil.getTime())) accessUntil = paidEnd;

      const periodDays = sub.currentPeriodStart && paidEnd
        ? Math.max(1, diffDays(businessDateOf(sub.currentPeriodStart, tz), businessDateOf(paidEnd, tz))) : 0;
      const remaining = paidEnd ? Math.max(0, diffDays(today, businessDateOf(paidEnd, tz))) : 0;
      const fee = earlyTerminationFeeCents(rules, sub.finalPriceCents, periodDays, remaining);

      const row = await tx.subscription.update({
        where: { id: sub.id },
        data: { status: 'CANCELED', canceledAt: now, cancelReason: reason.stored, autoRenew: false,
          endsAt: accessUntil ?? now, currentPeriodEnd: accessUntil ?? (paidEnd && paidEnd < now ? paidEnd : now),
          frozenAt: null, frozenUntil: null },
      });
      await tx.member.updateMany({ where: { organizationId, id: sub.memberId, status: { not: 'BLOCKED' } }, data: { status: 'INACTIVE' } });
      const plan = await tx.plan.findUniqueOrThrow({ where: { id: sub.planId }, select: { name: true } });
      await this.finance.onSubscriptionCanceled(tx, {
        organizationId, unitId: sub.unitId, memberId: sub.memberId, subscriptionId: sub.id, userId: user.userId,
        today, feeCents: fee, planName: plan.name, now,
      });
      return { row, accessUntil, fee, reason };
    });
    await this.audit.record({ organizationId, unitId: out.row.unitId, actorUserId: user.userId, action: 'subscription.canceled',
      resourceType: 'subscription', resourceId: out.row.id, ...meta,
      metadata: { reasonCode: out.reason.code, reason: out.reason.stored, earlyTerminationFeeCents: out.fee } });
    return { subscription: serializeSubscription(out.row), accessUntil: out.accessUntil?.toISOString() ?? null, earlyTerminationFeeCents: out.fee };
  }
}
