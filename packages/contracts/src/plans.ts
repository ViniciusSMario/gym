import { z } from 'zod';
import { EntityIdSchema, HexColorSchema, IsoDateSchema, IsoDateTimeSchema, NonNegativeMoneyCentsSchema, SlugSchema } from './common';

export const ModalityCategorySchema = z.enum(['STRENGTH', 'POWERLIFTING', 'CROSSFIT', 'PILATES', 'FUNCTIONAL', 'MARTIAL_ARTS', 'STUDIO', 'PERSONAL', 'AQUATICS', 'WELLNESS', 'DANCE', 'CUSTOM']);
export const PlanBillingCycleSchema = z.enum(['DAILY', 'WEEKLY', 'MONTHLY', 'QUARTERLY', 'SEMIANNUAL', 'ANNUAL', 'ONE_TIME', 'CREDITS']);
export const SubscriptionStatusSchema = z.enum(['PENDING', 'ACTIVE', 'PAST_DUE', 'FROZEN', 'CANCELED', 'EXPIRED']);
export const EnrollmentStatusSchema = z.enum(['DRAFT', 'PENDING_SIGNATURE', 'ACTIVE', 'SUSPENDED', 'CANCELED', 'COMPLETED']);
export const DiscountApprovalStatusSchema = z.enum(['NONE', 'PENDING', 'APPROVED', 'REJECTED']);
export type ModalityCategory = z.infer<typeof ModalityCategorySchema>;
/** Nome de cada categoria (especialidade do professor e tipo de aula). */
export const MODALITY_CATEGORY_LABELS: Readonly<Record<ModalityCategory, string>> = {
  STRENGTH: 'Musculação', POWERLIFTING: 'Força e levantamentos', CROSSFIT: 'CrossFit', PILATES: 'Pilates', FUNCTIONAL: 'Funcional',
  MARTIAL_ARTS: 'Lutas', STUDIO: 'Ginástica e aulas coletivas', PERSONAL: 'Personal', AQUATICS: 'Natação e hidro',
  WELLNESS: 'Yoga e alongamento', DANCE: 'Dança', CUSTOM: 'Outra',
};
export type PlanBillingCycle = z.infer<typeof PlanBillingCycleSchema>;
export type SubscriptionStatus = z.infer<typeof SubscriptionStatusSchema>;
export type EnrollmentStatus = z.infer<typeof EnrollmentStatusSchema>;

const count = z.number().int().nonnegative();
const nullableDateTime = IsoDateTimeSchema.nullable();
const nullableText = z.string().nullable();

export const ModalitySchema = z.object({
  id: EntityIdSchema,
  organizationId: EntityIdSchema,
  name: z.string().min(2).max(160),
  slug: SlugSchema,
  category: ModalityCategorySchema,
  description: nullableText,
  colorHex: HexColorSchema.nullable(),
  defaultDurationMinutes: z.number().int().positive().nullable(),
  requiresBooking: z.boolean(),
  isPublic: z.boolean(),
  isActive: z.boolean(),
  sortOrder: z.number().int(),
  createdAt: IsoDateTimeSchema,
  updatedAt: IsoDateTimeSchema,
});
export type Modality = z.infer<typeof ModalitySchema>;
export const CreateModalitySchema = ModalitySchema.omit({ id: true, organizationId: true, createdAt: true, updatedAt: true, isActive: true }).partial({ category: true, description: true, colorHex: true, defaultDurationMinutes: true, requiresBooking: true, isPublic: true, sortOrder: true });
export type CreateModalityInput = z.infer<typeof CreateModalitySchema>;
export const UpdateModalitySchema = CreateModalitySchema.partial().extend({ isActive: z.boolean().optional() });
export type UpdateModalityInput = z.infer<typeof UpdateModalitySchema>;

