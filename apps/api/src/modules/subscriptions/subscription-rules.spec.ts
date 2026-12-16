import { DEFAULT_BUSINESS_RULES } from '@shapeiro/contracts';
import { describe, expect, it } from 'vitest';
import {
  assertEnrollmentTransition, decideDiscount, earlyTerminationFeeCents, evaluateFreeze,
  periodEndDate, proratedUpgradeCents, resolveCancellationReason, subscriptionYearWindow,
} from './subscription-rules';

const R = DEFAULT_BUSINESS_RULES;

describe('Período (§4)', () => {
  it('mensal mantém o dia de cobrança e ajusta ao fim do mês', () => {
    expect(periodEndDate({ billingCycle: 'MONTHLY', durationDays: null }, '2026-01-31', 31, R)).toBe('2026-02-28');
    expect(periodEndDate({ billingCycle: 'QUARTERLY', durationDays: null }, '2026-01-15', 15, R)).toBe('2026-04-15');
    expect(periodEndDate({ billingCycle: 'WEEKLY', durationDays: null }, '2026-01-15', 15, R)).toBe('2026-01-22');
    expect(periodEndDate({ billingCycle: 'ONE_TIME', durationDays: 10 }, '2026-01-15', 15, R)).toBe('2026-01-25');
    expect(periodEndDate({ billingCycle: 'CREDITS', durationDays: null }, '2026-01-15', 15, R)).toBe('2026-02-14');
  });
});

describe('Desconto (§7)', () => {
  const base = { priceCents: 10000, discountCents: 0, enrollmentFeeCents: 0, enrollmentFeeDiscountCents: 0 };
  it('até 10% a recepção aprova sozinha; acima fica pendente', () => {
    expect(decideDiscount({ ...base, discountCents: 1000 }, R, false).status).toBe('APPROVED');
    expect(decideDiscount({ ...base, discountCents: 1001 }, R, false).status).toBe('PENDING');
    expect(decideDiscount({ ...base, discountCents: 5000 }, R, true).status).toBe('APPROVED');
  });
  it('isentar a taxa conta como desconto sobre preço + taxa', () => {
    const d = decideDiscount({ ...base, enrollmentFeeCents: 5000, enrollmentFeeDiscountCents: 5000 }, R, false);
    expect(d).toMatchObject({ status: 'PENDING', feeFinalCents: 0, finalPriceCents: 10000 });
    expect(Math.round(d.percent)).toBe(33);
  });
  it('sem desconto: NONE; desconto maior que o preço é recusado', () => {
    expect(decideDiscount(base, R, false).status).toBe('NONE');
    expect(() => decideDiscount({ ...base, discountCents: 10001 }, R, true)).toThrow();
    expect(() => decideDiscount({ ...base, enrollmentFeeDiscountCents: 1 }, R, true)).toThrow();
  });
});

describe('Transições de matrícula (§6)', () => {
  it('segue a tabela e nunca sai de CANCELED/COMPLETED', () => {
    expect(() => assertEnrollmentTransition(R, 'ACTIVE', 'SUSPENDED')).not.toThrow();
    expect(() => assertEnrollmentTransition(R, 'DRAFT', 'ACTIVE')).toThrow();
    const permissive = { enrollmentTransitions: { ...R.enrollmentTransitions, CANCELED: ['ACTIVE' as const] } };
    expect(() => assertEnrollmentTransition(permissive, 'CANCELED', 'ACTIVE')).toThrow();
  });
});

describe('Congelamento (§8)', () => {
  it('ano conta do início da assinatura', () => {
    expect(subscriptionYearWindow('2026-03-10', '2027-03-09')).toEqual({ start: '2026-03-10', end: '2027-03-09' });
    expect(subscriptionYearWindow('2026-03-10', '2027-03-10')).toEqual({ start: '2027-03-10', end: '2028-03-09' });
  });
  it('mínimo de 7 dias, 30 por ano e 2 pedidos', () => {
    const ok = evaluateFreeze(R, 0, '2026-01-01', [], '2026-02-01', '2026-02-07');
    expect(ok).toMatchObject({ requestedDays: 7, exceedsLimits: false, remainingDays: 30 });
    expect(evaluateFreeze(R, 0, '2026-01-01', [], '2026-02-01', '2026-02-06').violations).toContain('min_days');
    const used = [{ startsAt: '2026-02-01', days: 20, usedDays: null, actualEndedAt: null }];
    expect(evaluateFreeze(R, 0, '2026-01-01', used, '2026-05-01', '2026-05-11').violations).toEqual(['max_days_per_year']);
    const two = [...used, { startsAt: '2026-04-01', days: 7, usedDays: null, actualEndedAt: null }];
    expect(evaluateFreeze(R, 60, '2026-01-01', two, '2026-06-01', '2026-06-07').violations).toEqual(['max_requests_per_year']);
  });
  it('plano com freezeMaxDays > 0 substitui o limite anual', () => {
    expect(evaluateFreeze(R, 60, '2026-01-01', [], '2026-02-01', '2026-03-12').exceedsLimits).toBe(false);
  });
  it('descongelar antes devolve saldo; cancelado antes de começar não conta como pedido', () => {
    const early = [
      { startsAt: '2026-02-01', days: 20, usedDays: 8, actualEndedAt: '2026-02-08' },
      { startsAt: '2026-03-01', days: 10, usedDays: 0, actualEndedAt: '2026-03-01' },
    ];
    const e = evaluateFreeze(R, 0, '2026-01-01', early, '2026-05-01', '2026-05-20');
    expect(e).toMatchObject({ usedDaysInYear: 8, requestsInYear: 1, exceedsLimits: false, remainingDays: 22 });
  });
});

describe('Cancelamento (§9) e troca (§11)', () => {
  it('motivo precisa estar na lista; "Outro" exige texto', () => {
    expect(resolveCancellationReason(R, 'PRICE').stored).toBe('PRICE');
    expect(() => resolveCancellationReason(R, 'NOPE')).toThrow();
    expect(() => resolveCancellationReason(R, 'OTHER')).toThrow();
    expect(resolveCancellationReason(R, 'OTHER', 'mudou de turno').stored).toBe('OTHER: mudou de turno');
  });
  it('multa de fidelidade é zero no padrão e proporcional quando configurada', () => {
    expect(earlyTerminationFeeCents(R, 12000, 30, 15)).toBe(0);
    expect(earlyTerminationFeeCents({ earlyTerminationFeePercent: 10 }, 12000, 30, 15)).toBe(600);
  });
  it('upgrade cobra a diferença proporcional; downgrade não cobra', () => {
    expect(proratedUpgradeCents(10000, 16000, 15, 30)).toBe(3000);
    expect(proratedUpgradeCents(16000, 10000, 15, 30)).toBe(0);
  });
});
