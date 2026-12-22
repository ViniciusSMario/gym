/** Cliente da API da operação da academia: regras, alunos, planos, vendas, check-in e financeiro. */
import { apiRequest } from './api-client';
import {
  CashSessionDetailSchema, CashSessionListResponseSchema, CashSessionSchema, ChargeListResponseSchema, ChargeSchema,
  MonthlyReportSchema, MyCashResponseSchema,
} from '@shapeiro/contracts';
import type {
  CashMovementInput, CashSession, CashSessionDetail, CashSessionListResponse, Charge, ChargeListQuery, ChargeListResponse,
  CreateChargeInput, MonthlyReport, MyCashResponse, PaymentMethod,
} from '@shapeiro/contracts';


import {
  BusinessRuleHistoryResponseSchema, BusinessRulesViewSchema, CancelSubscriptionResponseSchema,
  CheckAccessResponseSchema, CheckInResponseSchema, FreezeResultSchema, MemberDetailSchema,
  MemberDuplicateResponseSchema, MemberImportPreviewSchema, MemberImportResultSchema, MemberListResponseSchema, MemberSchema, OnboardingStatusSchema,
  PendingDiscountListSchema, PlanListResponseSchema, PlanSchema, SellPlanResponseSchema, SubscriptionSchema,
  MemberAppAccessSchema, MemberAppInviteResponseSchema, ResolvedCheckinCodeSchema,
  TeamChatPageSchema, TeamChatUnreadSchema, TeamMessageSchema,
} from '@shapeiro/contracts';
import type {
  BusinessRuleHistoryResponse, BusinessRuleKey, BusinessRuleOverrides, BusinessRulesView,
  CancelSubscriptionInput, CancelSubscriptionResponse, CheckAccessResponse, CheckInInput, CheckInResponse,
  CreateMemberInput, CreatePlanInput, FreezeResult, Member, MemberDetail, MemberDuplicateCheckInput,
  MemberDisplayStatus, MemberDuplicateResponse, MemberImportPreview, MemberImportRequest, MemberImportResult, MemberListResponse, OnboardingRequest, OnboardingStatus, PendingDiscountList,
  Plan, ReviewDiscountInput, SellPlanInput, SellPlanResponse, Subscription, UpdateMemberInput, UpdatePlanInput,
  MemberAppAccess, MemberAppInviteResponse, ResolvedCheckinCode, TeamChatPage, TeamMessage,
} from '@shapeiro/contracts';

const qs = (params: Record<string, string | number | undefined | null>) => {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') search.set(key, String(value));
  }
  const text = search.toString();
  return text ? `?${text}` : '';
};
const id = (value: string) => encodeURIComponent(value);

export const onboardingApi = {
  async status(signal?: AbortSignal): Promise<OnboardingStatus> {
    const raw = await apiRequest<unknown>('/onboarding/status', { method: 'GET', skipAuthRefresh: true, unitId: null, signal });
    return OnboardingStatusSchema.parse(raw);
  },
  async create(input: OnboardingRequest): Promise<void> {
    await apiRequest<unknown>('/onboarding', { method: 'POST', body: input, skipAuthRefresh: true, unitId: null });
  },
};

export const businessRulesApi = {
  async view(signal?: AbortSignal): Promise<BusinessRulesView> {
    return BusinessRulesViewSchema.parse(await apiRequest<unknown>('/business-rules', { method: 'GET', signal }));
  },
  async update(settings: BusinessRuleOverrides): Promise<BusinessRulesView> {
    return BusinessRulesViewSchema.parse(await apiRequest<unknown>('/business-rules', { method: 'PUT', body: { settings } }));
  },
  async restore(keys: BusinessRuleKey[]): Promise<BusinessRulesView> {
    return BusinessRulesViewSchema.parse(await apiRequest<unknown>('/business-rules/restore', { method: 'POST', body: { keys } }));
  },
  async history(signal?: AbortSignal): Promise<BusinessRuleHistoryResponse> {
    return BusinessRuleHistoryResponseSchema.parse(
      await apiRequest<unknown>(`/business-rules/history${qs({ limit: 200 })}`, { method: 'GET', signal }));
  },
};