export const PlanSchema = z.object({
  id: EntityIdSchema,
  organizationId: EntityIdSchema,
  unitId: EntityIdSchema.nullable(),
  name: z.string().min(2).max(160),
  slug: SlugSchema,
  code: nullableText,
  description: nullableText,
  billingCycle: PlanBillingCycleSchema,
  durationDays: count.positive().nullable(),
  priceCents: NonNegativeMoneyCentsSchema,
  enrollmentFeeCents: NonNegativeMoneyCentsSchema,
  currency: z.string().length(3),
  weeklyCheckInLimit: count.nullable(),
  creditAllowance: count.nullable(),
  maxDependents: count,
  allUnitsAccess: z.boolean(),
  autoRenew: z.boolean(),
  freezeMaxDays: count,
  gracePeriodDays: count,
  isPublic: z.boolean(),
  isActive: z.boolean(),
  sortOrder: z.number().int(),
  modalityIds: z.array(EntityIdSchema),
  createdAt: IsoDateTimeSchema,
  updatedAt: IsoDateTimeSchema,
});
export type Plan = z.infer<typeof PlanSchema>;
export const CreatePlanSchema = PlanSchema.omit({ id: true, organizationId: true, createdAt: true, updatedAt: true, isActive: true }).partial({ unitId: true, code: true, description: true, durationDays: true, enrollmentFeeCents: true, currency: true, weeklyCheckInLimit: true, creditAllowance: true, maxDependents: true, allUnitsAccess: true, autoRenew: true, freezeMaxDays: true, gracePeriodDays: true, isPublic: true, sortOrder: true, modalityIds: true });
export type CreatePlanInput = z.infer<typeof CreatePlanSchema>;
export const UpdatePlanSchema = CreatePlanSchema.partial().extend({ isActive: z.boolean().optional() });
export type UpdatePlanInput = z.infer<typeof UpdatePlanSchema>;

export const SubscriptionSchema = z.object({
  id: EntityIdSchema,
  organizationId: EntityIdSchema,
  unitId: EntityIdSchema,
  memberId: EntityIdSchema,
  planId: EntityIdSchema,
  previousSubscriptionId: EntityIdSchema.nullable(),
  status: SubscriptionStatusSchema,
  priceCents: NonNegativeMoneyCentsSchema,
  discountCents: NonNegativeMoneyCentsSchema,
  discountReason: nullableText,
  discountStatus: DiscountApprovalStatusSchema,
  discountGivenByUserId: EntityIdSchema.nullable(),
  discountApprovedByUserId: EntityIdSchema.nullable(),
  finalPriceCents: NonNegativeMoneyCentsSchema,
  currency: z.string().length(3),
  billingDay: z.number().int().min(1).max(31).nullable(),
  startsAt: IsoDateTimeSchema,
  endsAt: nullableDateTime,
  currentPeriodStart: nullableDateTime,
  currentPeriodEnd: nullableDateTime,
  autoRenew: z.boolean(),
  frozenAt: nullableDateTime,
  frozenUntil: nullableDateTime,
  canceledAt: nullableDateTime,
  cancelReason: nullableText,
  notes: nullableText,
  createdAt: IsoDateTimeSchema,
  updatedAt: IsoDateTimeSchema,
});
export type Subscription = z.infer<typeof SubscriptionSchema>;
/** Preço final é calculado e congelado pelo servidor no momento da assinatura. */
export const CreateSubscriptionSchema = SubscriptionSchema.pick({ unitId: true, memberId: true, planId: true, startsAt: true, endsAt: true, billingDay: true, autoRenew: true, notes: true }).partial({ endsAt: true, billingDay: true, autoRenew: true, notes: true });
export type CreateSubscriptionInput = z.infer<typeof CreateSubscriptionSchema>;
export const UpdateSubscriptionSchema = z.object({ endsAt: nullableDateTime.optional(), billingDay: z.number().int().min(1).max(31).nullable().optional(), autoRenew: z.boolean().optional(), notes: nullableText.optional() });
export type UpdateSubscriptionInput = z.infer<typeof UpdateSubscriptionSchema>;
export const CancelSubscriptionSchema = z.object({
  reasonCode: z.string().min(1).max(64),
  reasonText: z.string().trim().min(1).max(500).optional(),
}).strict();
export type CancelSubscriptionInput = z.infer<typeof CancelSubscriptionSchema>;

export const SubscriptionFreezeSchema = z.object({
  id: EntityIdSchema,
  organizationId: EntityIdSchema,
  subscriptionId: EntityIdSchema,
  startsAt: IsoDateSchema,
  endsAt: IsoDateSchema,
  actualEndedAt: IsoDateSchema.nullable(),
  days: count.positive(),
  usedDays: count.nullable(),
  reason: z.string().min(1).max(500),
  registeredByUserId: EntityIdSchema,
  registeredAt: IsoDateTimeSchema,
});

