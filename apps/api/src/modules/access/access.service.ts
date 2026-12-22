import { HttpStatus, Injectable } from '@nestjs/common';
import {
  PERMISSIONS, type BusinessRuleValues, type CheckAccessResponse, type CheckInInput,
  type CheckInResponse, type MemberAccessSummary, type PlanBillingCycle, type SubscriptionStatus,
} from '@shapeiro/contracts';
import { ApiException } from '../../common/exceptions/api.exception';
import { businessDateOf, dateColumnToBusinessDate } from '../../common/utils/business-time';
import { BLOCKING_CHARGE_KINDS } from '../finance/finance.service';
import type { AuthenticatedUser } from '../../common/types/request-context';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { BusinessRulesService } from '../business-rules/business-rules.service';
import { evaluateAccess, type AccessDecision, type AccessSubscription } from './access-evaluator';

const SUBSCRIPTION_INCLUDE = {
  plan: { select: { name: true, allUnitsAccess: true, maxDependents: true, autoRenew: true, billingCycle: true } },
  unit: { select: { timezone: true } },
  contracts: { where: { deletedAt: null, signedAt: { not: null } }, select: { id: true }, take: 1 },
} as const;

interface LoadedSubscription {
  id: string; unitId: string; status: SubscriptionStatus;
  discountStatus: 'NONE' | 'APPROVED' | 'PENDING' | 'REJECTED';
  startsAt: Date; currentPeriodEnd: Date | null; frozenAt: Date | null; frozenUntil: Date | null;
  createdAt: Date;
  plan: { name: string; allUnitsAccess: boolean; maxDependents: number; autoRenew: boolean; billingCycle: PlanBillingCycle };
  unit: { timezone: string };
  contracts: { id: string }[];
}

/**
 * Assinatura que responde pelo aluno agora: a mais recente que já começou; senão a próxima
 * a começar; venda com desconto pendente só conta se não houver outra.
 */
export function pickCurrentSubscription<T extends Pick<LoadedSubscription, 'status' | 'startsAt' | 'createdAt'>>(
  subs: T[], now: Date,
): T | null {
  const byCreatedDesc = [...subs].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  const real = byCreatedDesc.filter((s) => s.status !== 'PENDING');
  const started = real.find((s) => s.startsAt.getTime() <= now.getTime());
  if (started) return started;
  const future = real.filter((s) => s.startsAt.getTime() > now.getTime())
    .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime())[0];
  return future ?? byCreatedDesc[0] ?? null;
}

interface MemberAccessContext {
  memberId: string;
  memberStatus: string;
  blockedReason: string | null;
  primaryUnitId: string | null;
  subscription: LoadedSubscription | null;
  viaHolder: boolean;
  hasValidMedicalCertificate: boolean;
  /** Vencimento da cobrança bloqueante mais antiga em aberto da assinatura (YYYY-MM-DD). */
  oldestOpenChargeDueDate: string | null;
}