export const membersApi = {
  async list(query: { q?: string; page?: number; pageSize?: number; status?: MemberDisplayStatus }, signal?: AbortSignal): Promise<MemberListResponse> {
    return MemberListResponseSchema.parse(await apiRequest<unknown>(`/members${qs(query)}`, { method: 'GET', signal }));
  },
  async duplicates(input: MemberDuplicateCheckInput): Promise<MemberDuplicateResponse> {
    return MemberDuplicateResponseSchema.parse(await apiRequest<unknown>('/members/duplicates', { method: 'POST', body: input }));
  },
  async previewImport(input: MemberImportRequest): Promise<MemberImportPreview> {
    return MemberImportPreviewSchema.parse(await apiRequest<unknown>('/members/import/preview', { method: 'POST', body: input }));
  },
  async runImport(input: MemberImportRequest): Promise<MemberImportResult> {
    return MemberImportResultSchema.parse(await apiRequest<unknown>('/members/import', { method: 'POST', body: input }));
  },
  async create(input: CreateMemberInput): Promise<Member> {
    return MemberSchema.parse(await apiRequest<unknown>('/members', { method: 'POST', body: input }));
  },
  async detail(memberId: string, signal?: AbortSignal): Promise<MemberDetail> {
    return MemberDetailSchema.parse(await apiRequest<unknown>(`/members/${id(memberId)}`, { method: 'GET', signal }));
  },
  async update(memberId: string, input: UpdateMemberInput): Promise<Member> {
    return MemberSchema.parse(await apiRequest<unknown>(`/members/${id(memberId)}`, { method: 'PATCH', body: input }));
  },
  async setBlock(memberId: string, blocked: boolean, reason: string): Promise<Member> {
    return MemberSchema.parse(await apiRequest<unknown>(`/members/${id(memberId)}/block`, { method: 'POST', body: { blocked, reason } }));
  },
};

export const plansApi = {
  async list(query: { unitId?: string | null; includeInactive?: boolean } = {}, signal?: AbortSignal): Promise<Plan[]> {
    const raw = await apiRequest<unknown>(`/plans${qs({ unitId: query.unitId, includeInactive: query.includeInactive ? 'true' : undefined })}`, { method: 'GET', signal });
    return PlanListResponseSchema.parse(raw).items;
  },
  async create(input: CreatePlanInput): Promise<Plan> {
    return PlanSchema.parse(await apiRequest<unknown>('/plans', { method: 'POST', body: input }));
  },
  async update(planId: string, input: UpdatePlanInput): Promise<Plan> {
    return PlanSchema.parse(await apiRequest<unknown>(`/plans/${id(planId)}`, { method: 'PATCH', body: input }));
  },
  async remove(planId: string): Promise<void> {
    await apiRequest<unknown>(`/plans/${id(planId)}`, { method: 'DELETE' });
  },
};

export const subscriptionsApi = {
  async sell(input: SellPlanInput): Promise<SellPlanResponse> {
    return SellPlanResponseSchema.parse(await apiRequest<unknown>('/subscriptions/sell', { method: 'POST', body: input }));
  },
  async pendingDiscounts(signal?: AbortSignal): Promise<PendingDiscountList> {
    return PendingDiscountListSchema.parse(await apiRequest<unknown>('/subscriptions/pending-discounts', { method: 'GET', signal }));
  },
  async reviewDiscount(subscriptionId: string, input: ReviewDiscountInput): Promise<Subscription> {
    return SubscriptionSchema.parse(await apiRequest<unknown>(`/subscriptions/${id(subscriptionId)}/discount-review`, { method: 'POST', body: input }));
  },
  async freeze(subscriptionId: string, input: { startsAt: string; endsAt: string; reason: string }): Promise<FreezeResult> {
    return FreezeResultSchema.parse(await apiRequest<unknown>(`/subscriptions/${id(subscriptionId)}/freeze`, { method: 'POST', body: input }));
  },
  async unfreeze(subscriptionId: string, reason: string): Promise<{ usedDays: number; returnedDays: number }> {
    return apiRequest<{ usedDays: number; returnedDays: number }>(`/subscriptions/${id(subscriptionId)}/unfreeze`, { method: 'POST', body: { reason } });
  },
  async cancel(subscriptionId: string, input: CancelSubscriptionInput): Promise<CancelSubscriptionResponse> {
    return CancelSubscriptionResponseSchema.parse(await apiRequest<unknown>(`/subscriptions/${id(subscriptionId)}/cancel`, { method: 'POST', body: input }));
  },
};

export const accessApi = {
  async check(memberId: string, signal?: AbortSignal): Promise<CheckAccessResponse> {
    return CheckAccessResponseSchema.parse(await apiRequest<unknown>(`/access/members/${id(memberId)}`, { method: 'GET', signal }));
  },
  async checkIn(input: CheckInInput): Promise<CheckInResponse> {
    return CheckInResponseSchema.parse(await apiRequest<unknown>('/access/check-in', { method: 'POST', body: input }));
  },
};

export const memberAppAccessApi = {
  async get(memberId: string, signal?: AbortSignal): Promise<MemberAppAccess> {
    return MemberAppAccessSchema.parse(await apiRequest<unknown>(`/members/${id(memberId)}/app-access`, { method: 'GET', signal }));
  },
  async invite(memberId: string): Promise<MemberAppInviteResponse> {
    return MemberAppInviteResponseSchema.parse(await apiRequest<unknown>(`/members/${id(memberId)}/app-access/invite`, { method: 'POST' }));
  },
  async revoke(memberId: string): Promise<MemberAppAccess> {
    return MemberAppAccessSchema.parse(await apiRequest<unknown>(`/members/${id(memberId)}/app-access`, { method: 'DELETE' }));
  },
  async resolveCheckinCode(code: string): Promise<ResolvedCheckinCode> {
    return ResolvedCheckinCodeSchema.parse(await apiRequest<unknown>('/access/check-in-code', { method: 'POST', body: { code } }));
  },
};

