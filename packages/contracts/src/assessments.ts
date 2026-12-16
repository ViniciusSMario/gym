/**
 * Avaliação física (Fase 4): anamnese, dados vitais, dobras cutâneas, perímetros por região
 * (lado direito e esquerdo separados) e fotos. As contas de composição corporal ficam aqui para
 * a API e a tela usarem a mesma fórmula.
 */
import { z } from 'zod';
import { EntityIdSchema, IsoDateSchema, IsoDateTimeSchema } from './common';

export const ASSESSMENT_SEXES = ['FEMALE', 'MALE'] as const;
export const AssessmentSexSchema = z.enum(ASSESSMENT_SEXES);
export type AssessmentSex = z.infer<typeof AssessmentSexSchema>;

/** Protocolo de % de gordura. BIOIMPEDANCE = valor digitado da balança. */
export const BODY_FAT_PROTOCOLS = ['NONE', 'POLLOCK_3', 'POLLOCK_7', 'BIOIMPEDANCE'] as const;
export const BodyFatProtocolSchema = z.enum(BODY_FAT_PROTOCOLS);
export type BodyFatProtocol = z.infer<typeof BodyFatProtocolSchema>;

export const SKINFOLD_SITES = ['CHEST', 'MIDAXILLARY', 'TRICEPS', 'SUBSCAPULAR', 'ABDOMINAL', 'SUPRAILIAC', 'THIGH'] as const;
export const SkinfoldSiteSchema = z.enum(SKINFOLD_SITES);
export type SkinfoldSite = z.infer<typeof SkinfoldSiteSchema>;

/** Dobras exigidas por protocolo (Jackson & Pollock). */
export const PROTOCOL_SKINFOLDS: Record<Exclude<BodyFatProtocol, 'NONE' | 'BIOIMPEDANCE'>, Record<AssessmentSex, readonly SkinfoldSite[]>> = {
  POLLOCK_3: { MALE: ['CHEST', 'ABDOMINAL', 'THIGH'], FEMALE: ['TRICEPS', 'SUPRAILIAC', 'THIGH'] },
  POLLOCK_7: { MALE: SKINFOLD_SITES, FEMALE: SKINFOLD_SITES },
};

/** Regiões do manequim. Cada uma tem um ou mais pontos de medida. */
export const BODY_REGIONS = [
  'NECK', 'SHOULDERS', 'CHEST', 'WAIST', 'ABDOMEN', 'HIPS',
  'UPPER_ARM_RIGHT', 'UPPER_ARM_LEFT', 'FOREARM_RIGHT', 'FOREARM_LEFT',
  'THIGH_RIGHT', 'THIGH_LEFT', 'CALF_RIGHT', 'CALF_LEFT',
] as const;
export const BodyRegionSchema = z.enum(BODY_REGIONS);
export type BodyRegion = z.infer<typeof BodyRegionSchema>;

/** Pontos de medida (perímetros). Direito e esquerdo são do aluno, não de quem olha. */
export const BODY_SITES = [
  'NECK', 'SHOULDERS', 'CHEST', 'WAIST', 'ABDOMEN', 'HIPS',
  'ARM_RELAXED_RIGHT', 'ARM_RELAXED_LEFT', 'ARM_FLEXED_RIGHT', 'ARM_FLEXED_LEFT',
  'FOREARM_RIGHT', 'FOREARM_LEFT', 'THIGH_RIGHT', 'THIGH_LEFT', 'CALF_RIGHT', 'CALF_LEFT',
] as const;
export const BodySiteSchema = z.enum(BODY_SITES);
export type BodySite = z.infer<typeof BodySiteSchema>;

export const SITE_REGION: Record<BodySite, BodyRegion> = {
  NECK: 'NECK', SHOULDERS: 'SHOULDERS', CHEST: 'CHEST', WAIST: 'WAIST', ABDOMEN: 'ABDOMEN', HIPS: 'HIPS',
  ARM_RELAXED_RIGHT: 'UPPER_ARM_RIGHT', ARM_FLEXED_RIGHT: 'UPPER_ARM_RIGHT',
  ARM_RELAXED_LEFT: 'UPPER_ARM_LEFT', ARM_FLEXED_LEFT: 'UPPER_ARM_LEFT',
  FOREARM_RIGHT: 'FOREARM_RIGHT', FOREARM_LEFT: 'FOREARM_LEFT',
  THIGH_RIGHT: 'THIGH_RIGHT', THIGH_LEFT: 'THIGH_LEFT', CALF_RIGHT: 'CALF_RIGHT', CALF_LEFT: 'CALF_LEFT',
};
export const REGION_SITES = Object.fromEntries(
  BODY_REGIONS.map((region) => [region, BODY_SITES.filter((site) => SITE_REGION[site] === region)]),
) as unknown as Record<BodyRegion, readonly BodySite[]>;

