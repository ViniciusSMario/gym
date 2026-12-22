/**
 * Importação de alunos por planilha. O navegador lê o arquivo e manda só o texto das células;
 * a API interpreta (datas, CPF, valores), confere com o que já existe e grava tudo ou nada.
 */
import { z } from 'zod';
import { EntityIdSchema, IsoDateSchema } from './common';

export const MEMBER_IMPORT_MAX_ROWS = 5000;
/** Vencido há mais tempo que isso não é inadimplente, é quem saiu: entra sem plano e sem dívida. */
export const MEMBER_IMPORT_MAX_OVERDUE_DAYS = 60;

export const MEMBER_IMPORT_FIELDS = [
  'fullName', 'phone', 'email', 'documentNumber', 'birthDate', 'gender', 'registrationCode', 'memberSince',
  'planName', 'dueDate', 'price', 'situation',
  'legalGuardianName', 'legalGuardianPhone', 'emergencyContactName', 'emergencyContactPhone',
  'addressLine1', 'neighborhood', 'city', 'state', 'postalCode', 'notes',
] as const;
export const MemberImportFieldSchema = z.enum(MEMBER_IMPORT_FIELDS);
export type MemberImportField = z.infer<typeof MemberImportFieldSchema>;

const cell = z.string().max(2000);
const cells = Object.fromEntries(MEMBER_IMPORT_FIELDS.map((f) => [f, cell.optional()])) as Record<MemberImportField, z.ZodOptional<typeof cell>>;
export const MemberImportRowSchema = z.object({
  /** Número da linha na planilha, para a pessoa achar o erro. */
  line: z.number().int().positive(),
  cells: z.object(cells).strict(),
}).strict();
export type MemberImportRow = z.infer<typeof MemberImportRowSchema>;

export const MemberImportRequestSchema = z.object({
  rows: z.array(MemberImportRowSchema).min(1, 'A planilha está vazia.')
    .max(MEMBER_IMPORT_MAX_ROWS, `Envie no máximo ${MEMBER_IMPORT_MAX_ROWS} alunos por vez.`),
  /** Plano escolhido para cada nome que está na planilha. `null` = entrar sem plano. */
  plans: z.array(z.object({ name: cell, planId: EntityIdSchema.nullable() }).strict()).max(500).default([]),
  /** Traz também quem está sem um dado que a academia exige (telefone, responsável do menor...). */
  includeIncomplete: z.boolean().default(false),
}).strict();
export type MemberImportRequest = z.input<typeof MemberImportRequestSchema>;

/** READY entra; INCOMPLETE só entra com `includeIncomplete`; DUPLICATE e ERROR nunca entram. */
export const MemberImportStatusSchema = z.enum(['READY', 'INCOMPLETE', 'DUPLICATE', 'ERROR']);
export type MemberImportStatus = z.infer<typeof MemberImportStatusSchema>;

export const MemberImportRowResultSchema = z.object({
  line: z.number().int(),
  name: z.string(),
  status: MemberImportStatusSchema,
  /** O que impede a linha de entrar. */
  problems: z.array(z.string()),
  /** A linha entra, mas algo foi deixado de fora ou merece conferência. */
  warnings: z.array(z.string()),
  plan: z.object({
    planId: EntityIdSchema, name: z.string(), dueDate: IsoDateSchema, priceCents: z.number().int().nonnegative(), overdue: z.boolean(),
  }).nullable(),
});
export type MemberImportRowResult = z.infer<typeof MemberImportRowResultSchema>;

export const MemberImportPreviewSchema = z.object({
  rows: z.array(MemberImportRowResultSchema),
  /** Nomes de plano da planilha: `matched` falso = ninguém escolheu ainda para onde vai. */
  plans: z.array(z.object({
    name: z.string(), count: z.number().int(), matched: z.boolean(), planId: EntityIdSchema.nullable(),
  })),
  totals: z.object({
    total: z.number().int(), ready: z.number().int(), incomplete: z.number().int(), duplicate: z.number().int(), error: z.number().int(),
    /** Entre os que entram com a opção atual. */
    importing: z.number().int(), withPlan: z.number().int(), overdue: z.number().int(),
  }),
});
export type MemberImportPreview = z.infer<typeof MemberImportPreviewSchema>;

export const MemberImportResultSchema = MemberImportPreviewSchema.extend({ imported: z.number().int() });
export type MemberImportResult = z.infer<typeof MemberImportResultSchema>;
