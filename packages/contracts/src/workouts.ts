import { z } from 'zod';
import { EntityIdSchema, IsoDateSchema, IsoDateTimeSchema, PaginatedMetaSchema } from './common';
import { ExerciseCategorySchema, ExerciseSourceSchema } from './exercises';

/**
 * Fase 3 — Montagem de treino.
 * Ficha (WorkoutPlan) com dias A/B/C e exercícios prescritos. Ficha sem aluno = modelo reutilizável.
 * O treino feito (WorkoutSession) guarda cargas e repetições reais por série, com cópia dos nomes.
 */
export const WORKOUT_GOALS = ['HYPERTROPHY', 'WEIGHT_LOSS', 'STRENGTH', 'CONDITIONING', 'CROSSFIT', 'MOBILITY', 'HEALTH'] as const;
export const WorkoutGoalSchema = z.enum(WORKOUT_GOALS);
export type WorkoutGoal = z.infer<typeof WorkoutGoalSchema>;

export const WORKOUT_LEVELS = ['BEGINNER', 'INTERMEDIATE', 'ADVANCED'] as const;
export const WorkoutLevelSchema = z.enum(WORKOUT_LEVELS);
export type WorkoutLevel = z.infer<typeof WorkoutLevelSchema>;

export const WORKOUT_METHODS = ['NORMAL', 'BISET', 'TRISET', 'DROP_SET', 'REST_PAUSE', 'PYRAMID', 'CIRCUIT', 'ISOMETRY'] as const;
export const WorkoutMethodSchema = z.enum(WORKOUT_METHODS);
export type WorkoutMethod = z.infer<typeof WorkoutMethodSchema>;

export const WorkoutPlanStatusSchema = z.enum(['ACTIVE', 'ARCHIVED']);
export type WorkoutPlanStatus = z.infer<typeof WorkoutPlanStatusSchema>;

export const WORKOUT_LIMITS = { days: 7, itemsPerDay: 30, sets: 20, setsPerSession: 300 } as const;

/** Carga em kg com até 2 casas (anilha de 1,25 kg); o servidor guarda em gramas. */
const loadKgField = z.number().min(0).max(1000).refine((v) => Math.abs(Math.round(v * 100) - v * 100) < 1e-6, {
  message: 'Use no máximo 2 casas decimais.',
});
const optionalText = (max: number) => z.string().trim().max(max).nullable().optional()
  .transform((v) => (v ? v : null));

export const WorkoutItemInputSchema = z.object({
  exerciseId: EntityIdSchema,
  sets: z.number().int().min(1).max(WORKOUT_LIMITS.sets),
  /** Texto curto: "10", "8-12", "até a falha", "30 s". */
  reps: z.string().trim().min(1).max(20),
  loadKg: loadKgField.nullable().optional().transform((v) => v ?? null),
  restSeconds: z.number().int().min(0).max(900).nullable().optional().transform((v) => v ?? null),
  method: WorkoutMethodSchema.default('NORMAL'),
  /** Cadência, ex.: "3-1-1". */
  tempo: optionalText(20),
  notes: optionalText(500),
}).strict();
export type WorkoutItemInput = z.input<typeof WorkoutItemInputSchema>;

export const WorkoutDayInputSchema = z.object({
  label: z.string().trim().regex(/^[A-Z]$/, 'Use uma letra de A a Z.'),
  name: optionalText(80),
  notes: optionalText(500),
  items: z.array(WorkoutItemInputSchema).min(1, 'Adicione pelo menos um exercício.').max(WORKOUT_LIMITS.itemsPerDay),
}).strict();
export type WorkoutDayInput = z.input<typeof WorkoutDayInputSchema>;

const planFields = {
  name: z.string().trim().min(2).max(120),
  goal: WorkoutGoalSchema,
  level: WorkoutLevelSchema,
  notes: optionalText(2000),
  startsOn: IsoDateSchema.nullable().optional().transform((v) => v ?? null),
  endsOn: IsoDateSchema.nullable().optional().transform((v) => v ?? null),
  days: z.array(WorkoutDayInputSchema).min(1).max(WORKOUT_LIMITS.days),
  /** Só para modelo: compartilhar com a academia. Ausente = professor guarda para si; dono/gestor compartilha. */
  shared: z.boolean().optional(),
};