export const PHOTO_POSES = ['FRONT', 'SIDE', 'BACK'] as const;
export const PhotoPoseSchema = z.enum(PHOTO_POSES);
export type PhotoPose = z.infer<typeof PhotoPoseSchema>;
export const ASSESSMENT_PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export const ASSESSMENT_PHOTO_MAX_BYTES = 8 * 1024 * 1024;

/** PAR-Q: 7 perguntas de prontidão para atividade física (sim/não). */
export const PARQ_QUESTIONS = 7;

// --- Entrada ----------------------------------------------------------------------------------

const decimal = (places: number) => (v: number) => Math.abs(Math.round(v * 10 ** places) - v * 10 ** places) < 1e-6;
const optionalText = (max: number) => z.string().trim().max(max).nullable().optional().transform((v) => (v ? v : null));
const optionalNumber = <T extends z.ZodTypeAny>(schema: T) => schema.nullable().optional().transform((v) => v ?? null);

/** Perímetro em cm, 1 casa. */
const cmField = z.number().min(5).max(300).refine(decimal(1), { message: 'Use no máximo 1 casa decimal.' });
/** Dobra em mm, 1 casa. */
const mmField = z.number().min(1).max(80).refine(decimal(1), { message: 'Use no máximo 1 casa decimal.' });

export const AnamnesisSchema = z.object({
  parq: z.array(z.boolean()).length(PARQ_QUESTIONS).nullable().optional().transform((v) => v ?? null),
  goals: optionalText(500),
  injuries: optionalText(1000),
  diseases: optionalText(1000),
  medications: optionalText(1000),
  surgeries: optionalText(1000),
  activityLevel: z.enum(['SEDENTARY', 'LIGHT', 'MODERATE', 'ACTIVE', 'VERY_ACTIVE']).nullable().optional().transform((v) => v ?? null),
  smoker: z.boolean().nullable().optional().transform((v) => v ?? null),
  notes: optionalText(2000),
}).strict();
export type AnamnesisInput = z.input<typeof AnamnesisSchema>;
export type Anamnesis = z.output<typeof AnamnesisSchema>;

const assessmentFields = {
  assessedOn: IsoDateSchema,
  sex: AssessmentSexSchema,
  weightKg: optionalNumber(z.number().min(20).max(400).refine(decimal(2), { message: 'Use no máximo 2 casas decimais.' })),
  heightCm: optionalNumber(z.number().min(80).max(250).refine(decimal(1), { message: 'Use no máximo 1 casa decimal.' })),
  restingHeartRate: optionalNumber(z.number().int().min(25).max(220)),
  systolic: optionalNumber(z.number().int().min(60).max(260)),
  diastolic: optionalNumber(z.number().int().min(30).max(160)),
  protocol: BodyFatProtocolSchema.default('NONE'),
  /** Só com protocolo BIOIMPEDANCE. */
  bodyFatPercentInput: optionalNumber(z.number().min(2).max(70).refine(decimal(1), { message: 'Use no máximo 1 casa decimal.' })),
  skinfolds: z.record(SkinfoldSiteSchema, mmField).default({}),
  measurements: z.record(BodySiteSchema, cmField).default({}),
  anamnesis: AnamnesisSchema.default({}),
  notes: optionalText(2000),
};

