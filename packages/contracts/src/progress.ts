/**
 * Ficha e evolução do aluno (Fase 5): objetivo de treino, metas com prazo, frequência,
 * recordes pessoais e evolução de carga.
 */
import { z } from 'zod';
import { BodySiteSchema } from './assessments';
import { EntityIdSchema, IsoDateSchema, IsoDateTimeSchema } from './common';
import { WorkoutGoalSchema } from './workouts';

export const GOAL_TYPES = ['WEIGHT', 'BODY_FAT', 'MEASUREMENT', 'LIFT', 'CUSTOM'] as const;
export const GoalTypeSchema = z.enum(GOAL_TYPES);
export type GoalType = z.infer<typeof GoalTypeSchema>;
export const GOAL_STATUSES = ['ACTIVE', 'ACHIEVED', 'CANCELED'] as const;
export const GoalStatusSchema = z.enum(GOAL_STATUSES);
export type GoalStatus = z.infer<typeof GoalStatusSchema>;
export const GoalDirectionSchema = z.enum(['UP', 'DOWN']);
export type GoalDirection = z.infer<typeof GoalDirectionSchema>;

/** Unidade de cada tipo de meta (CUSTOM não tem número). */
export const GOAL_UNITS: Record<GoalType, 'kg' | '%' | 'cm' | null> = {
  WEIGHT: 'kg', BODY_FAT: '%', MEASUREMENT: 'cm', LIFT: 'kg', CUSTOM: null,
};

const optionalText = (max: number) => z.string().trim().max(max).nullable().optional().transform((v) => (v ? v : null));
const twoDecimals = (v: number) => Math.abs(Math.round(v * 100) - v * 100) < 1e-6;

// --- Objetivo de treino -----------------------------------------------------------------------

export const SaveTrainingProfileSchema = z.object({
  goal: WorkoutGoalSchema.nullable(),
  /** Treinos por semana combinados com o aluno. */
  weeklyTarget: z.number().int().min(1).max(7).nullable(),
  notes: optionalText(1000),
}).strict();
export type SaveTrainingProfileInput = z.input<typeof SaveTrainingProfileSchema>;

export const TrainingProfileSchema = z.object({
  goal: WorkoutGoalSchema.nullable(),
  weeklyTarget: z.number().int().nullable(),
  notes: z.string().nullable(),
  updatedAt: IsoDateTimeSchema.nullable(),
});
export type TrainingProfile = z.infer<typeof TrainingProfileSchema>;

// --- Metas ------------------------------------------------------------------------------------

const targetField = z.number().positive().max(1000).refine(twoDecimals, { message: 'Use no máximo 2 casas decimais.' });

export const CreateGoalSchema = z.object({
  memberId: EntityIdSchema,
  type: GoalTypeSchema,
  /** Obrigatório na meta livre; nas outras é opcional (o sistema monta um título). */
  title: optionalText(120),
  site: BodySiteSchema.nullable().optional().transform((v) => v ?? null),
  exerciseId: EntityIdSchema.nullable().optional().transform((v) => v ?? null),
  targetValue: targetField.nullable().optional().transform((v) => v ?? null),
  deadline: IsoDateSchema.nullable().optional().transform((v) => v ?? null),
  notes: optionalText(1000),
}).strict().superRefine((goal, ctx) => {
  const issue = (path: string, message: string) => ctx.addIssue({ code: z.ZodIssueCode.custom, path: [path], message });
  if (goal.type === 'CUSTOM') {
    if (!goal.title) issue('title', 'Descreva a meta.');
  } else if (goal.targetValue === null) issue('targetValue', 'Informe o valor da meta.');
  if (goal.type === 'MEASUREMENT' ? !goal.site : goal.site) issue('site', 'Escolha a medida só em meta de perímetro.');
  if (goal.type === 'LIFT' ? !goal.exerciseId : goal.exerciseId) issue('exerciseId', 'Escolha o exercício só em meta de carga.');
  if (goal.type === 'BODY_FAT' && goal.targetValue !== null && goal.targetValue > 70) issue('targetValue', 'Percentual entre 2 e 70.');
});
export type CreateGoalInput = z.input<typeof CreateGoalSchema>;

/** Na edição, campo ausente = não mexe; null ou texto vazio = limpa. */
const patchText = (max: number) => z.string().trim().max(max).nullable().optional().transform((v) => (v === undefined ? undefined : v || null));

