import { z } from 'zod';
import { EntityIdSchema, IsoDateTimeSchema, PaginatedMetaSchema } from './common';

/**
 * Fase 2 — Biblioteca de exercícios.
 * CATALOG: exercícios prontos (wger, licença livre), iguais para toda instalação e só leitura.
 * CUSTOM: exercícios cadastrados pelo professor da academia, com imagem, GIF ou vídeo próprios.
 */
export const EXERCISE_CATEGORIES = ['CHEST', 'BACK', 'SHOULDERS', 'ARMS', 'LEGS', 'CALVES', 'ABS', 'CARDIO', 'MOBILITY'] as const;
export const ExerciseCategorySchema = z.enum(EXERCISE_CATEGORIES);
export type ExerciseCategory = z.infer<typeof ExerciseCategorySchema>;

export const MUSCLES = [
  'PECTORALS', 'ANTERIOR_DELTOID', 'LATERAL_DELTOID', 'POSTERIOR_DELTOID', 'BICEPS', 'BRACHIALIS', 'TRICEPS',
  'FOREARMS', 'TRAPEZIUS', 'LATS', 'LOWER_BACK', 'SERRATUS', 'RECTUS_ABDOMINIS', 'OBLIQUES', 'GLUTES',
  'QUADRICEPS', 'HAMSTRINGS', 'ADDUCTORS', 'ABDUCTORS', 'GASTROCNEMIUS', 'SOLEUS',
] as const;
export const MuscleSchema = z.enum(MUSCLES);
export type Muscle = z.infer<typeof MuscleSchema>;

export const EQUIPMENT = [
  'BODYWEIGHT', 'BARBELL', 'EZ_BAR', 'DUMBBELL', 'KETTLEBELL', 'CABLE', 'MACHINE', 'SMITH', 'BENCH', 'INCLINE_BENCH',
  'PULL_UP_BAR', 'RESISTANCE_BAND', 'TRX', 'MEDICINE_BALL', 'SWISS_BALL', 'MAT', 'FOAM_ROLLER', 'BOX', 'PLATE',
  'CARDIO_MACHINE',
] as const;
export const EquipmentSchema = z.enum(EQUIPMENT);
export type Equipment = z.infer<typeof EquipmentSchema>;

export const ExerciseSourceSchema = z.enum(['CATALOG', 'CUSTOM']);
export type ExerciseSource = z.infer<typeof ExerciseSourceSchema>;
export const ExerciseMediaKindSchema = z.enum(['IMAGE', 'VIDEO']);
export type ExerciseMediaKind = z.infer<typeof ExerciseMediaKindSchema>;

/** Arquivos aceitos no envio do professor (o servidor confere a assinatura do arquivo, não só o tipo). */
export const EXERCISE_MEDIA_TYPES = {
  'image/jpeg': 'IMAGE',
  'image/png': 'IMAGE',
  'image/webp': 'IMAGE',
  'image/gif': 'IMAGE',
  'video/mp4': 'VIDEO',
  'video/webm': 'VIDEO',
} as const satisfies Record<string, ExerciseMediaKind>;
export type ExerciseMediaMimeType = keyof typeof EXERCISE_MEDIA_TYPES;
export const EXERCISE_MEDIA_MAX_BYTES = { IMAGE: 8 * 1024 * 1024, VIDEO: 40 * 1024 * 1024 } as const;
export const EXERCISE_MEDIA_MAX_PER_EXERCISE = 4;

export const ExerciseCreditSchema = z.object({
  source: z.string().max(80),
  sourceUrl: z.string().url().max(2048).nullable(),
  license: z.string().max(40),
  authors: z.array(z.string().max(200)).max(20),
});
export type ExerciseCredit = z.infer<typeof ExerciseCreditSchema>;

export const ExerciseMediaSchema = z.object({
  id: EntityIdSchema,
  kind: ExerciseMediaKindSchema,
  mimeType: z.string().max(80),
  /** Catálogo: caminho público do painel (/exercicios/...). Do professor: URL assinada e temporária da API. */
  url: z.string().max(4096),
  sizeBytes: z.number().int().nonnegative(),
  position: z.number().int().nonnegative(),
  credit: ExerciseCreditSchema.nullable(),
});
export type ExerciseMedia = z.infer<typeof ExerciseMediaSchema>;

const nameField = z.string().trim().min(2).max(120);
const instructionsField = z.string().trim().max(4000);
const uniqueList = <T extends z.ZodTypeAny>(item: T, max: number) =>
  z.array(item).max(max).refine((list) => new Set(list).size === list.length, { message: 'Itens repetidos.' });

export const ExerciseSchema = z.object({
  id: EntityIdSchema,
  source: ExerciseSourceSchema,
  name: z.string().min(1).max(120),
  nameEn: z.string().max(200).nullable(),
  category: ExerciseCategorySchema,
  primaryMuscles: z.array(MuscleSchema),
  secondaryMuscles: z.array(MuscleSchema),
  equipment: z.array(EquipmentSchema),
  instructions: z.string().nullable(),
  credit: ExerciseCreditSchema.nullable(),
  media: z.array(ExerciseMediaSchema),
  isActive: z.boolean(),
  createdByUserId: EntityIdSchema.nullable(),
  createdAt: IsoDateTimeSchema,
  updatedAt: IsoDateTimeSchema,
});
export type Exercise = z.infer<typeof ExerciseSchema>;

export const CreateExerciseSchema = z.object({
  name: nameField,
  category: ExerciseCategorySchema,
  primaryMuscles: uniqueList(MuscleSchema, MUSCLES.length).default([]),
  secondaryMuscles: uniqueList(MuscleSchema, MUSCLES.length).default([]),
  equipment: uniqueList(EquipmentSchema, EQUIPMENT.length).default([]),
  instructions: instructionsField.nullable().optional(),
}).strict();
export type CreateExerciseInput = z.input<typeof CreateExerciseSchema>;

export const UpdateExerciseSchema = z.object({
  name: nameField.optional(),
  category: ExerciseCategorySchema.optional(),
  primaryMuscles: uniqueList(MuscleSchema, MUSCLES.length).optional(),
  secondaryMuscles: uniqueList(MuscleSchema, MUSCLES.length).optional(),
  equipment: uniqueList(EquipmentSchema, EQUIPMENT.length).optional(),
  instructions: instructionsField.nullable().optional(),
  isActive: z.boolean().optional(),
}).strict().refine((body) => Object.keys(body).length > 0, { message: 'Nada para alterar.' });
export type UpdateExerciseInput = z.infer<typeof UpdateExerciseSchema>;

const csv = <T extends z.ZodTypeAny>(item: T) => z.preprocess(
  (value) => (typeof value === 'string' && value.length > 0 ? value.split(',') : undefined),
  z.array(item).max(30).optional(),
);

export const ExerciseListQuerySchema = z.object({
  q: z.string().trim().max(80).optional(),
  category: ExerciseCategorySchema.optional(),
  muscle: MuscleSchema.optional(),
  equipment: csv(EquipmentSchema),
  source: ExerciseSourceSchema.optional(),
  includeInactive: z.enum(['true', 'false']).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(24),
}).strict();
export type ExerciseListQuery = z.input<typeof ExerciseListQuerySchema>;

export const ExerciseListResponseSchema = z.object({
  items: z.array(ExerciseSchema),
  meta: PaginatedMetaSchema,
});
export type ExerciseListResponse = z.infer<typeof ExerciseListResponseSchema>;
