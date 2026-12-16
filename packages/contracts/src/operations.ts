import { z } from 'zod';
import { EntityIdSchema, IsoDateTimeSchema, NonNegativeMoneyCentsSchema } from './common';
import {
  BusinessRuleChangeSchema, BusinessRuleOverridesSchema, BusinessRuleValuesSchema,
} from './business-rules';
import { MannequinLookSchema } from './mannequin';
import { MemberDisplayStatusSchema, MemberSchema } from './members';
import { CheckAccessResponseSchema, ModalityCategorySchema, PlanSchema, SubscriptionSchema } from './plans';

// ------------------------------------------------------------ §0 regras da academia

export const BusinessRuleKeySchema = BusinessRuleValuesSchema.keyof();
export type BusinessRuleKey = z.infer<typeof BusinessRuleKeySchema>;
export const BusinessRuleSourceSchema = z.enum(['DEFAULT', 'ORGANIZATION', 'UNIT']);

/** GET /business-rules: valor em vigor, padrão de fábrica e de onde cada valor vem. */
export const BusinessRulesViewSchema = z.object({
  unitId: EntityIdSchema.nullable(),
  values: BusinessRuleValuesSchema,
  defaults: BusinessRuleValuesSchema,
  organizationOverrides: BusinessRuleOverridesSchema,
  unitOverrides: BusinessRuleOverridesSchema,
  sources: z.record(BusinessRuleKeySchema, BusinessRuleSourceSchema),
});
export type BusinessRulesView = z.infer<typeof BusinessRulesViewSchema>;

/** Volta as chaves ao padrão de fábrica. */
export const RestoreBusinessRulesSchema = z.object({
  keys: z.array(BusinessRuleKeySchema).min(1).max(64),
}).strict();
export type RestoreBusinessRulesInput = z.infer<typeof RestoreBusinessRulesSchema>;

export const BusinessRuleHistoryItemSchema = BusinessRuleChangeSchema.extend({
  changedByName: z.string().nullable(),
});
export const BusinessRuleHistoryResponseSchema = z.object({
  items: z.array(BusinessRuleHistoryItemSchema),
});
export type BusinessRuleHistoryResponse = z.infer<typeof BusinessRuleHistoryResponseSchema>;

// ------------------------------------------------------------ §3/§13 alunos

export const MemberAccessSummarySchema = z.object({
  status: MemberDisplayStatusSchema,
  reason: z.string(),
  allowed: z.boolean(),
  subscriptionId: EntityIdSchema.nullable(),
  planName: z.string().nullable(),
  dueDate: z.string().nullable(),
});
export type MemberAccessSummary = z.infer<typeof MemberAccessSummarySchema>;

export const MemberListItemSchema = MemberSchema.pick({
  id: true, fullName: true, socialName: true, email: true, phone: true, documentNumber: true,
  birthDate: true, primaryUnitId: true, holderMemberId: true, createdAt: true,
}).extend({ access: MemberAccessSummarySchema });
export type MemberListItem = z.infer<typeof MemberListItemSchema>;

export const MemberListQuerySchema = z.object({
  q: z.string().trim().max(160).optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
  /** Só alunos nesta situação (calculada na hora, como na ficha). */
  status: MemberDisplayStatusSchema.optional(),
});
export const MemberListResponseSchema = z.object({
  items: z.array(MemberListItemSchema),
  page: z.number().int(),
  pageSize: z.number().int(),
  total: z.number().int(),
  /** Quantos alunos da busca (sem o filtro de situação) estão em cada situação. */
  counts: z.record(MemberDisplayStatusSchema, z.number().int()),
});
export type MemberListResponse = z.infer<typeof MemberListResponseSchema>;

/** Antes de salvar, a tela pergunta "já existe?" com CPF, telefone e e-mail. */
export const MemberDuplicateCheckSchema = z.object({
  documentNumber: z.string().trim().max(32).optional(),
  phone: z.string().trim().max(32).optional(),
  email: z.string().trim().max(254).optional(),
  excludeMemberId: EntityIdSchema.optional(),
}).strict();
export type MemberDuplicateCheckInput = z.infer<typeof MemberDuplicateCheckSchema>;
export const MemberDuplicateSchema = z.object({
  id: EntityIdSchema,
  fullName: z.string(),
  matchedOn: z.array(z.enum(['documentNumber', 'phone', 'email'])).min(1),
});
export const MemberDuplicateResponseSchema = z.object({ items: z.array(MemberDuplicateSchema) });
export type MemberDuplicateResponse = z.infer<typeof MemberDuplicateResponseSchema>;