/** Uma venda cria a assinatura do aluno e as cobranças (mensalidade + taxa). */
export const SellPlanSchema = z.object({
  unitId: EntityIdSchema,
  memberId: EntityIdSchema,
  planId: EntityIdSchema,
  previousSubscriptionId: EntityIdSchema.optional(),
  startsAt: IsoDateTimeSchema.optional(),
  paymentMethod: z.enum(['CASH', 'PIX', 'CARD', 'BANK_TRANSFER', 'OTHER']),
  /** Recebe na hora, no caixa aberto de quem vende (mensalidade e taxa). */
  receivePayment: z.boolean().optional(),
  discountCents: NonNegativeMoneyCentsSchema.optional(),
  enrollmentFeeDiscountCents: NonNegativeMoneyCentsSchema.optional(),
  discountReason: z.string().trim().min(1).max(500).optional(),
}).strict().refine(
  (value) => !(value.discountCents || value.enrollmentFeeDiscountCents) || Boolean(value.discountReason),
  { path: ['discountReason'], message: 'Motivo obrigatório para desconto.' },
);
export type SellPlanInput = z.infer<typeof SellPlanSchema>;

export const FreezeSubscriptionSchema = z.object({
  startsAt: IsoDateSchema,
  endsAt: IsoDateSchema,
  reason: z.string().trim().min(1).max(500),
}).strict().refine((value) => value.endsAt >= value.startsAt, {
  path: ['endsAt'], message: 'Fim deve ser igual ou posterior ao início.',
});
export const UnfreezeSubscriptionSchema = z.object({ reason: z.string().trim().min(1).max(500) }).strict();
/** Reativação cria venda nova; nunca move uma assinatura cancelada para ACTIVE. */
export const ReactivateSubscriptionSchema = z.object({
  previousSubscriptionId: EntityIdSchema,
  unitId: EntityIdSchema,
  planId: EntityIdSchema,
  startsAt: IsoDateTimeSchema.optional(),
}).strict();

export const CheckAccessResponseSchema = z.object({
  memberId: EntityIdSchema,
  unitId: EntityIdSchema,
  allowed: z.boolean(),
  status: z.enum(['NO_PLAN', 'ACTIVE', 'GRACE', 'PAST_DUE', 'FROZEN', 'CANCELED', 'BLOCKED']),
  reasonCode: z.enum(['ACTIVE', 'GRACE', 'NO_PLAN', 'PAST_DUE', 'FROZEN', 'CANCELED', 'EXPIRED', 'BLOCKED', 'MEDICAL_CERTIFICATE', 'UNSIGNED_CONTRACT', 'WRONG_UNIT', 'MANUAL_OVERRIDE']),
  reason: z.string().min(1).max(500),
  subscriptionId: EntityIdSchema.nullable(),
  graceUntil: IsoDateTimeSchema.nullable(),
  manualOverrideAvailable: z.boolean(),
  evaluatedAt: IsoDateTimeSchema,
});

export const EnrollmentSchema = z.object({
  id: EntityIdSchema,
  organizationId: EntityIdSchema,
  unitId: EntityIdSchema,
  memberId: EntityIdSchema,
  planId: EntityIdSchema,
  subscriptionId: EntityIdSchema.nullable(),
  soldByUserId: EntityIdSchema.nullable(),
  enrollmentNumber: nullableText,
  status: EnrollmentStatusSchema,
  enrollmentFeeCents: NonNegativeMoneyCentsSchema,
  discountCents: NonNegativeMoneyCentsSchema,
  discountReason: nullableText,
  discountStatus: DiscountApprovalStatusSchema,
  discountGivenByUserId: EntityIdSchema.nullable(),
  discountApprovedByUserId: EntityIdSchema.nullable(),
  enrolledAt: IsoDateTimeSchema,
  startsAt: IsoDateTimeSchema,
  endsAt: nullableDateTime,
  canceledAt: nullableDateTime,
  cancelReason: nullableText,
  notes: nullableText,
  createdAt: IsoDateTimeSchema,
  updatedAt: IsoDateTimeSchema,
});
export type Enrollment = z.infer<typeof EnrollmentSchema>;
export const CreateEnrollmentSchema = EnrollmentSchema.pick({ unitId: true, memberId: true, planId: true, subscriptionId: true, startsAt: true, endsAt: true, notes: true }).partial({ subscriptionId: true, endsAt: true, notes: true });
export type CreateEnrollmentInput = z.infer<typeof CreateEnrollmentSchema>;
export const UpdateEnrollmentSchema = z.object({ status: EnrollmentStatusSchema.optional(), startsAt: IsoDateTimeSchema.optional(), endsAt: nullableDateTime.optional(), notes: nullableText.optional() });
export type UpdateEnrollmentInput = z.infer<typeof UpdateEnrollmentSchema>;
export const CancelEnrollmentSchema = z.object({ reasonCode: z.string().min(1).max(64), reasonText: z.string().trim().min(1).max(500).optional() }).strict();
export type CancelEnrollmentInput = z.infer<typeof CancelEnrollmentSchema>;