const checkPlan = (plan: { days: Array<{ label: string }>; startsOn: string | null; endsOn: string | null }, ctx: z.RefinementCtx) => {
  const labels = plan.days.map((d) => d.label);
  if (new Set(labels).size !== labels.length) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['days'], message: 'Cada dia precisa de uma letra diferente.' });
  }
  if (plan.startsOn && plan.endsOn && plan.endsOn < plan.startsOn) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['endsOn'], message: 'O fim não pode ser antes do início.' });
  }
};

/** Ficha inteira: o servidor substitui dias e exercícios a cada salvamento. */
export const SaveWorkoutPlanSchema = z.object(planFields).strict().superRefine(checkPlan);
export type SaveWorkoutPlanInput = z.input<typeof SaveWorkoutPlanSchema>;

/** memberId ausente/nulo = modelo reutilizável. */
export const CreateWorkoutPlanSchema = z.object({ ...planFields, memberId: EntityIdSchema.nullable().optional() })
  .strict().superRefine(checkPlan);
export type CreateWorkoutPlanInput = z.input<typeof CreateWorkoutPlanSchema>;

/** Copia uma ficha (normalmente um modelo) para o aluno; a ficha ativa anterior dele é arquivada. */
export const PrescribeWorkoutSchema = z.object({
  memberId: EntityIdSchema,
  startsOn: IsoDateSchema.nullable().optional(),
  endsOn: IsoDateSchema.nullable().optional(),
}).strict();
export type PrescribeWorkoutInput = z.infer<typeof PrescribeWorkoutSchema>;

/** Copia a ficha de um aluno para virar modelo. */
export const SaveAsTemplateSchema = z.object({ name: z.string().trim().min(2).max(120).optional() }).strict();
export type SaveAsTemplateInput = z.infer<typeof SaveAsTemplateSchema>;

export const UpdateWorkoutPlanStatusSchema = z.object({ status: WorkoutPlanStatusSchema }).strict();

export const WorkoutExerciseRefSchema = z.object({
  id: EntityIdSchema,
  name: z.string(),
  category: ExerciseCategorySchema,
  source: ExerciseSourceSchema,
  /** Primeira imagem (catálogo: /exercicios/...; da academia: URL assinada da API) ou nula. */
  thumbUrl: z.string().nullable(),
  hasVideo: z.boolean(),
});
export type WorkoutExerciseRef = z.infer<typeof WorkoutExerciseRefSchema>;

export const WorkoutItemSchema = z.object({
  id: EntityIdSchema,
  position: z.number().int().nonnegative(),
  exercise: WorkoutExerciseRefSchema,
  sets: z.number().int(),
  reps: z.string(),
  loadKg: z.number().nullable(),
  restSeconds: z.number().int().nullable(),
  method: WorkoutMethodSchema,
  tempo: z.string().nullable(),
  notes: z.string().nullable(),
});
export type WorkoutItem = z.infer<typeof WorkoutItemSchema>;

export const WorkoutDaySchema = z.object({
  id: EntityIdSchema,
  label: z.string(),
  name: z.string().nullable(),
  notes: z.string().nullable(),
  position: z.number().int().nonnegative(),
  items: z.array(WorkoutItemSchema),
});
export type WorkoutDay = z.infer<typeof WorkoutDaySchema>;

const planBase = {
  id: EntityIdSchema,
  memberId: EntityIdSchema.nullable(),
  memberName: z.string().nullable(),
  isTemplate: z.boolean(),
  sourcePlanId: EntityIdSchema.nullable(),
  name: z.string(),
  goal: WorkoutGoalSchema,
  level: WorkoutLevelSchema,
  status: WorkoutPlanStatusSchema,
  notes: z.string().nullable(),
  startsOn: IsoDateSchema.nullable(),
  endsOn: IsoDateSchema.nullable(),
  createdByName: z.string().nullable(),
  /** Modelo da academia (todos usam) ou só de quem criou. */
  shared: z.boolean(),
  /** Quem está vendo criou esta ficha/modelo. */
  createdByMe: z.boolean(),
  /** Quem está vendo pode mudar/arquivar/excluir (modelo: autor, dono ou gestor). */
  canEdit: z.boolean(),
  createdAt: IsoDateTimeSchema,
  updatedAt: IsoDateTimeSchema,
};