export const MemberDetailSchema = z.object({
  member: MemberSchema,
  access: MemberAccessSummarySchema,
  /** `modalityCategories`: categorias das modalidades do plano (vazio = plano livre). */
  subscriptions: z.array(SubscriptionSchema.extend({ planName: z.string(), modalityCategories: z.array(ModalityCategorySchema) })),
  holder: z.object({ id: EntityIdSchema, fullName: z.string() }).nullable(),
  dependents: z.array(z.object({ id: EntityIdSchema, fullName: z.string() })),
  /** Aparência do manequim escolhida pelo aluno no app (null = padrão). */
  mannequinLook: MannequinLookSchema.nullable(),
});
export type MemberDetail = z.infer<typeof MemberDetailSchema>;

// ------------------------------------------------------------ §5 venda

export const SellPlanResponseSchema = z.object({
  subscription: SubscriptionSchema,
  discount: z.object({
    status: z.enum(['NONE', 'APPROVED', 'PENDING']),
    percent: z.number(),
    totalCents: NonNegativeMoneyCentsSchema,
  }),
  /** Quanto entrou no caixa na venda (0 se não recebeu agora). */
  receivedCents: NonNegativeMoneyCentsSchema.default(0),
});
export type SellPlanResponse = z.infer<typeof SellPlanResponseSchema>;

/** Gerente/dono decide o desconto acima do limite da recepção (§7). */
export const ReviewDiscountSchema = z.object({
  decision: z.enum(['APPROVE', 'REJECT']),
  note: z.string().trim().min(1).max(500).optional(),
}).strict();
export type ReviewDiscountInput = z.infer<typeof ReviewDiscountSchema>;

export const PendingDiscountSchema = z.object({
  subscriptionId: EntityIdSchema,
  memberId: EntityIdSchema,
  memberName: z.string(),
  planName: z.string(),
  priceCents: NonNegativeMoneyCentsSchema,
  discountCents: NonNegativeMoneyCentsSchema,
  enrollmentFeeCents: NonNegativeMoneyCentsSchema,
  enrollmentFeeDiscountCents: NonNegativeMoneyCentsSchema,
  discountReason: z.string().nullable(),
  givenByName: z.string().nullable(),
  createdAt: IsoDateTimeSchema,
});
export const PendingDiscountListSchema = z.object({ items: z.array(PendingDiscountSchema) });
export type PendingDiscountList = z.infer<typeof PendingDiscountListSchema>;

export const PlanListResponseSchema = z.object({ items: z.array(PlanSchema) });
export type PlanListResponse = z.infer<typeof PlanListResponseSchema>;

// ------------------------------------------------------------ §3 check-in

export const CheckInSchema = z.object({
  memberId: EntityIdSchema,
  /** Motivo da liberação manual; só vale quando a regra nega e a liberação está disponível. */
  manualOverrideReason: z.string().trim().min(3).max(500).optional(),
}).strict();
export type CheckInInput = z.infer<typeof CheckInSchema>;

export const CheckInResponseSchema = CheckAccessResponseSchema.extend({
  checkedIn: z.boolean(),
  manualOverride: z.boolean(),
  /** Catraca aberta junto com o check-in da recepção. Ausente = academia sem catraca. */
  turnstile: z.object({ name: z.string(), released: z.boolean() }).optional(),
});
export type CheckInResponse = z.infer<typeof CheckInResponseSchema>;
export type CheckAccessResponse = z.infer<typeof CheckAccessResponseSchema>;

export const CancelSubscriptionResponseSchema = z.object({
  subscription: SubscriptionSchema,
  accessUntil: IsoDateTimeSchema.nullable(),
  earlyTerminationFeeCents: NonNegativeMoneyCentsSchema,
});
export type CancelSubscriptionResponse = z.infer<typeof CancelSubscriptionResponseSchema>;

export const FreezeResultSchema = z.object({
  subscription: SubscriptionSchema,
  freezeDays: z.number().int(),
  remainingDaysInYear: z.number().int(),
});
export type FreezeResult = z.infer<typeof FreezeResultSchema>;