export const UpdateGoalSchema = z.object({
  status: GoalStatusSchema.optional(),
  title: patchText(120),
  targetValue: targetField.optional(),
  deadline: IsoDateSchema.nullable().optional(),
  notes: patchText(1000),
}).strict().refine((v) => Object.keys(v).length > 0, { message: 'Nada para alterar.' });
export type UpdateGoalInput = z.input<typeof UpdateGoalSchema>;

export const GoalSchema = z.object({
  id: EntityIdSchema,
  memberId: EntityIdSchema,
  type: GoalTypeSchema,
  /** Título digitado; null = a tela monta pelo tipo, medida e valor. */
  title: z.string().nullable(),
  site: BodySiteSchema.nullable(),
  exerciseId: EntityIdSchema.nullable(),
  exerciseName: z.string().nullable(),
  unit: z.enum(['kg', '%', 'cm']).nullable(),
  direction: GoalDirectionSchema.nullable(),
  /** Valor quando a meta foi criada (null se ainda não havia medida). */
  startValue: z.number().nullable(),
  targetValue: z.number().nullable(),
  /** Valor atual (última avaliação ou maior carga). null se não houver dado ou sem permissão. */
  currentValue: z.number().nullable(),
  progressPercent: z.number().min(0).max(100).nullable(),
  reached: z.boolean(),
  deadline: IsoDateSchema.nullable(),
  /** Dias até o prazo (negativo = atrasada), no fuso da academia. */
  daysLeft: z.number().int().nullable(),
  status: GoalStatusSchema,
  achievedAt: IsoDateTimeSchema.nullable(),
  notes: z.string().nullable(),
  createdByName: z.string().nullable(),
  createdAt: IsoDateTimeSchema,
});
export type Goal = z.infer<typeof GoalSchema>;

// --- Evolução ---------------------------------------------------------------------------------

export const ProgressQuerySchema = z.object({
  weeks: z.coerce.number().int().min(4).max(52).default(12),
});

export const FrequencyWeekSchema = z.object({
  /** Segunda-feira da semana, no fuso da academia. */
  weekStart: IsoDateSchema,
  sessions: z.number().int(),
  checkIns: z.number().int(),
});

export const PersonalRecordSchema = z.object({
  exerciseId: EntityIdSchema,
  exerciseName: z.string(),
  bestLoadKg: z.number().nullable(),
  bestLoadReps: z.number().int().nullable(),
  bestLoadOn: IsoDateSchema.nullable(),
  /** 1RM estimado (Epley) da melhor série com até 12 repetições. */
  best1RmKg: z.number().nullable(),
  best1RmOn: IsoDateSchema.nullable(),
  maxReps: z.number().int(),
  sessions: z.number().int(),
});
export type PersonalRecord = z.infer<typeof PersonalRecordSchema>;

export const LoadSeriesSchema = z.object({
  exerciseId: EntityIdSchema,
  exerciseName: z.string(),
  points: z.array(z.object({ date: IsoDateSchema, maxLoadKg: z.number().nullable(), est1RmKg: z.number().nullable(), maxReps: z.number().int() })),
});
export type LoadSeries = z.infer<typeof LoadSeriesSchema>;

export const MemberProgressSchema = z.object({
  memberId: EntityIdSchema,
  timezone: z.string(),
  profile: TrainingProfileSchema,
  /** Treino = ficha registrada pelo professor ou resultado de WOD (CrossFit). */
  frequency: z.object({
    weeks: z.array(FrequencyWeekSchema),
    sessionsLast30: z.number().int(),
    checkInsLast30: z.number().int(),
    /** Média de treinos registrados nas últimas 4 semanas completas. */
    averagePerWeek: z.number(),
    /** Semanas seguidas cumprindo a meta semanal (null sem meta). */
    weeksOnTarget: z.number().int().nullable(),
    lastSessionAt: IsoDateTimeSchema.nullable(),
    lastCheckInAt: IsoDateTimeSchema.nullable(),
  }),
  records: z.array(PersonalRecordSchema),
  loads: z.array(LoadSeriesSchema),
  goals: z.array(GoalSchema),
});
export type MemberProgress = z.infer<typeof MemberProgressSchema>;
