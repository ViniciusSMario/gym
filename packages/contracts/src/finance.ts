/**
 * Mensalidades e caixa simples (Fase 8). Dinheiro sempre em centavos inteiros (ADR-002).
 */
import { z } from 'zod';
import { EntityIdSchema, IsoDateSchema, IsoDateTimeSchema } from './common';

export const PAYMENT_METHODS = ['CASH', 'PIX', 'CARD', 'BANK_TRANSFER', 'OTHER'] as const;
export const PaymentMethodSchema = z.enum(PAYMENT_METHODS);
export type PaymentMethod = z.infer<typeof PaymentMethodSchema>;

export const CHARGE_KINDS = ['MEMBERSHIP', 'ENROLLMENT_FEE', 'CANCELLATION_FEE', 'OTHER'] as const;
export const ChargeKindSchema = z.enum(CHARGE_KINDS);
export type ChargeKind = z.infer<typeof ChargeKindSchema>;

export const ChargeStatusSchema = z.enum(['OPEN', 'PAID', 'CANCELED']);
export type ChargeStatus = z.infer<typeof ChargeStatusSchema>;

/** Como a mensalidade aparece na tela: vencida, vence hoje, a vencer, paga ou cancelada. */
export const ChargeDisplayStatusSchema = z.enum(['OVERDUE', 'DUE_TODAY', 'UPCOMING', 'PAID', 'CANCELED']);
export type ChargeDisplayStatus = z.infer<typeof ChargeDisplayStatusSchema>;

/** A mensalidade da renovação é gerada esta quantidade de dias antes do vencimento. */
export const CHARGE_LEAD_DAYS = 7;
/** Teto de um valor digitado na recepção: R$ 100.000,00. */
export const MAX_CHARGE_CENTS = 10_000_000;

const optionalText = (max: number) => z.string().trim().max(max).nullable().optional().transform((v) => (v ? v : null));
const amount = z.number().int('Valor em centavos.').positive('Informe um valor maior que zero.').max(MAX_CHARGE_CENTS, 'Valor alto demais.');
const reason = z.string().trim().min(3, 'Escreva o motivo (pelo menos 3 letras).').max(500);

export function chargeDisplayStatus(status: ChargeStatus, dueDate: string, today: string): ChargeDisplayStatus {
  if (status === 'PAID') return 'PAID';
  if (status === 'CANCELED') return 'CANCELED';
  if (dueDate < today) return 'OVERDUE';
  return dueDate === today ? 'DUE_TODAY' : 'UPCOMING';
}

/** Dias entre duas datas YYYY-MM-DD (b − a). */
export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}

// --- Mensalidades -----------------------------------------------------------------------------

export const ChargePaymentSchema = z.object({
  id: EntityIdSchema,
  method: PaymentMethodSchema,
  amountCents: z.number().int(),
  receivedAt: IsoDateTimeSchema,
  receivedByName: z.string().nullable(),
  refundedAt: IsoDateTimeSchema.nullable(),
  refundReason: z.string().nullable(),
  refundedByName: z.string().nullable(),
});
export type ChargePayment = z.infer<typeof ChargePaymentSchema>;

export const ChargeSchema = z.object({
  id: EntityIdSchema,
  memberId: EntityIdSchema,
  memberName: z.string(),
  memberPhone: z.string().nullable(),
  subscriptionId: EntityIdSchema.nullable(),
  kind: ChargeKindSchema,
  description: z.string(),
  amountCents: z.number().int(),
  dueDate: IsoDateSchema,
  periodStart: IsoDateSchema.nullable(),
  periodEnd: IsoDateSchema.nullable(),
  status: ChargeStatusSchema,
  displayStatus: ChargeDisplayStatusSchema,
  /** Dias de atraso (só vencida). */
  daysLate: z.number().int(),
  paidAt: IsoDateTimeSchema.nullable(),
  /** O aluno avisou pelo app que pagou por Pix. Não é baixa: a recepção confere no extrato antes. */
  pixNoticeAt: IsoDateTimeSchema.nullable(),
  /** Pagamento valendo (o estornado aparece em `refunds`). */
  payment: ChargePaymentSchema.nullable(),
  refunds: z.array(ChargePaymentSchema),
  cancelReason: z.string().nullable(),
  canceledByName: z.string().nullable(),
  createdAt: IsoDateTimeSchema,
});
export type Charge = z.infer<typeof ChargeSchema>;

