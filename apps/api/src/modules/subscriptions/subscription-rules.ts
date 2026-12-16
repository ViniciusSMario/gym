/**
 * Regras puras de assinatura (BUSINESS-RULES §4, §6, §7, §8, §9, §10, §11).
 * Sem acesso a banco: recebem as regras resolvidas (BusinessRuleSettings) e os dados.
 */
import { HttpStatus } from '@nestjs/common';
import type { BusinessRuleValues, EnrollmentStatus, PlanBillingCycle } from '@shapeiro/contracts';
import { ApiException } from '../../common/exceptions/api.exception';
import { addDays, addMonths, diffDays } from '../../common/utils/business-time';

// ---------------------------------------------------------------- §4 período

const CYCLE_MONTHS: Partial<Record<PlanBillingCycle, number>> = {
  MONTHLY: 1, QUARTERLY: 3, SEMIANNUAL: 6, ANNUAL: 12,
};

export interface PeriodPlan {
  billingCycle: PlanBillingCycle;
  durationDays: number | null;
}

/**
 * Data de vencimento do período que começa em `startDate` (data de negócio).
 * Mensal/trimestral/semestral/anual mantêm o dia de cobrança (com ajuste ao fim do mês);
 * semanal soma 7 dias; diária vale só o dia da venda; avulso/créditos usam `durationDays` (padrão 30).
 */
export function periodEndDate(
  plan: PeriodPlan,
  startDate: string,
  billingDay: number,
  rules: Pick<BusinessRuleValues, 'clampBillingDayToMonthEnd'>,
): string {
  const months = CYCLE_MONTHS[plan.billingCycle];
  if (months) return addMonths(startDate, months, billingDay, rules.clampBillingDayToMonthEnd);
  if (plan.billingCycle === 'DAILY') return startDate;
  if (plan.billingCycle === 'WEEKLY') return addDays(startDate, 7);
  return addDays(startDate, plan.durationDays && plan.durationDays > 0 ? plan.durationDays : 30);
}

// ---------------------------------------------------------------- §7 desconto

export interface DiscountInput {
  priceCents: number;
  discountCents: number;
  enrollmentFeeCents: number;
  enrollmentFeeDiscountCents: number;
}

export interface DiscountDecision {
  finalPriceCents: number;
  feeFinalCents: number;
  percent: number;
  status: 'NONE' | 'APPROVED' | 'PENDING';
  approvedBySeller: boolean;
}

/**
 * Isentar a taxa de matrícula conta como desconto (§5/§7): o percentual é sobre preço + taxa.
 * Acima de `receptionMaxDiscountPercent` fica PENDENTE, salvo se o vendedor pode aprovar.
 */
export function decideDiscount(
  input: DiscountInput,
  rules: Pick<BusinessRuleValues, 'receptionMaxDiscountPercent'>,
  sellerCanApprove: boolean,
): DiscountDecision {
  if (input.discountCents > input.priceCents) {
    throw new ApiException(HttpStatus.BAD_REQUEST, 'VALIDATION_ERROR',
      'O desconto não pode ser maior que o preço do plano.',
      [{ field: 'discountCents', code: 'discount_exceeds_price', message: 'Desconto maior que o preço.' }]);
  }
  if (input.enrollmentFeeDiscountCents > input.enrollmentFeeCents) {
    throw new ApiException(HttpStatus.BAD_REQUEST, 'VALIDATION_ERROR',
      'A isenção não pode ser maior que a taxa de matrícula.',
      [{ field: 'enrollmentFeeDiscountCents', code: 'discount_exceeds_fee', message: 'Isenção maior que a taxa.' }]);
  }
  const base = input.priceCents + input.enrollmentFeeCents;
  const totalDiscount = input.discountCents + input.enrollmentFeeDiscountCents;
  const percent = base > 0 ? (totalDiscount / base) * 100 : 0;
  const finalPriceCents = input.priceCents - input.discountCents;
  const feeFinalCents = input.enrollmentFeeCents - input.enrollmentFeeDiscountCents;
  if (totalDiscount === 0) {
    return { finalPriceCents, feeFinalCents, percent: 0, status: 'NONE', approvedBySeller: false };
  }
  // Tolerância de ponto flutuante: 10,0000001% conta como 10%
  const withinLimit = percent <= rules.receptionMaxDiscountPercent + 1e-9;
  if (withinLimit || sellerCanApprove) {
    return { finalPriceCents, feeFinalCents, percent, status: 'APPROVED', approvedBySeller: true };
  }
  return { finalPriceCents, feeFinalCents, percent, status: 'PENDING', approvedBySeller: false };
}

// ---------------------------------------------------------------- §6 transições

const TERMINAL: readonly EnrollmentStatus[] = ['CANCELED', 'COMPLETED'];

/** Transições de matrícula lidas das regras; CANCELED e COMPLETED são sempre terminais. */
export function assertEnrollmentTransition(
  rules: Pick<BusinessRuleValues, 'enrollmentTransitions'>,
  from: EnrollmentStatus,
  to: EnrollmentStatus,
): void {
  const allowed = TERMINAL.includes(from) ? [] : (rules.enrollmentTransitions[from] ?? []);
  if (!allowed.includes(to)) {
    throw new ApiException(HttpStatus.CONFLICT, 'CONFLICT',
      `Transição de matrícula não permitida: ${from} → ${to}.`,
      [{ field: 'status', code: 'invalid_transition', message: `${from} → ${to}` }]);
  }
}

