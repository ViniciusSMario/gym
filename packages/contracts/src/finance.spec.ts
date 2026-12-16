import { describe, expect, it } from 'vitest';
import { chargeDisplayStatus, CreateChargeSchema, daysBetween, expectedCash, parseMoneyToCents } from './finance';

describe('Mensalidades e caixa (Fase 8)', () => {
  it('situação da mensalidade pela data de hoje', () => {
    expect(chargeDisplayStatus('OPEN', '2026-12-10', '2026-12-13')).toBe('OVERDUE');
    expect(chargeDisplayStatus('OPEN', '2026-12-13', '2026-12-13')).toBe('DUE_TODAY');
    expect(chargeDisplayStatus('OPEN', '2026-12-20', '2026-12-13')).toBe('UPCOMING');
    expect(chargeDisplayStatus('PAID', '2026-12-01', '2026-12-13')).toBe('PAID');
    expect(chargeDisplayStatus('CANCELED', '2026-12-01', '2026-12-13')).toBe('CANCELED');
    expect(daysBetween('2026-12-10', '2026-12-13')).toBe(3);
    expect(daysBetween('2026-02-27', '2026-03-02')).toBe(3);
  });

  it('dinheiro esperado na gaveta', () => {
    expect(expectedCash({ openingCents: 10_000, cashInCents: 25_000, cashRefundCents: 5_000, supplyCents: 2_000, withdrawalCents: 20_000 })).toBe(12_000);
  });

  it('valor digitado em reais vira centavos', () => {
    expect(parseMoneyToCents('120,50')).toBe(12_050);
    expect(parseMoneyToCents('R$ 1.200,00')).toBe(120_000);
    expect(parseMoneyToCents('1.200')).toBe(120_000);
    expect(parseMoneyToCents('99.9')).toBe(9_990);
    expect(parseMoneyToCents('15')).toBe(1_500);
    expect(parseMoneyToCents('')).toBeNull();
    expect(parseMoneyToCents('12,345')).toBeNull();
    expect(parseMoneyToCents('abc')).toBeNull();
  });

  it('cobrança avulsa: valor positivo, com teto, e descrição', () => {
    const base = { memberId: 'cmxmemberid000000000000001', description: 'Diária', amountCents: 3_000, dueDate: '2026-12-13' };
    expect(CreateChargeSchema.safeParse(base).success).toBe(true);
    expect(CreateChargeSchema.safeParse({ ...base, amountCents: 0 }).success).toBe(false);
    expect(CreateChargeSchema.safeParse({ ...base, amountCents: 10.5 }).success).toBe(false);
    expect(CreateChargeSchema.safeParse({ ...base, amountCents: 10_000_001 }).success).toBe(false);
    expect(CreateChargeSchema.safeParse({ ...base, description: 'x' }).success).toBe(false);
  });
});