export const ChargeListQuerySchema = z.object({
  /** open = em aberto (vencidas primeiro); overdue = só vencidas; pix = o aluno avisou que pagou; paid = pagas; all = todas. */
  status: z.enum(['open', 'overdue', 'pix', 'paid', 'all']).default('open'),
  memberId: EntityIdSchema.optional(),
  q: z.string().trim().max(120).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(30),
}).strict();
export type ChargeListQuery = z.input<typeof ChargeListQuerySchema>;

export const ChargeListResponseSchema = z.object({
  items: z.array(ChargeSchema),
  totalItems: z.number().int(),
  /** Soma das mensalidades do filtro (centavos). */
  totalCents: z.number().int(),
  today: IsoDateSchema,
  timezone: z.string(),
});
export type ChargeListResponse = z.infer<typeof ChargeListResponseSchema>;

export const CreateChargeSchema = z.object({
  memberId: EntityIdSchema,
  description: z.string().trim().min(2, 'Descreva a cobrança.').max(120),
  amountCents: amount,
  dueDate: IsoDateSchema,
}).strict();
export type CreateChargeInput = z.input<typeof CreateChargeSchema>;

export const ReceivePaymentSchema = z.object({ method: PaymentMethodSchema }).strict();
export type ReceivePaymentInput = z.input<typeof ReceivePaymentSchema>;
export const CancelChargeSchema = z.object({ reason }).strict();
export const RefundPaymentSchema = z.object({ reason }).strict();

// --- Caixa -------------------------------------------------------------------------------------

export const CashMovementTypeSchema = z.enum(['SUPPLY', 'WITHDRAWAL']);
export type CashMovementType = z.infer<typeof CashMovementTypeSchema>;

export const OpenCashSessionSchema = z.object({
  /** Fundo de troco em dinheiro. */
  openingCents: z.number().int().min(0).max(MAX_CHARGE_CENTS),
}).strict();
export const CloseCashSessionSchema = z.object({
  /** Dinheiro contado na gaveta. */
  countedCents: z.number().int().min(0).max(MAX_CHARGE_CENTS * 10),
  note: optionalText(500),
}).strict();
export const CashMovementInputSchema = z.object({ type: CashMovementTypeSchema, amountCents: amount, reason }).strict();
export type CashMovementInput = z.input<typeof CashMovementInputSchema>;
export const ReopenCashSessionSchema = z.object({ reason }).strict();

export const CashEntrySchema = z.object({
  id: EntityIdSchema,
  at: IsoDateTimeSchema,
  /** RECEIPT = recebimento; REFUND = estorno; SUPPLY = reforço; WITHDRAWAL = sangria. */
  type: z.enum(['RECEIPT', 'REFUND', 'SUPPLY', 'WITHDRAWAL']),
  method: PaymentMethodSchema,
  /** Positivo entra, negativo sai. */
  amountCents: z.number().int(),
  description: z.string(),
  memberName: z.string().nullable(),
  byName: z.string().nullable(),
});
export type CashEntry = z.infer<typeof CashEntrySchema>;

export const CashTotalsSchema = z.object({
  /** Recebido menos estornado, por forma de pagamento. */
  byMethod: z.record(PaymentMethodSchema, z.number().int()),
  receivedCents: z.number().int(),
  refundedCents: z.number().int(),
  supplyCents: z.number().int(),
  withdrawalCents: z.number().int(),
  /** Dinheiro que deveria estar na gaveta: fundo + dinheiro recebido − estornado + reforço − sangria. */
  expectedCashCents: z.number().int(),
});
export type CashTotals = z.infer<typeof CashTotalsSchema>;