type AssessmentShape = {
  sex: AssessmentSex; protocol: BodyFatProtocol; bodyFatPercentInput: number | null; systolic: number | null; diastolic: number | null;
  skinfolds: Partial<Record<SkinfoldSite, number>>;
};
const checkAssessment = (a: AssessmentShape, ctx: z.RefinementCtx) => {
  if (a.protocol === 'BIOIMPEDANCE' && a.bodyFatPercentInput === null) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['bodyFatPercentInput'], message: 'Informe o % de gordura da bioimpedância.' });
  }
  if (a.protocol !== 'BIOIMPEDANCE' && a.bodyFatPercentInput !== null) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['bodyFatPercentInput'], message: 'O % digitado só vale para bioimpedância.' });
  }
  if (a.protocol === 'POLLOCK_3' || a.protocol === 'POLLOCK_7') {
    const missing = PROTOCOL_SKINFOLDS[a.protocol][a.sex].filter((site) => a.skinfolds[site] === undefined);
    if (missing.length) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['skinfolds'], message: `Faltam dobras do protocolo: ${missing.join(', ')}.` });
    }
  }
  if ((a.systolic === null) !== (a.diastolic === null) || (a.systolic !== null && a.diastolic !== null && a.diastolic >= a.systolic)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['diastolic'], message: 'Pressão: informe as duas, com a máxima maior que a mínima.' });
  }
};

export const SaveAssessmentSchema = z.object(assessmentFields).strict().superRefine(checkAssessment);
export type SaveAssessmentInput = z.input<typeof SaveAssessmentSchema>;
export const CreateAssessmentSchema = z.object({ ...assessmentFields, memberId: EntityIdSchema }).strict().superRefine(checkAssessment);
export type CreateAssessmentInput = z.input<typeof CreateAssessmentSchema>;

