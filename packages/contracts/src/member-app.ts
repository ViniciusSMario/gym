/**
 * App do aluno (Fase 7): acesso por convite, login próprio (separado da equipe), treino do dia,
 * WOD, evolução e QR de check-in.
 */
import { CertificateSituationSchema } from './medical-certificate';
import { z } from 'zod';
import { EntityIdSchema, IsoDateSchema, IsoDateTimeSchema } from './common';
import { MemberWodHistorySchema, WodDetailSchema, WodListItemSchema } from './crossfit';
import { ExerciseSchema } from './exercises';
import { ChargeDisplayStatusSchema, ChargeKindSchema, PaymentMethodSchema } from './finance';
import { MemberProgressSchema } from './progress';
import { AgendaOccurrenceSchema, BookClassSchema, ClassBookingStatusSchema, type BookingProblem } from './schedule';
import { WorkoutPlanSchema, WorkoutSessionSchema } from './workouts';
import { MemberBodySchema } from './mannequin';

/** Validade do convite (link de ativação) e do QR de check-in. */
export const MEMBER_INVITE_TTL_DAYS = 7;
export const CHECKIN_CODE_TTL_SECONDS = 60;
/** O aluno pode lançar o próprio resultado de WOD até 7 dias depois. */
export const MEMBER_WOD_RESULT_WINDOW_DAYS = 7;

const EmailSchema = z.string().trim().toLowerCase().email('E-mail inválido.').max(254);
const PasswordSchema = z.string().min(8, 'A senha precisa de pelo menos 8 caracteres.').max(128);
/** Token opaco do convite (base64url, 43 caracteres). */
const InviteTokenSchema = z.string().regex(/^[A-Za-z0-9_-]{32,128}$/, 'Link de acesso inválido.');

// --- Equipe: liberar acesso -------------------------------------------------------------------

export const MemberAppAccessSchema = z.object({
  status: z.enum(['NONE', 'INVITED', 'ACTIVE']),
  /** E-mail de login (só com acesso ativo). */
  email: z.string().nullable(),
  lastLoginAt: IsoDateTimeSchema.nullable(),
  inviteExpiresAt: IsoDateTimeSchema.nullable(),
});
export type MemberAppAccess = z.infer<typeof MemberAppAccessSchema>;

export const MemberAppInviteResponseSchema = z.object({
  /** Mostrado uma única vez: o servidor guarda só o hash. */
  token: z.string(),
  expiresAt: IsoDateTimeSchema,
  access: MemberAppAccessSchema,
});
export type MemberAppInviteResponse = z.infer<typeof MemberAppInviteResponseSchema>;

// --- Aluno: ativação e login ------------------------------------------------------------------

export const MemberInviteInfoSchema = z.object({
  firstName: z.string(),
  academyName: z.string(),
  suggestedEmail: z.string().nullable(),
  expiresAt: IsoDateTimeSchema,
});
export type MemberInviteInfo = z.infer<typeof MemberInviteInfoSchema>;

export const MemberActivateSchema = z.object({
  token: InviteTokenSchema,
  email: EmailSchema,
  password: PasswordSchema,
}).strict();
export type MemberActivateInput = z.input<typeof MemberActivateSchema>;

export const MemberLoginSchema = z.object({
  email: EmailSchema,
  password: z.string().min(1).max(128),
}).strict();
export type MemberLoginInput = z.input<typeof MemberLoginSchema>;

export const MemberProfileSchema = z.object({
  memberId: EntityIdSchema,
  firstName: z.string(),
  fullName: z.string(),
  email: z.string(),
  academy: z.object({
    name: z.string(), timezone: z.string(), primaryColor: z.string().nullable(),
    /** Contato da unidade principal, para o aluno falar com a academia (ADR-025). */
    phone: z.string().nullable().default(null),
    address: z.string().nullable().default(null),
    instagram: z.string().nullable().default(null),
    openingHours: z.string().nullable().default(null),
  }),
  crossfitEnabled: z.boolean(),
  /** Módulos que o dono deixou ligados (ADR-024). */
  workoutsEnabled: z.boolean(),
  assessmentsEnabled: z.boolean(),
  scheduleEnabled: z.boolean(),
});
export type MemberProfile = z.infer<typeof MemberProfileSchema>;

export const MemberAuthResponseSchema = z.object({
  accessToken: z.string(),
  accessTokenExpiresAt: IsoDateTimeSchema,
  profile: MemberProfileSchema,
});
export type MemberAuthResponse = z.infer<typeof MemberAuthResponseSchema>;

// --- Aluno: telas -----------------------------------------------------------------------------