export const WorkoutPlanSchema = z.object({ ...planBase, days: z.array(WorkoutDaySchema) });
export type WorkoutPlan = z.infer<typeof WorkoutPlanSchema>;

export const WorkoutPlanSummarySchema = z.object({
  ...planBase,
  dayLabels: z.array(z.string()),
  exerciseCount: z.number().int().nonnegative(),
  lastSessionAt: IsoDateTimeSchema.nullable(),
});
export type WorkoutPlanSummary = z.infer<typeof WorkoutPlanSummarySchema>;

export const WorkoutPlanListQuerySchema = z.object({
  scope: z.enum(['templates', 'members']).default('templates'),
  /** mine = criados por mim; all = da academia (modelos compartilhados) ou todas as fichas. */
  owner: z.enum(['mine', 'all']).default('all'),
  memberId: EntityIdSchema.optional(),
  status: WorkoutPlanStatusSchema.optional(),
  q: z.string().trim().max(80).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
}).strict();
export type WorkoutPlanListQuery = z.input<typeof WorkoutPlanListQuerySchema>;

export const WorkoutPlanListResponseSchema = z.object({ items: z.array(WorkoutPlanSummarySchema), meta: PaginatedMetaSchema });
export type WorkoutPlanListResponse = z.infer<typeof WorkoutPlanListResponseSchema>;

// --- Treino feito -----------------------------------------------------------------------------

export const LogWorkoutSetSchema = z.object({
  itemId: EntityIdSchema,
  setNumber: z.number().int().min(1).max(WORKOUT_LIMITS.sets),
  reps: z.number().int().min(0).max(500),
  loadKg: loadKgField.nullable().optional().transform((v) => v ?? null),
}).strict();

export const LogWorkoutSessionSchema = z.object({
  planId: EntityIdSchema,
  dayId: EntityIdSchema,
  /** Quando foi feito; padrão: agora. Não aceita data futura. */
  performedAt: IsoDateTimeSchema.optional(),
  perceivedEffort: z.number().int().min(1).max(10).nullable().optional().transform((v) => v ?? null),
  notes: optionalText(1000),
  sets: z.array(LogWorkoutSetSchema).min(1).max(WORKOUT_LIMITS.setsPerSession),
}).strict().superRefine((session, ctx) => {
  const keys = session.sets.map((s) => `${s.itemId}#${s.setNumber}`);
  if (new Set(keys).size !== keys.length) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['sets'], message: 'Série repetida no mesmo exercício.' });
  }
});
export type LogWorkoutSessionInput = z.input<typeof LogWorkoutSessionSchema>;

export const WorkoutSetLogSchema = z.object({
  itemId: EntityIdSchema.nullable(),
  exerciseId: EntityIdSchema,
  exerciseName: z.string(),
  setNumber: z.number().int(),
  reps: z.number().int(),
  loadKg: z.number().nullable(),
});
export type WorkoutSetLog = z.infer<typeof WorkoutSetLogSchema>;

export const WorkoutSessionSchema = z.object({
  id: EntityIdSchema,
  memberId: EntityIdSchema,
  planId: EntityIdSchema.nullable(),
  planName: z.string(),
  dayId: EntityIdSchema.nullable(),
  dayLabel: z.string(),
  dayName: z.string().nullable(),
  performedAt: IsoDateTimeSchema,
  perceivedEffort: z.number().int().nullable(),
  notes: z.string().nullable(),
  recordedByName: z.string().nullable(),
  /** Registrado pelo próprio aluno no app. */
  selfRecorded: z.boolean(),
  /** Soma de repetições × carga (kg) das séries com carga. */
  volumeKg: z.number(),
  sets: z.array(WorkoutSetLogSchema),
  createdAt: IsoDateTimeSchema,
});
export type WorkoutSession = z.infer<typeof WorkoutSessionSchema>;

export const WorkoutSessionListQuerySchema = z.object({
  memberId: EntityIdSchema,
  limit: z.coerce.number().int().min(1).max(100).default(20),
}).strict();
export const WorkoutSessionListResponseSchema = z.object({ items: z.array(WorkoutSessionSchema) });
export type WorkoutSessionListResponse = z.infer<typeof WorkoutSessionListResponseSchema>;
