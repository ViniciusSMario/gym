import { describe, expect, it } from 'vitest';
import {
  BusinessRuleOverridesSchema, CancelSubscriptionSchema, CheckAccessResponseSchema,
  DEFAULT_BUSINESS_RULES, DEFAULT_ROLE_PERMISSIONS, FreezeSubscriptionSchema,
  PERMISSIONS, ReactivateSubscriptionSchema, SellPlanSchema, resolveBusinessRules,
} from './index';

describe('regras de negócio configuráveis', () => {
  it('resolve unidade → organização → fábrica sem perder defaults novos', () => {
    const rules = resolveBusinessRules(
      { accessGraceDays: 3, receptionMaxDiscountPercent: 8 },
      { accessGraceDays: 1 },
    );
    expect(rules.accessGraceDays).toBe(1);
    expect(rules.receptionMaxDiscountPercent).toBe(8);
    expect(rules.cashSessionPerUser).toBe(DEFAULT_BUSINESS_RULES.cashSessionPerUser);
    expect(BusinessRuleOverridesSchema.safeParse({ accessGraceDays: -1 }).success).toBe(false);
    expect(BusinessRuleOverridesSchema.safeParse({ unknownRule: true }).success).toBe(false);
  });

  it('mantém rules.manage apenas no dono e aprovação fora da recepção', () => {
    expect(DEFAULT_ROLE_PERMISSIONS.OWNER).toContain(PERMISSIONS.RULES_MANAGE);
    for (const role of ['RECEPTIONIST', 'INSTRUCTOR'] as const) {
      expect(DEFAULT_ROLE_PERMISSIONS[role]).not.toContain(PERMISSIONS.RULES_MANAGE);
    }
    expect(DEFAULT_ROLE_PERMISSIONS.OWNER).toContain(PERMISSIONS.SUBSCRIPTIONS_DISCOUNT_APPROVE);
    expect(DEFAULT_ROLE_PERMISSIONS.RECEPTIONIST).not.toContain(PERMISSIONS.SUBSCRIPTIONS_DISCOUNT_APPROVE);
  });

  it('exige motivo para desconto, congelamento e cancelamento', () => {
    const sale = {
      unitId: 'u1', memberId: 'm1', planId: 'p1', paymentMethod: 'PIX',
    };
    expect(SellPlanSchema.safeParse({ ...sale, discountCents: 100 }).success).toBe(false);
    expect(SellPlanSchema.safeParse({ ...sale, discountCents: 100, discountReason: 'Campanha' }).success).toBe(true);
    expect(FreezeSubscriptionSchema.safeParse({ startsAt: '2026-12-20', endsAt: '2026-12-19', reason: 'Viagem' }).success).toBe(false);
    expect(CancelSubscriptionSchema.safeParse({}).success).toBe(false);
    expect(CancelSubscriptionSchema.safeParse({ reasonCode: 'PRICE' }).success).toBe(true);
  });

  it('reativa por uma assinatura anterior e descreve decisão de acesso', () => {
    expect(ReactivateSubscriptionSchema.safeParse({ previousSubscriptionId: 's1', unitId: 'u1', planId: 'p1' }).success).toBe(true);
    expect(CheckAccessResponseSchema.safeParse({
      memberId: 'm1', unitId: 'u1', allowed: false, status: 'PAST_DUE',
      reasonCode: 'PAST_DUE', reason: 'Tolerância encerrada', subscriptionId: 's1',
      graceUntil: null, manualOverrideAvailable: true,
      evaluatedAt: '2026-12-12T10:00:00-03:00',
    }).success).toBe(true);
  });
});