export const financeApi = {
  async charges(query: ChargeListQuery, signal?: AbortSignal): Promise<ChargeListResponse> {
    return ChargeListResponseSchema.parse(await apiRequest<unknown>(`/charges${qs({ ...query })}`, { method: 'GET', signal }));
  },
  async createCharge(input: CreateChargeInput): Promise<Charge> {
    return ChargeSchema.parse(await apiRequest<unknown>('/charges', { method: 'POST', body: input }));
  },
  async receive(chargeId: string, method: PaymentMethod): Promise<Charge> {
    return ChargeSchema.parse(await apiRequest<unknown>(`/charges/${id(chargeId)}/payments`, { method: 'POST', body: { method } }));
  },
  async dismissPixNotice(chargeId: string): Promise<Charge> {
    return ChargeSchema.parse(await apiRequest<unknown>(`/charges/${id(chargeId)}/pix-notice/dismiss`, { method: 'POST' }));
  },
  async cancelCharge(chargeId: string, reason: string): Promise<Charge> {
    return ChargeSchema.parse(await apiRequest<unknown>(`/charges/${id(chargeId)}/cancel`, { method: 'POST', body: { reason } }));
  },
  async refund(paymentId: string, reason: string): Promise<Charge> {
    return ChargeSchema.parse(await apiRequest<unknown>(`/payments/${id(paymentId)}/refund`, { method: 'POST', body: { reason } }));
  },
  async myCash(signal?: AbortSignal): Promise<MyCashResponse> {
    return MyCashResponseSchema.parse(await apiRequest<unknown>('/cash/me', { method: 'GET', signal }));
  },
  async openCash(openingCents: number): Promise<MyCashResponse> {
    return MyCashResponseSchema.parse(await apiRequest<unknown>('/cash/open', { method: 'POST', body: { openingCents } }));
  },
  async movement(input: CashMovementInput): Promise<MyCashResponse> {
    return MyCashResponseSchema.parse(await apiRequest<unknown>('/cash/movements', { method: 'POST', body: input }));
  },
  async closeCash(countedCents: number, note: string | null): Promise<{ session: CashSession; differenceCents: number }> {
    const res = await apiRequest<{ session: unknown; differenceCents: number }>('/cash/close', { method: 'POST', body: { countedCents, note } });
    return { session: CashSessionSchema.parse(res.session), differenceCents: res.differenceCents };
  },
  async sessions(query: { from?: string; to?: string; page?: number; pageSize?: number }, signal?: AbortSignal): Promise<CashSessionListResponse> {
    return CashSessionListResponseSchema.parse(await apiRequest<unknown>(`/cash-sessions${qs(query)}`, { method: 'GET', signal }));
  },
  async session(sessionId: string, signal?: AbortSignal): Promise<CashSessionDetail> {
    return CashSessionDetailSchema.parse(await apiRequest<unknown>(`/cash-sessions/${id(sessionId)}`, { method: 'GET', signal }));
  },
  async reopen(sessionId: string, reason: string): Promise<CashSessionDetail> {
    return CashSessionDetailSchema.parse(await apiRequest<unknown>(`/cash-sessions/${id(sessionId)}/reopen`, { method: 'POST', body: { reason } }));
  },
  async report(month: string, signal?: AbortSignal): Promise<MonthlyReport> {
    return MonthlyReportSchema.parse(await apiRequest<unknown>(`/finance/report${qs({ month })}`, { method: 'GET', signal }));
  },
};

/** Chat da equipe (ADR-021). O evento avisa a barra lateral que a conversa foi lida. */
export const CHAT_READ_EVENT = 'shapeiro:chat-read';

export const teamChatApi = {
  async list(params: { before?: string; after?: string; limit?: number } = {}, signal?: AbortSignal): Promise<TeamChatPage> {
    return TeamChatPageSchema.parse(await apiRequest<unknown>(`/team-chat/messages${qs(params)}`, { method: 'GET', signal, unitId: null }));
  },
  async send(body: string): Promise<TeamMessage> {
    return TeamMessageSchema.parse(await apiRequest<unknown>('/team-chat/messages', { method: 'POST', body: { body }, unitId: null }));
  },
  async remove(messageId: string): Promise<void> {
    await apiRequest<unknown>(`/team-chat/messages/${id(messageId)}`, { method: 'DELETE', unitId: null });
  },
  async unread(signal?: AbortSignal): Promise<number> {
    return TeamChatUnreadSchema.parse(await apiRequest<unknown>('/team-chat/unread', { method: 'GET', signal, unitId: null })).unread;
  },
  async markRead(): Promise<void> {
    await apiRequest<unknown>('/team-chat/read', { method: 'POST', unitId: null });
  },
};