export const CashSessionSchema = z.object({
  id: EntityIdSchema,
  userId: EntityIdSchema,
  userName: z.string(),
  status: z.enum(['OPEN', 'CLOSED']),
  openedAt: IsoDateTimeSchema,
  openingCents: z.number().int(),
  closedAt: IsoDateTimeSchema.nullable(),
  countedCents: z.number().int().nullable(),
  differenceCents: z.number().int().nullable(),
  closeNote: z.string().nullable(),
  reopenedAt: IsoDateTimeSchema.nullable(),
  reopenReason: z.string().nullable(),
  /** Fechado com diferença e a academia avisa o gerente. */
  alert: z.boolean(),
  totals: CashTotalsSchema,
});
export type CashSession = z.infer<typeof CashSessionSchema>;

export const CashSessionDetailSchema = CashSessionSchema.extend({ entries: z.array(CashEntrySchema) });
export type CashSessionDetail = z.infer<typeof CashSessionDetailSchema>;

export const MyCashResponseSchema = z.object({
  /** Caixa aberto que recebe os pagamentos de quem está logado (o próprio ou o compartilhado). */
  current: CashSessionDetailSchema.nullable(),
  recent: z.array(CashSessionSchema),
  perUser: z.boolean(),
});
export type MyCashResponse = z.infer<typeof MyCashResponseSchema>;

export const CashSessionListQuerySchema = z.object({
  from: IsoDateSchema.optional(),
  to: IsoDateSchema.optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(30),
}).strict();
export const CashSessionListResponseSchema = z.object({ items: z.array(CashSessionSchema), totalItems: z.number().int() });
export type CashSessionListResponse = z.infer<typeof CashSessionListResponseSchema>;

/** Caixa esperado = fundo + dinheiro (recebido − estornado) + reforço − sangria. */
export function expectedCash(t: { openingCents: number; cashInCents: number; cashRefundCents: number; supplyCents: number; withdrawalCents: number }): number {
  return t.openingCents + t.cashInCents - t.cashRefundCents + t.supplyCents - t.withdrawalCents;
}

// --- Relatório do mês --------------------------------------------------------------------------

export const MonthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Mês no formato AAAA-MM.');
export const MonthlyReportQuerySchema = z.object({ month: MonthSchema }).strict();

export const MonthlyReportSchema = z.object({
  month: MonthSchema,
  timezone: z.string(),
  received: z.object({
    /** Recebido no mês menos estornos feitos no mês. */
    netCents: z.number().int(),
    receivedCents: z.number().int(),
    refundedCents: z.number().int(),
    count: z.number().int(),
    byMethod: z.record(PaymentMethodSchema, z.number().int()),
    byKind: z.record(ChargeKindSchema, z.number().int()),
    daily: z.array(z.object({ date: IsoDateSchema, cents: z.number().int() })),
  }),
  /** Mensalidades com vencimento no mês. */
  due: z.object({
    totalCents: z.number().int(),
    paidCents: z.number().int(),
    openCents: z.number().int(),
    overdueCents: z.number().int(),
    count: z.number().int(),
    paidCount: z.number().int(),
    overdueCount: z.number().int(),
  }),
  /** Inadimplência hoje (todas as vencidas em aberto, de qualquer mês). */
  overdueNow: z.object({ members: z.number().int(), cents: z.number().int() }),
  sales: z.number().int(),
  cancellations: z.array(z.object({ reason: z.string(), count: z.number().int() })),
  cash: z.array(z.object({ userName: z.string(), sessions: z.number().int(), differenceCents: z.number().int(), alerts: z.number().int() })),
});
export type MonthlyReport = z.infer<typeof MonthlyReportSchema>;

/** "120,50" | "R$ 1.200" | "15" → centavos; null se inválido. */
export function parseMoneyToCents(text: string): number | null {
  const clean = text.replace(/R\$\s?/i, '').replace(/\s/g, '');
  if (!clean) return null;
  const normalized = clean.includes(',') ? clean.replace(/\./g, '').replace(',', '.')
    : /^\d{1,3}(\.\d{3})+$/.test(clean) ? clean.replace(/\./g, '') : clean;
  if (!/^\d+(\.\d{1,2})?$/.test(normalized)) return null;
  return Math.round(Number(normalized) * 100);
}
