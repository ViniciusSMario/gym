/**
 * "Pode entrar? sim/não + motivo" (BUSINESS-RULES §3). Função ÚNICA e pura, usada por
 * check-in, QR, catraca e portal. Todas as regras vêm do BusinessRuleSettings resolvido.
 */
import type { BusinessRuleValues, SubscriptionStatus } from '@shapeiro/contracts';
import { addDays, businessDateOf, diffDays, expiryInstant } from '../../common/utils/business-time';

export type AccessStatus = 'NO_PLAN' | 'ACTIVE' | 'GRACE' | 'PAST_DUE' | 'FROZEN' | 'CANCELED' | 'BLOCKED';
export type AccessReasonCode =
  | 'ACTIVE' | 'GRACE' | 'NO_PLAN' | 'PAST_DUE' | 'FROZEN' | 'CANCELED' | 'EXPIRED' | 'BLOCKED'
  | 'MEDICAL_CERTIFICATE' | 'UNSIGNED_CONTRACT' | 'WRONG_UNIT' | 'MANUAL_OVERRIDE';

export type AccessRules = Pick<BusinessRuleValues,
  | 'accessGraceDays' | 'requireValidMedicalCertificate' | 'requireSignedContract'
  | 'manualOverrideEnabled' | 'manualOverrideMaxPer30Days' | 'expirySecondOfDay'
  | 'accessUntilEndOfPaidPeriod' | 'restrictTrainingToSubscriptionUnitByDefault'>;

export interface AccessSubscription {
  id: string;
  unitId: string;
  status: SubscriptionStatus;
  discountStatus: 'NONE' | 'APPROVED' | 'PENDING' | 'REJECTED';
  startsAt: Date;
  currentPeriodEnd: Date | null;
  frozenAt: Date | null;
  frozenUntil: Date | null;
  planAllUnitsAccess: boolean;
  /** Plano sem renovação (diária, avulso): passado o período, encerra; não vira atraso. Padrão true. */
  planAutoRenew?: boolean;
  hasSignedContract: boolean;
  /** Fuso usado para as datas desta assinatura (unidade ou academia, conforme §4). */
  timeZone: string;
}

export interface AccessInput {
  now: Date;
  memberId: string;
  unitId: string;
  memberStatus: string;
  blockedReason: string | null;
  subscription: AccessSubscription | null;
  /** true quando o acesso vem do plano do titular (dependente). */
  viaHolder: boolean;
  /** Vencimento (YYYY-MM-DD) da mensalidade/matrícula mais antiga em aberto desta assinatura (Fase 8). */
  oldestOpenChargeDueDate?: string | null;
  hasValidMedicalCertificate: boolean;
  manualOverridesLast30Days: number;
  actorIsSupervisor: boolean;
  rules: AccessRules;
}

export interface AccessDecision {
  memberId: string;
  unitId: string;
  allowed: boolean;
  status: AccessStatus;
  reasonCode: AccessReasonCode;
  reason: string;
  subscriptionId: string | null;
  graceUntil: string | null;
  manualOverrideAvailable: boolean;
  evaluatedAt: string;
}

function brDate(date: string): string {
  const [y, m, d] = date.split('-');
  return `${d}/${m}/${y}`;
}

interface Core {
  allowed: boolean;
  status: AccessStatus;
  reasonCode: AccessReasonCode;
  reason: string;
  graceUntil: Date | null;
}

