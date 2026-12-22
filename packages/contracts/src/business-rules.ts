import { z } from 'zod';
import { EntityIdSchema, IsoDateTimeSchema, NonNegativeMoneyCentsSchema } from './common';
import { ContractSignatureMethodSchema } from './contracts';
import { EnrollmentStatusSchema } from './plans';

const days = z.number().int().min(0).max(3650);
const percent = z.number().min(0).max(100);

export const CancellationReasonSchema = z.object({
  code: z.string().min(1).max(64).regex(/^[A-Z][A-Z0-9_]*$/),
  label: z.string().min(1).max(160),
  requiresText: z.boolean(),
});

/** Seções 3–16: opções editáveis pelo dono, com valores seguros de fábrica. */
export const BusinessRuleValuesSchema = z.object({
  // 3 — status e acesso
  accessGraceDays: days,
  requireValidMedicalCertificate: z.boolean(),
  requireSignedContract: z.boolean(),
  manualOverrideEnabled: z.boolean(),
  manualOverrideMaxPer30Days: z.number().int().min(0).max(100),
  // 4 — datas
  businessTimezoneSource: z.enum(['UNIT', 'ORGANIZATION']),
  expirySecondOfDay: z.number().int().min(0).max(86399),
  clampBillingDayToMonthEnd: z.boolean(),
  subscriptionStartPolicy: z.enum(['SALE_DATE', 'CUSTOM_DATE']),
  // 5 — venda
  defaultSignatureMethod: ContractSignatureMethodSchema,
  sellPlanAtomically: z.boolean(),
  // 6 — transições; cancelamento/conclusão continuam terminais no backend
  enrollmentTransitions: z.record(EnrollmentStatusSchema, z.array(EnrollmentStatusSchema)),
  // 7 — desconto
  receptionMaxDiscountPercent: percent,
  // 8 — congelamento
  freezeMaxDaysPerYear: days,
  freezeMinDaysPerRequest: days.min(1),
  freezeMaxRequestsPerYear: z.number().int().min(0).max(100),
  // 9 — cancelamento
  cancellationReasons: z.array(CancellationReasonSchema).min(1),
  accessUntilEndOfPaidPeriod: z.boolean(),
  cancellationNoticeDays: days,
  earlyTerminationFeePercent: percent,
  // 10 — renovação
  renewalPricePolicy: z.enum(['KEEP_CONTRACTED', 'CURRENT_PLAN_PRICE']),
  // 11 — troca e transferência
  upgradePolicy: z.enum(['IMMEDIATE_PRORATED', 'NEXT_CYCLE']),
  downgradePolicy: z.enum(['NEXT_CYCLE', 'IMMEDIATE_PRORATED']),
  unitTransferFeeCents: NonNegativeMoneyCentsSchema,
  unitTransferKeepsPriceAndDueDate: z.boolean(),
  // 12 — multiunidade
  restrictPlanSaleToUnit: z.boolean(),
  restrictTrainingToSubscriptionUnitByDefault: z.boolean(),
  // 13 — cadastro
  requiredMemberFields: z.array(z.enum(['fullName', 'phone', 'email', 'documentNumber', 'birthDate'])).min(1),
  suggestPossibleDuplicateMembers: z.boolean(),
  // 14 — menores e dependentes
  requireGuardianForMinors: z.boolean(),
  minorAgeYears: z.number().int().min(1).max(25),
  dependentsUseHolderPlan: z.boolean(),
  // 15 — papéis (matriz inicial em DEFAULT_ROLE_PERMISSIONS)
  ownerCanEditDefaultRoles: z.boolean(),
  // 16 — fechamento do dia (gaveta)
  /** Troco que fica na gaveta: o dia começa com ele, sem precisar "abrir caixa". */
  cashDrawerFloatCents: z.number().int().min(0).max(100_000_000),
  cashSessionPerUser: z.boolean(),
  cashDifferenceBlocksClose: z.boolean(),
  cashDifferenceAlertsManager: z.boolean(),
  closedCashReopenRequiresManager: z.boolean(),
  reassessmentIntervalDays: z.number().int().min(15).max(365),
  memberAbsenceAlertDays: z.number().int().min(3).max(90),
  workoutRenewalDays: z.number().int().min(14).max(365),
  // 18 — agenda de aulas
  classBookingWindowDays: z.number().int().min(1).max(60),
  classLateCancelMinutes: z.number().int().min(0).max(1440),
  classInstructorRequiresCref: z.boolean(),
  // 19 — catraca
  /** Passar de novo nesse intervalo libera, mas não conta outro check-in. */
  turnstileReentryMinutes: z.number().int().min(0).max(240),
  /** Dias sem plano até apagar rosto e cartão da catraca (LGPD). */
  turnstileForgetDays: z.number().int().min(1).max(730),
  // 20 — app do aluno
  /** O aluno só registra a ficha pelo app depois da entrada do dia; a equipe registra sempre. */
  workoutRequiresCheckIn: z.boolean(),
}).strict();