export const AssessmentListQuerySchema = z.object({
  memberId: EntityIdSchema,
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

// --- Contas -----------------------------------------------------------------------------------

export function ageOnDate(birthDate: string, onDate: string): number {
  const [by, bm, bd] = birthDate.split('-').map(Number) as [number, number, number];
  const [y, m, d] = onDate.split('-').map(Number) as [number, number, number];
  return y - by - (m < bm || (m === bm && d < bd) ? 1 : 0);
}

const round = (value: number, places: number) => Math.round(value * 10 ** places) / 10 ** places;

/**
 * Densidade corporal por Jackson & Pollock (3 ou 7 dobras) e % de gordura por Siri.
 * Retorna null se faltar dobra ou idade.
 */
export function skinfoldBodyFat(protocol: 'POLLOCK_3' | 'POLLOCK_7', sex: AssessmentSex, age: number | null,
  skinfolds: Partial<Record<SkinfoldSite, number>>): number | null {
  if (age === null || age < 10 || age > 100) return null;
  const sites = PROTOCOL_SKINFOLDS[protocol][sex];
  if (sites.some((site) => skinfolds[site] === undefined)) return null;
  const s = sites.reduce((sum, site) => sum + skinfolds[site]!, 0);
  let density: number;
  if (protocol === 'POLLOCK_7') {
    density = sex === 'MALE'
      ? 1.112 - 0.00043499 * s + 0.00000055 * s * s - 0.00028826 * age
      : 1.097 - 0.00046971 * s + 0.00000056 * s * s - 0.00012828 * age;
  } else {
    density = sex === 'MALE'
      ? 1.10938 - 0.0008267 * s + 0.0000016 * s * s - 0.0002574 * age
      : 1.0994921 - 0.0009929 * s + 0.0000023 * s * s - 0.0001392 * age;
  }
  const percent = 495 / density - 450;
  return Number.isFinite(percent) ? round(Math.min(70, Math.max(2, percent)), 1) : null;
}

export interface BodyComposition {
  bmi: number | null;
  bodyFatPercent: number | null;
  fatMassKg: number | null;
  leanMassKg: number | null;
  waistHipRatio: number | null;
  skinfoldSumMm: number | null;
}

export function bodyComposition(input: {
  sex: AssessmentSex; age: number | null; weightKg: number | null; heightCm: number | null; protocol: BodyFatProtocol;
  bodyFatPercentInput: number | null; skinfolds: Partial<Record<SkinfoldSite, number>>; measurements: Partial<Record<BodySite, number>>;
}): BodyComposition {
  const { weightKg, heightCm, measurements } = input;
  const bmi = weightKg && heightCm ? round(weightKg / (heightCm / 100) ** 2, 1) : null;
  const bodyFatPercent = input.protocol === 'BIOIMPEDANCE' ? input.bodyFatPercentInput
    : input.protocol === 'NONE' ? null : skinfoldBodyFat(input.protocol, input.sex, input.age, input.skinfolds);
  const fatMassKg = bodyFatPercent !== null && weightKg ? round((weightKg * bodyFatPercent) / 100, 1) : null;
  const folds = Object.values(input.skinfolds).filter((v): v is number => typeof v === 'number');
  return {
    bmi,
    bodyFatPercent,
    fatMassKg,
    leanMassKg: fatMassKg !== null && weightKg ? round(weightKg - fatMassKg, 1) : null,
    waistHipRatio: measurements.WAIST && measurements.HIPS ? round(measurements.WAIST / measurements.HIPS, 2) : null,
    skinfoldSumMm: folds.length ? round(folds.reduce((a, b) => a + b, 0), 1) : null,
  };
}

export const BMI_CATEGORIES = ['UNDERWEIGHT', 'NORMAL', 'OVERWEIGHT', 'OBESE_1', 'OBESE_2', 'OBESE_3'] as const;
export type BmiCategory = (typeof BMI_CATEGORIES)[number];

/** Faixas de IMC da OMS para adultos: 18,5 · 25 · 30 · 35 · 40. */
export function bmiCategory(bmi: number | null): BmiCategory | null {
  if (bmi === null || !Number.isFinite(bmi) || bmi <= 0) return null;
  if (bmi < 18.5) return 'UNDERWEIGHT';
  if (bmi < 25) return 'NORMAL';
  if (bmi < 30) return 'OVERWEIGHT';
  if (bmi < 35) return 'OBESE_1';
  if (bmi < 40) return 'OBESE_2';
  return 'OBESE_3';
}

/** Corte da OMS para a relação cintura/quadril: risco aumentado acima de 0,90 (homem) ou 0,85 (mulher). */
export const WAIST_HIP_RISK_CUTOFF: Record<AssessmentSex, number> = { MALE: 0.9, FEMALE: 0.85 };
export function waistHipRisk(sex: AssessmentSex, ratio: number | null): 'LOW' | 'HIGH' | null {
  if (ratio === null || !Number.isFinite(ratio) || ratio <= 0) return null;
  return ratio > WAIST_HIP_RISK_CUTOFF[sex] ? 'HIGH' : 'LOW';
}

// --- Saída ------------------------------------------------------------------------------------

export const AssessmentPhotoSchema = z.object({
  id: EntityIdSchema,
  pose: PhotoPoseSchema,
  url: z.string(),
  createdAt: IsoDateTimeSchema,
});
export type AssessmentPhoto = z.infer<typeof AssessmentPhotoSchema>;

export const BodyCompositionSchema = z.object({
  bmi: z.number().nullable(),
  bodyFatPercent: z.number().nullable(),
  fatMassKg: z.number().nullable(),
  leanMassKg: z.number().nullable(),
  waistHipRatio: z.number().nullable(),
  skinfoldSumMm: z.number().nullable(),
});

export const AssessmentSchema = z.object({
  id: EntityIdSchema,
  memberId: EntityIdSchema,
  assessedOn: IsoDateSchema,
  sex: AssessmentSexSchema,
  /** Idade na data da avaliação (null se o aluno não tem data de nascimento). */
  age: z.number().int().nullable(),
  weightKg: z.number().nullable(),
  heightCm: z.number().nullable(),
  restingHeartRate: z.number().int().nullable(),
  systolic: z.number().int().nullable(),
  diastolic: z.number().int().nullable(),
  protocol: BodyFatProtocolSchema,
  bodyFatPercentInput: z.number().nullable(),
  skinfolds: z.record(SkinfoldSiteSchema, z.number()),
  measurements: z.record(BodySiteSchema, z.number()),
  anamnesis: z.object({
    parq: z.array(z.boolean()).nullable(),
    goals: z.string().nullable(),
    injuries: z.string().nullable(),
    diseases: z.string().nullable(),
    medications: z.string().nullable(),
    surgeries: z.string().nullable(),
    activityLevel: z.enum(['SEDENTARY', 'LIGHT', 'MODERATE', 'ACTIVE', 'VERY_ACTIVE']).nullable(),
    smoker: z.boolean().nullable(),
    notes: z.string().nullable(),
  }),
  notes: z.string().nullable(),
  composition: BodyCompositionSchema,
  photos: z.array(AssessmentPhotoSchema),
  assessedByName: z.string().nullable(),
  createdAt: IsoDateTimeSchema,
  updatedAt: IsoDateTimeSchema,
});
export type Assessment = z.infer<typeof AssessmentSchema>;

export const AssessmentListResponseSchema = z.object({ items: z.array(AssessmentSchema) });
export type AssessmentListResponse = z.infer<typeof AssessmentListResponseSchema>;
