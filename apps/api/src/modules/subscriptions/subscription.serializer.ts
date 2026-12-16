import type { Subscription as SubscriptionRow } from '@prisma/client';
import { SubscriptionSchema, type Subscription } from '@shapeiro/contracts';

const iso = (d: Date | null): string | null => (d ? d.toISOString() : null);

export function serializeSubscription(s: SubscriptionRow): Subscription {
  return SubscriptionSchema.parse({
    id: s.id, organizationId: s.organizationId, unitId: s.unitId, memberId: s.memberId, planId: s.planId,
    previousSubscriptionId: s.previousSubscriptionId, status: s.status, priceCents: s.priceCents,
    discountCents: s.discountCents, discountReason: s.discountReason, discountStatus: s.discountStatus,
    discountGivenByUserId: s.discountGivenByUserId, discountApprovedByUserId: s.discountApprovedByUserId,
    finalPriceCents: s.finalPriceCents, currency: s.currency, billingDay: s.billingDay,
    startsAt: s.startsAt.toISOString(), endsAt: iso(s.endsAt), currentPeriodStart: iso(s.currentPeriodStart),
    currentPeriodEnd: iso(s.currentPeriodEnd), autoRenew: s.autoRenew, frozenAt: iso(s.frozenAt),
    frozenUntil: iso(s.frozenUntil), canceledAt: iso(s.canceledAt), cancelReason: s.cancelReason, notes: s.notes,
    createdAt: s.createdAt.toISOString(), updatedAt: s.updatedAt.toISOString(),
  });
}