export const DEFAULT_BUSINESS_RULES = BusinessRuleValuesSchema.parse({
  accessGraceDays: 5,
  requireValidMedicalCertificate: false,
  requireSignedContract: false,
  manualOverrideEnabled: true,
  manualOverrideMaxPer30Days: 1,
  businessTimezoneSource: 'UNIT',
  expirySecondOfDay: 86399,
  clampBillingDayToMonthEnd: true,
  subscriptionStartPolicy: 'SALE_DATE',
  defaultSignatureMethod: 'DIGITAL_ACCEPTANCE',
  sellPlanAtomically: true,
  enrollmentTransitions: {
    DRAFT: ['PENDING_SIGNATURE'],
    PENDING_SIGNATURE: ['ACTIVE'],
    ACTIVE: ['SUSPENDED', 'CANCELED', 'COMPLETED'],
    SUSPENDED: ['ACTIVE', 'CANCELED', 'COMPLETED'],
    CANCELED: [],
    COMPLETED: [],
  },
  receptionMaxDiscountPercent: 10,
  freezeMaxDaysPerYear: 30,
  freezeMinDaysPerRequest: 7,
  freezeMaxRequestsPerYear: 2,
  cancellationReasons: [
    { code: 'PRICE', label: 'Preço', requiresText: false },
    { code: 'MOVED', label: 'Mudança de cidade/bairro', requiresText: false },
    { code: 'HEALTH', label: 'Saúde/lesão', requiresText: false },
    { code: 'TIME', label: 'Falta de tempo', requiresText: false },
    { code: 'SERVICE', label: 'Insatisfação com atendimento', requiresText: false },
    { code: 'FACILITIES', label: 'Insatisfação com estrutura', requiresText: false },
    { code: 'COMPETITOR', label: 'Foi para outra academia', requiresText: false },
    { code: 'OTHER', label: 'Outro (texto)', requiresText: true },
  ],
  accessUntilEndOfPaidPeriod: true,
  cancellationNoticeDays: 0,
  earlyTerminationFeePercent: 0,
  renewalPricePolicy: 'KEEP_CONTRACTED',
  upgradePolicy: 'IMMEDIATE_PRORATED',
  downgradePolicy: 'NEXT_CYCLE',
  unitTransferFeeCents: 0,
  unitTransferKeepsPriceAndDueDate: true,
  restrictPlanSaleToUnit: true,
  restrictTrainingToSubscriptionUnitByDefault: true,
  requiredMemberFields: ['fullName', 'phone'],
  suggestPossibleDuplicateMembers: true,
  requireGuardianForMinors: true,
  minorAgeYears: 18,
  dependentsUseHolderPlan: true,
  ownerCanEditDefaultRoles: true,
  cashDrawerFloatCents: 0,
  cashSessionPerUser: true,
  cashDifferenceBlocksClose: false,
  cashDifferenceAlertsManager: true,
  closedCashReopenRequiresManager: true,
  reassessmentIntervalDays: 90,
  memberAbsenceAlertDays: 10,
  workoutRenewalDays: 60,
  classBookingWindowDays: 7,
  classLateCancelMinutes: 120,
  classInstructorRequiresCref: true,
  turnstileReentryMinutes: 15,
  turnstileForgetDays: 90,
  workoutRequiresCheckIn: false,
});
export type BusinessRuleValues = z.infer<typeof BusinessRuleValuesSchema>;

/** JSON persistido guarda só sobrescritas; ausência de chave herda o próximo nível. */
export const BusinessRuleOverridesSchema = BusinessRuleValuesSchema.partial().strict();
export type BusinessRuleOverrides = z.infer<typeof BusinessRuleOverridesSchema>;
export const BusinessRuleSettingsSchema = z.object({
  id: EntityIdSchema,
  organizationId: EntityIdSchema,
  unitId: EntityIdSchema.nullable(),
  settings: BusinessRuleOverridesSchema,
  createdAt: IsoDateTimeSchema,
  updatedAt: IsoDateTimeSchema,
});
export const UpdateBusinessRuleSettingsSchema = z.object({
  settings: BusinessRuleOverridesSchema,
}).strict();

export function resolveBusinessRules(
  organization: BusinessRuleOverrides = {},
  unit: BusinessRuleOverrides = {},
): BusinessRuleValues {
  return BusinessRuleValuesSchema.parse({ ...DEFAULT_BUSINESS_RULES, ...organization, ...unit });
}

type JsonValue = null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue };
const JsonValueSchema: z.ZodType<JsonValue> = z.lazy(() => z.union([
  z.null(), z.boolean(), z.number(), z.string(),
  z.array(JsonValueSchema), z.record(JsonValueSchema),
]));

export const BusinessRuleChangeSchema = z.object({
  id: EntityIdSchema,
  organizationId: EntityIdSchema,
  unitId: EntityIdSchema.nullable(),
  ruleKey: BusinessRuleValuesSchema.keyof(),
  oldValue: JsonValueSchema.nullable(),
  newValue: JsonValueSchema,
  changedByUserId: EntityIdSchema,
  changedAt: IsoDateTimeSchema,
});
