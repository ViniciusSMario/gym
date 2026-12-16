/**
 * App do aluno (Fase 7): acesso por convite, login próprio (separado da equipe), treino do dia,
 * WOD, evolução e QR de check-in.
 */
import { z } from 'zod';
import { EntityIdSchema, IsoDateSchema, IsoDateTimeSchema } from './common';
import { MemberWodHistorySchema, WodDetailSchema, WodListItemSchema } from './crossfit';
import { ExerciseSchema } from './exercises';
import { MemberProgressSchema } from './progress';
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
});
export type MemberProfile = z.infer<typeof MemberProfileSchema>;

export const MemberAuthResponseSchema = z.object({
  accessToken: z.string(),
  accessTokenExpiresAt: IsoDateTimeSchema,
  profile: MemberProfileSchema,
});
export type MemberAuthResponse = z.infer<typeof MemberAuthResponseSchema>;

// --- Aluno: telas -----------------------------------------------------------------------------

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
  wods: z.array(WodListItemSchema.extend({ myScore: z.string().nullable() })),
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