export const MEMBER_BOOKING_PROBLEMS = [
  'CLASS_CANCELED', 'CLASS_OVER', 'TOO_EARLY', 'FULL', 'MEMBER_BLOCKED', 'NO_PLAN', 'PLAN_EXCLUDES_MODALITY', 'ALREADY_BOOKED', 'TIME_CLASH',
] as const satisfies readonly BookingProblem[];

/** Os mesmos impedimentos da recepção, ditos para o próprio aluno. */
export const MEMBER_BOOKING_MESSAGES: Readonly<Record<BookingProblem, string>> = {
  CLASS_CANCELED: 'Esta aula foi cancelada.',
  CLASS_OVER: 'Esta aula já começou.',
  TOO_EARLY: 'A reserva para esta data ainda não abriu.',
  FULL: 'Turma cheia.',
  MEMBER_BLOCKED: 'Seu cadastro está bloqueado. Fale com a recepção.',
  NO_PLAN: 'Você não tem plano em vigor. Fale com a recepção.',
  PLAN_EXCLUDES_MODALITY: 'Seu plano não inclui esta modalidade.',
  ALREADY_BOOKED: 'Você já está nesta aula.',
  TIME_CLASH: 'Você já tem outra aula neste horário.',
};

/** Uma aula do dia vista pelo aluno: vagas e a reserva dele, nunca quem mais reservou. */
export const MemberClassSchema = AgendaOccurrenceSchema.pick({
  scheduleId: true, date: true, startTime: true, endTime: true, modality: true, substitute: true, room: true, capacity: true, canceled: true, cancelReason: true,
}).extend({
  instructorName: z.string(),
  /** Vagas livres; null = sem limite. */
  spotsLeft: z.number().int().nullable(),
  /** Modalidade sem reserva: é só chegar. */
  requiresBooking: z.boolean(),
  /** Reserva do aluno (a cancelada não aparece). */
  booking: z.object({ id: EntityIdSchema, status: ClassBookingStatusSchema }).nullable(),
  /** Por que não dá para reservar agora; null = pode reservar. */
  problem: z.enum(MEMBER_BOOKING_PROBLEMS).nullable(),
  canCancel: z.boolean(),
  /** Cancelar agora fica marcado como em cima da hora. */
  lateCancel: z.boolean(),
});
export type MemberClass = z.infer<typeof MemberClassSchema>;

export const MemberClassesResponseSchema = z.object({
  today: IsoDateSchema,
  /** Último dia com reserva aberta. */
  until: IsoDateSchema,
  lateCancelMinutes: z.number().int(),
  classes: z.array(MemberClassSchema),
});
export type MemberClassesResponse = z.infer<typeof MemberClassesResponseSchema>;
export const MemberBookClassSchema = BookClassSchema.omit({ memberId: true }).strict();
export type MemberBookClassInput = z.infer<typeof MemberBookClassSchema>;

export const MemberChargeSchema = z.object({
  id: EntityIdSchema,
  kind: ChargeKindSchema,
  description: z.string(),
  amountCents: z.number().int(),
  dueDate: IsoDateSchema,
  displayStatus: ChargeDisplayStatusSchema,
  daysLate: z.number().int(),
  paidAt: IsoDateTimeSchema.nullable(),
  method: PaymentMethodSchema.nullable(),
  /** Pix copia e cola desta cobrança (só em aberto e com a chave da academia cadastrada). */
  pixCode: z.string().nullable(),
  /** Quando o aluno avisou que pagou por Pix. */
  pixNoticeAt: IsoDateTimeSchema.nullable(),
});
export type MemberCharge = z.infer<typeof MemberChargeSchema>;

/** "Minha conta": plano, mensalidades e contato. Só leitura; quem recebe é a recepção. */
export const MemberAccountSchema = z.object({
  today: IsoDateSchema,
  email: z.string(),
  phone: z.string().nullable(),
  plan: z.object({
    name: z.string(),
    priceCents: z.number().int(),
    situation: z.enum(['OK', 'OVERDUE', 'FROZEN', 'NOT_STARTED', 'EXPIRED']),
    startsOn: IsoDateSchema,
    validUntil: IsoDateSchema.nullable(),
    autoRenew: z.boolean(),
    /** Vazio = plano livre (todas as modalidades). */
    modalities: z.array(z.string()),
  }).nullable(),
  open: z.array(MemberChargeSchema),
  /** Nome para o aluno conferir no app do banco. Nulo = academia sem Pix cadastrado. */
  pixReceiverName: z.string().nullable(),
  paid: z.array(MemberChargeSchema),
});
export type MemberAccount = z.infer<typeof MemberAccountSchema>;

export const MemberChangePasswordSchema = z.object({ currentPassword: z.string().min(1).max(128), newPassword: PasswordSchema }).strict();
export type MemberChangePasswordInput = z.infer<typeof MemberChangePasswordSchema>;