/** Status calculado do aluno (§3), sem as checagens de unidade/documentos. */
export function computeMemberStatus(input: Omit<AccessInput, 'unitId' | 'hasValidMedicalCertificate' | 'manualOverridesLast30Days' | 'actorIsSupervisor'> & { unitId?: string }): Core {
  const { now, rules, subscription: sub } = input;
  if (input.memberStatus === 'BLOCKED') {
    return { allowed: false, status: 'BLOCKED', reasonCode: 'BLOCKED',
      reason: input.blockedReason ? `Aluno bloqueado: ${input.blockedReason}` : 'Aluno bloqueado.', graceUntil: null };
  }
  if (!sub) {
    return { allowed: false, status: 'NO_PLAN', reasonCode: 'NO_PLAN', reason: 'Aluno sem plano.', graceUntil: null };
  }
  const tz = sub.timeZone;
  if (sub.status === 'PENDING') {
    const reason = sub.discountStatus === 'PENDING'
      ? 'Venda aguardando aprovação do desconto pelo gerente.'
      : 'Assinatura ainda não ativada.';
    return { allowed: false, status: 'NO_PLAN', reasonCode: 'NO_PLAN', reason, graceUntil: null };
  }
  if (sub.startsAt.getTime() > now.getTime()) {
    return { allowed: false, status: 'NO_PLAN', reasonCode: 'NO_PLAN',
      reason: `O plano começa em ${brDate(businessDateOf(sub.startsAt, tz))}.`, graceUntil: null };
  }
  const frozenNow = sub.frozenUntil !== null && now.getTime() <= sub.frozenUntil.getTime()
    && (sub.status === 'FROZEN' || (sub.frozenAt !== null && sub.frozenAt.getTime() <= now.getTime()));
  if (frozenNow) {
    return { allowed: false, status: 'FROZEN', reasonCode: 'FROZEN',
      reason: `Plano congelado até ${brDate(businessDateOf(sub.frozenUntil!, tz))}.`, graceUntil: null };
  }

  const today = businessDateOf(now, tz);
  const dueDate = sub.currentPeriodEnd ? businessDateOf(sub.currentPeriodEnd, tz) : null;
  const paidUntil = dueDate ? expiryInstant(dueDate, tz, rules.expirySecondOfDay) : null;
  const withinPaid = paidUntil !== null && now.getTime() <= paidUntil.getTime();

  if (sub.status === 'CANCELED') {
    if (rules.accessUntilEndOfPaidPeriod && withinPaid) {
      return { allowed: true, status: 'CANCELED', reasonCode: 'CANCELED',
        reason: `Plano cancelado; acesso liberado até ${brDate(dueDate!)}.`, graceUntil: null };
    }
    return { allowed: false, status: 'CANCELED', reasonCode: 'CANCELED', reason: 'Plano cancelado.', graceUntil: null };
  }
  if (sub.status === 'EXPIRED') {
    return { allowed: false, status: 'NO_PLAN', reasonCode: 'EXPIRED', reason: 'Plano encerrado.', graceUntil: null };
  }
  // Mensalidade vencida e não paga conta como atraso, mesmo dentro do período do plano
  const chargeDue = input.oldestOpenChargeDueDate && input.oldestOpenChargeDueDate < today ? input.oldestOpenChargeDueDate : null;
  if (withinPaid && !chargeDue) {
    return { allowed: true, status: 'ACTIVE', reasonCode: 'ACTIVE',
      reason: input.viaHolder ? 'Liberado pelo plano do titular.' : 'Plano ativo.', graceUntil: null };
  }
  // Diária/avulso: o período acabou e não há nada em aberto → plano encerrado, sem tolerância nem "inadimplente"
  if (sub.planAutoRenew === false && !withinPaid && !chargeDue) {
    return { allowed: false, status: 'NO_PLAN', reasonCode: 'EXPIRED',
      reason: dueDate ? `Plano encerrado em ${brDate(dueDate)}.` : 'Plano encerrado.', graceUntil: null };
  }
  if (!dueDate && !chargeDue) {
    return { allowed: false, status: 'PAST_DUE', reasonCode: 'PAST_DUE', reason: 'Plano sem período pago.', graceUntil: null };
  }
  const lateFrom = withinPaid ? chargeDue! : [dueDate, chargeDue].filter((d): d is string => Boolean(d)).sort()[0]!;
  if (lateFrom === chargeDue) {
    const late = diffDays(chargeDue, today);
    if (late <= rules.accessGraceDays) {
      const graceUntil = expiryInstant(addDays(chargeDue, rules.accessGraceDays), tz, rules.expirySecondOfDay);
      return { allowed: true, status: 'GRACE', reasonCode: 'GRACE',
        reason: `Em tolerância: mensalidade vencida em ${brDate(chargeDue)}; acesso até ${brDate(addDays(chargeDue, rules.accessGraceDays))}.`,
        graceUntil };
    }
    return { allowed: false, status: 'PAST_DUE', reasonCode: 'PAST_DUE',
      reason: `Inadimplente: mensalidade vencida há ${late} dias.`, graceUntil: null };
  }
  const daysLate = diffDays(lateFrom, today);
  if (daysLate <= rules.accessGraceDays) {
    const graceUntil = expiryInstant(addDays(lateFrom, rules.accessGraceDays), tz, rules.expirySecondOfDay);
    return { allowed: true, status: 'GRACE', reasonCode: 'GRACE',
      reason: `Em tolerância: vencido há ${daysLate} dia(s); acesso até ${brDate(addDays(lateFrom, rules.accessGraceDays))}.`,
      graceUntil };
  }
  return { allowed: false, status: 'PAST_DUE', reasonCode: 'PAST_DUE',
    reason: `Inadimplente: vencido há ${daysLate} dias.`, graceUntil: null };
}

export function evaluateAccess(input: AccessInput): AccessDecision {
  const { rules, subscription: sub } = input;
  let core = computeMemberStatus(input);

  if (core.allowed && sub) {
    const restrictToUnit = !sub.planAllUnitsAccess && rules.restrictTrainingToSubscriptionUnitByDefault;
    if (restrictToUnit && sub.unitId !== input.unitId) {
      core = { ...core, allowed: false, reasonCode: 'WRONG_UNIT',
        reason: 'O plano do aluno não dá acesso a esta unidade.' };
    } else if (rules.requireValidMedicalCertificate && !input.hasValidMedicalCertificate) {
      core = { ...core, allowed: false, reasonCode: 'MEDICAL_CERTIFICATE', reason: 'Atestado médico ausente ou vencido.' };
    } else if (rules.requireSignedContract && !sub.hasSignedContract) {
      core = { ...core, allowed: false, reasonCode: 'UNSIGNED_CONTRACT', reason: 'Contrato pendente de assinatura.' };
    }
  }

  const manualOverrideAvailable = !core.allowed
    && core.reasonCode !== 'BLOCKED'
    && rules.manualOverrideEnabled
    && (input.actorIsSupervisor || input.manualOverridesLast30Days < rules.manualOverrideMaxPer30Days);

  return {
    memberId: input.memberId,
    unitId: input.unitId,
    allowed: core.allowed,
    status: core.status,
    reasonCode: core.reasonCode,
    reason: core.reason,
    subscriptionId: sub?.id ?? null,
    graceUntil: core.graceUntil ? core.graceUntil.toISOString() : null,
    manualOverrideAvailable,
    evaluatedAt: input.now.toISOString(),
  };
}