// ---------------------------------------------------------------- §8 congelamento

export interface FreezeRecord {
  startsAt: string;
  days: number;
  usedDays: number | null;
  actualEndedAt: string | null;
}

export interface FreezeEvaluation {
  requestedDays: number;
  yearStart: string;
  yearEnd: string;
  usedDaysInYear: number;
  requestsInYear: number;
  maxDaysPerYear: number;
  remainingDays: number;
  exceedsLimits: boolean;
  violations: string[];
}

/** Janela anual contada a partir do início da assinatura que contém `date`. */
export function subscriptionYearWindow(subscriptionStart: string, date: string): { start: string; end: string } {
  let start = subscriptionStart;
  let years = 0;
  while (diffDays(addMonths(subscriptionStart, (years + 1) * 12), date) >= 0) years += 1;
  start = addMonths(subscriptionStart, years * 12);
  return { start, end: addDays(addMonths(subscriptionStart, (years + 1) * 12), -1) };
}

/** Dias efetivamente consumidos por um congelamento (descongelar antes devolve o saldo). */
export function consumedFreezeDays(freeze: FreezeRecord): number {
  return freeze.usedDays ?? freeze.days;
}

export function evaluateFreeze(
  rules: Pick<BusinessRuleValues, 'freezeMaxDaysPerYear' | 'freezeMinDaysPerRequest' | 'freezeMaxRequestsPerYear'>,
  planFreezeMaxDays: number,
  subscriptionStart: string,
  existing: FreezeRecord[],
  startsAt: string,
  endsAt: string,
): FreezeEvaluation {
  const requestedDays = diffDays(startsAt, endsAt) + 1;
  const window = subscriptionYearWindow(subscriptionStart, startsAt);
  const inYear = existing.filter((f) => f.startsAt >= window.start && f.startsAt <= window.end);
  const usedDaysInYear = inYear.reduce((sum, f) => sum + consumedFreezeDays(f), 0);
  // Congelamento cancelado antes de começar (usedDays 0) não conta como pedido
  const requestsInYear = inYear.filter((f) => consumedFreezeDays(f) > 0).length;
  const maxDaysPerYear = planFreezeMaxDays > 0 ? planFreezeMaxDays : rules.freezeMaxDaysPerYear;
  const violations: string[] = [];
  if (requestedDays < rules.freezeMinDaysPerRequest) violations.push('min_days');
  if (usedDaysInYear + requestedDays > maxDaysPerYear) violations.push('max_days_per_year');
  if (requestsInYear + 1 > rules.freezeMaxRequestsPerYear) violations.push('max_requests_per_year');
  return {
    requestedDays,
    yearStart: window.start,
    yearEnd: window.end,
    usedDaysInYear,
    requestsInYear,
    maxDaysPerYear,
    remainingDays: Math.max(0, maxDaysPerYear - usedDaysInYear),
    exceedsLimits: violations.length > 0,
    violations,
  };
}

// ---------------------------------------------------------------- §9 cancelamento

export function resolveCancellationReason(
  rules: Pick<BusinessRuleValues, 'cancellationReasons'>,
  reasonCode: string,
  reasonText?: string,
): { code: string; label: string; stored: string } {
  const reason = rules.cancellationReasons.find((r) => r.code === reasonCode);
  if (!reason) {
    throw new ApiException(HttpStatus.BAD_REQUEST, 'VALIDATION_ERROR',
      'Motivo de cancelamento fora da lista da academia.',
      [{ field: 'reasonCode', code: 'invalid_reason', message: 'Motivo inválido.' }]);
  }
  if (reason.requiresText && !reasonText) {
    throw new ApiException(HttpStatus.BAD_REQUEST, 'VALIDATION_ERROR',
      `O motivo "${reason.label}" exige descrição.`,
      [{ field: 'reasonText', code: 'reason_text_required', message: 'Descrição obrigatória.' }]);
  }
  const stored = reasonText ? `${reason.code}: ${reasonText}` : reason.code;
  return { code: reason.code, label: reason.label, stored };
}

/** Multa de quebra de fidelidade (§9): % do saldo restante até o fim do contrato. */
export function earlyTerminationFeeCents(
  rules: Pick<BusinessRuleValues, 'earlyTerminationFeePercent'>,
  finalPriceCents: number,
  periodDays: number,
  remainingContractDays: number,
): number {
  if (rules.earlyTerminationFeePercent <= 0 || remainingContractDays <= 0 || periodDays <= 0) return 0;
  const remainingValue = (finalPriceCents * remainingContractDays) / periodDays;
  return Math.round((remainingValue * rules.earlyTerminationFeePercent) / 100);
}

// ---------------------------------------------------------------- §11 troca de plano

/** Diferença proporcional aos dias restantes do período atual (upgrade imediato). */
export function proratedUpgradeCents(
  oldFinalPriceCents: number,
  newFinalPriceCents: number,
  remainingDays: number,
  periodDays: number,
): number {
  if (periodDays <= 0 || remainingDays <= 0) return 0;
  const diff = newFinalPriceCents - oldFinalPriceCents;
  if (diff <= 0) return 0;
  return Math.round((diff * Math.min(remainingDays, periodDays)) / periodDays);
}