/** O que o aluno fez da última vez em cada exercício da ficha, e a maior carga até hoje. */
export const MemberExerciseHistorySchema = z.object({
  exerciseId: EntityIdSchema,
  lastPerformedAt: IsoDateTimeSchema,
  lastSets: z.array(z.object({ setNumber: z.number().int(), reps: z.number().int(), loadKg: z.number().nullable() })),
  bestLoadKg: z.number().nullable(),
});
export type MemberExerciseHistory = z.infer<typeof MemberExerciseHistorySchema>;

/** Entrada de hoje (recepção ou catraca) e se a academia exige ela para o aluno registrar o treino. */
export const MemberCheckInStatusSchema = z.object({
  requiredForWorkout: z.boolean(),
  checkedInAt: IsoDateTimeSchema.nullable(),
});
export type MemberCheckInStatus = z.infer<typeof MemberCheckInStatusSchema>;

export const MemberTodaySchema = z.object({
  today: IsoDateSchema,
  plan: WorkoutPlanSchema.nullable(),
  /** Exercícios da ficha com a mídia (animação no lugar do GIF). */
  exercises: z.array(ExerciseSchema),
  /** Treino sugerido: o dia seguinte ao último feito (A → B → C → A). */
  suggestedDayId: EntityIdSchema.nullable(),
  lastSession: WorkoutSessionSchema.nullable(),
  sessionsThisWeek: z.number().int(),
  weeklyTarget: z.number().int().nullable(),
  /** Dias desta semana (segunda a domingo) com treino registrado. */
  trainedDates: z.array(IsoDateSchema),
  checkIn: MemberCheckInStatusSchema,
  history: z.array(MemberExerciseHistorySchema),
  /** Próxima aula reservada. */
  nextClass: MemberClassSchema.nullable(),
  /** Pagamentos que pedem atenção: os vencidos ou, sem nenhum, os que vencem em até 3 dias. */
  dueCharge: z.object({ count: z.number().int(), totalCents: z.number().int(), dueDate: IsoDateSchema, overdue: z.boolean() }).nullable(),
  wods: z.array(WodListItemSchema.extend({ myScore: z.string().nullable() })),
  /** Contrato esperando o aceite do aluno; `required` = sem ele a entrada é barrada. */
  contractPending: z.object({ required: z.boolean() }).nullable(),
  /** Atestado que pede algo do aluno (faltando, recusado, vencido ou perto de vencer). */
  certificateNotice: z.object({ situation: CertificateSituationSchema, validUntil: IsoDateSchema.nullable() }).nullable(),
});
export type MemberToday = z.infer<typeof MemberTodaySchema>;

export const MemberLatestAssessmentSchema = z.object({
  assessedOn: IsoDateSchema,
  weightKg: z.number().nullable(),
  bodyFatPercent: z.number().nullable(),
  bmi: z.number().nullable(),
  leanMassKg: z.number().nullable(),
}).nullable();

export const MemberAppProgressSchema = z.object({
  progress: MemberProgressSchema,
  assessment: MemberLatestAssessmentSchema,
  previousAssessment: MemberLatestAssessmentSchema,
  wods: MemberWodHistorySchema.nullable(),
  /** Manequim: aparência escolhida e as avaliações (mais antiga primeiro). */
  body: MemberBodySchema,
});
export type MemberAppProgress = z.infer<typeof MemberAppProgressSchema>;

/** WOD visto pelo aluno: ranking com nome curto ("Ana C.") dos outros alunos. */
export const MemberWodSchema = WodDetailSchema.extend({
  canSubmit: z.boolean(),
  myResultId: EntityIdSchema.nullable(),
});
export type MemberWod = z.infer<typeof MemberWodSchema>;

export const CheckinCodeSchema = z.object({ code: z.string(), expiresAt: IsoDateTimeSchema });
export type CheckinCode = z.infer<typeof CheckinCodeSchema>;

/** Recepção: lê o QR do app. */
export const ResolveCheckinCodeSchema = z.object({ code: z.string().min(10).max(300) }).strict();
export const ResolvedCheckinCodeSchema = z.object({ memberId: EntityIdSchema, fullName: z.string(), socialName: z.string().nullable() });
export type ResolvedCheckinCode = z.infer<typeof ResolvedCheckinCodeSchema>;

/** "Ana Carolina Souza" → "Ana S." (ranking visto por outros alunos). */
export function shortName(fullName: string): string {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length <= 1) return parts[0] ?? '';
  return `${parts[0]} ${parts[parts.length - 1]!.charAt(0).toUpperCase()}.`;
}