@Injectable()
export class AccessService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rules: BusinessRulesService,
    private readonly audit: AuditService,
  ) {}

  /** Carrega, em poucas consultas, tudo que a regra de acesso precisa para vários alunos. */
  async loadContexts(organizationId: string, memberIds: string[], now = new Date()): Promise<Map<string, MemberAccessContext>> {
    const members = await this.prisma.member.findMany({
      where: { organizationId, id: { in: memberIds }, deletedAt: null },
      select: { id: true, status: true, blockedReason: true, primaryUnitId: true, holderMemberId: true },
    });
    const holderIds = [...new Set(members.map((m) => m.holderMemberId).filter((id): id is string => Boolean(id)))];
    const ownerIds = [...new Set([...members.map((m) => m.id), ...holderIds])];
    const [subs, certificates, dependentCounts] = await Promise.all([
      this.prisma.subscription.findMany({
        where: { organizationId, memberId: { in: ownerIds }, deletedAt: null },
        include: SUBSCRIPTION_INCLUDE,
      }),
      this.prisma.memberDocument.findMany({
        where: {
          organizationId, memberId: { in: memberIds }, deletedAt: null, category: 'MEDICAL_CERTIFICATE',
          status: 'APPROVED', OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
        },
        select: { memberId: true },
      }),
      holderIds.length === 0 ? Promise.resolve([] as { holderMemberId: string | null; id: string; createdAt: Date }[])
        : this.prisma.member.findMany({
          where: { organizationId, holderMemberId: { in: holderIds }, deletedAt: null },
          select: { id: true, holderMemberId: true, createdAt: true },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        }),
    ]);
    const openCharges = subs.length === 0 ? [] : await this.prisma.charge.groupBy({
      by: ['subscriptionId'],
      where: { organizationId, subscriptionId: { in: subs.map((s) => s.id) }, status: 'OPEN', kind: { in: BLOCKING_CHARGE_KINDS } },
      _min: { dueDate: true },
    });
    const oldestDue = new Map(openCharges.filter((c) => c.subscriptionId && c._min.dueDate)
      .map((c) => [c.subscriptionId!, dateColumnToBusinessDate(c._min.dueDate!)]));
    const subsByMember = new Map<string, LoadedSubscription[]>();
    for (const s of subs) subsByMember.set(s.memberId, [...(subsByMember.get(s.memberId) ?? []), s as LoadedSubscription]);
    const certified = new Set(certificates.map((c) => c.memberId));

    const result = new Map<string, MemberAccessContext>();
    for (const m of members) {
      let subscription = pickCurrentSubscription(subsByMember.get(m.id) ?? [], now);
      let viaHolder = false;
      if (!subscription && m.holderMemberId) {
        const holderSub = pickCurrentSubscription(subsByMember.get(m.holderMemberId) ?? [], now);
        // Dependente usa o plano do titular até Plan.maxDependents (ordem de cadastro, §14)
        const siblings = dependentCounts.filter((d) => d.holderMemberId === m.holderMemberId).map((d) => d.id);
        const rank = siblings.indexOf(m.id);
        if (holderSub && rank >= 0 && rank < holderSub.plan.maxDependents) {
          subscription = holderSub;
          viaHolder = true;
        }
      }
      result.set(m.id, {
        memberId: m.id, memberStatus: m.status, blockedReason: m.blockedReason, primaryUnitId: m.primaryUnitId,
        subscription, viaHolder, hasValidMedicalCertificate: certified.has(m.id),
        oldestOpenChargeDueDate: subscription ? oldestDue.get(subscription.id) ?? null : null,
      });
    }
    return result;
  }

  private toAccessSubscription(s: LoadedSubscription, organizationTz: string, rules: BusinessRuleValues): AccessSubscription {
    return {
      id: s.id, unitId: s.unitId, status: s.status, discountStatus: s.discountStatus,
      startsAt: s.startsAt, currentPeriodEnd: s.currentPeriodEnd, frozenAt: s.frozenAt, frozenUntil: s.frozenUntil,
      planAllUnitsAccess: s.plan.allUnitsAccess, planAutoRenew: s.plan.autoRenew,
      // Diária não assina contrato: a regra não pode barrar quem veio treinar um dia
      hasSignedContract: s.contracts.length > 0 || s.plan.billingCycle === 'DAILY',
      timeZone: rules.businessTimezoneSource === 'ORGANIZATION' ? organizationTz : s.unit.timezone,
    };
  }

  private async organizationTimezone(organizationId: string): Promise<string> {
    const org = await this.prisma.organization.findUnique({ where: { id: organizationId }, select: { timezone: true } });
    return org?.timezone ?? 'America/Sao_Paulo';
  }

  private async overridesLast30Days(organizationId: string, memberId: string, now: Date): Promise<number> {
    return this.prisma.auditLog.count({
      where: {
        organizationId, action: 'access.manual_override', resourceType: 'member', resourceId: memberId,
        createdAt: { gte: new Date(now.getTime() - 30 * 86_400_000) },
      },
    });
  }

  private decide(ctxIn: MemberAccessContext, unitId: string, rules: BusinessRuleValues, orgTz: string,
    now: Date, overrides: number, actorIsSupervisor: boolean): AccessDecision {
    // Dependente só usa o plano do titular se a academia permitir (§14)
    const ctx = ctxIn.viaHolder && !rules.dependentsUseHolderPlan ? { ...ctxIn, subscription: null, viaHolder: false } : ctxIn;
    return evaluateAccess({
      now, memberId: ctx.memberId, unitId, memberStatus: ctx.memberStatus, blockedReason: ctx.blockedReason,
      subscription: ctx.subscription ? this.toAccessSubscription(ctx.subscription, orgTz, rules) : null,
      viaHolder: ctx.viaHolder, hasValidMedicalCertificate: ctx.hasValidMedicalCertificate,
      oldestOpenChargeDueDate: ctx.subscription ? ctx.oldestOpenChargeDueDate : null,
      manualOverridesLast30Days: overrides, actorIsSupervisor, rules,
    });
  }

  /** Resumo de status para listas e ficha (avaliado na unidade da assinatura). */
  async summarize(organizationId: string, memberIds: string[], now = new Date()): Promise<Map<string, MemberAccessSummary>> {
    const [contexts, orgTz] = await Promise.all([this.loadContexts(organizationId, memberIds, now), this.organizationTimezone(organizationId)]);
    const rulesByUnit = new Map<string | null, BusinessRuleValues>();
    const rulesFor = async (unitId: string | null) => {
      if (!rulesByUnit.has(unitId)) rulesByUnit.set(unitId, await this.rules.resolve(organizationId, unitId));
      return rulesByUnit.get(unitId)!;
    };
    const out = new Map<string, MemberAccessSummary>();
    for (const ctx of contexts.values()) {
      const unitId = ctx.subscription?.unitId ?? ctx.primaryUnitId ?? null;
      const rules = await rulesFor(unitId);
      const d = this.decide(ctx, unitId ?? '', rules, orgTz, now, 0, false);
      const tz = ctx.subscription ? this.toAccessSubscription(ctx.subscription, orgTz, rules).timeZone : orgTz;
      out.set(ctx.memberId, {
        status: d.status, reason: d.reason, allowed: d.allowed, subscriptionId: d.subscriptionId,
        planName: ctx.subscription?.plan.name ?? null,
        dueDate: ctx.subscription?.currentPeriodEnd ? businessDateOf(ctx.subscription.currentPeriodEnd, tz) : null,
      });
    }
    return out;
  }

  private assertUnitAccess(user: AuthenticatedUser, unitId: string | null): string {
    if (!unitId) {
      throw new ApiException(HttpStatus.BAD_REQUEST, 'VALIDATION_ERROR', 'Selecione a unidade onde o aluno está entrando.',
        [{ field: 'x-unit-id', code: 'unit_required', message: 'Unidade ativa obrigatória.' }]);
    }
    if (!user.allUnitsAccess && !user.accessibleUnitIds.includes(unitId)) {
      throw new ApiException(HttpStatus.FORBIDDEN, 'UNIT_ACCESS_DENIED', 'Sem acesso a esta unidade.');
    }
    return unitId;
  }

  /** "Pode entrar?" na unidade ativa, sem registrar nada. */
  async check(organizationId: string, user: AuthenticatedUser, memberId: string, unitIdInput: string | null): Promise<CheckAccessResponse> {
    const unitId = this.assertUnitAccess(user, unitIdInput);
    const now = new Date();
    const ctx = (await this.loadContexts(organizationId, [memberId], now)).get(memberId);
    if (!ctx) throw new ApiException(HttpStatus.NOT_FOUND, 'NOT_FOUND', 'Aluno não encontrado.');
    const [rules, orgTz, overrides] = await Promise.all([
      this.rules.resolve(organizationId, unitId), this.organizationTimezone(organizationId),
      this.overridesLast30Days(organizationId, memberId, now),
    ]);
    const supervisor = user.permissions.includes(PERMISSIONS.SUBSCRIPTIONS_DISCOUNT_APPROVE);
    return this.decide(ctx, unitId, rules, orgTz, now, overrides, supervisor);
  }

  /** A mesma regra do "Pode entrar?", para a catraca: sem pessoa da equipe e sem liberação manual. */
  async evaluateForDevice(organizationId: string, unitId: string, memberId: string, now = new Date()): Promise<AccessDecision | null> {
    const ctx = (await this.loadContexts(organizationId, [memberId], now)).get(memberId);
    if (!ctx) return null;
    const [rules, orgTz] = await Promise.all([this.rules.resolve(organizationId, unitId), this.organizationTimezone(organizationId)]);
    return this.decide(ctx, unitId, rules, orgTz, now, 0, false);
  }

  /**
   * Check-in da recepção: registra a entrada liberada; negada, só entra com liberação manual
   * (motivo obrigatório, limite por 30 dias para quem não é gerente/dono).
   */
  async checkIn(organizationId: string, user: AuthenticatedUser, unitIdInput: string | null, input: CheckInInput,
    meta: { requestId?: string; ipAddress?: string; userAgent?: string }): Promise<CheckInResponse> {
    const decision = await this.check(organizationId, user, input.memberId, unitIdInput);
    const base = { organizationId, unitId: decision.unitId, actorUserId: user.userId, resourceType: 'member',
      resourceId: input.memberId, requestId: meta.requestId, ipAddress: meta.ipAddress, userAgent: meta.userAgent };
    if (decision.allowed) {
      await this.audit.record({ ...base, action: 'access.check_in', metadata: { status: decision.status, reasonCode: decision.reasonCode } });
      return { ...decision, checkedIn: true, manualOverride: false };
    }
    if (input.manualOverrideReason) {
      if (!decision.manualOverrideAvailable) {
        throw new ApiException(HttpStatus.FORBIDDEN, 'FORBIDDEN',
          decision.reasonCode === 'BLOCKED'
            ? 'Aluno bloqueado não pode ser liberado manualmente.'
            : 'Limite de liberações manuais atingido. Só o gerente ou o dono pode liberar.',
          [{ field: 'manualOverrideReason', code: 'manual_override_unavailable', message: decision.reason }]);
      }
      await this.audit.record({ ...base, action: 'access.manual_override',
        metadata: { status: decision.status, reasonCode: decision.reasonCode, reason: input.manualOverrideReason } });
      return { ...decision, allowed: true, reasonCode: 'MANUAL_OVERRIDE',
        reason: `Liberado manualmente: ${input.manualOverrideReason}`, checkedIn: true, manualOverride: true };
    }
    await this.audit.record({ ...base, action: 'access.denied', metadata: { status: decision.status, reasonCode: decision.reasonCode } });
    return { ...decision, checkedIn: false, manualOverride: false };
  }
}
