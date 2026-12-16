import { z } from 'zod';
import { AssessmentSexSchema, BodySiteSchema, type Assessment, type AssessmentSex } from './assessments';
import { IsoDateSchema } from './common';

/**
 * Manequim 3D do aluno. O corpo é montado no navegador a partir das medidas de cada avaliação;
 * aqui ficam só a aparência que o aluno escolhe e os números que o corpo precisa.
 */
export const MANNEQUIN_SKINS = ['MANNEQUIN', 'LIGHT', 'MEDIUM_LIGHT', 'MEDIUM', 'TAN', 'DARK'] as const;
export const MANNEQUIN_OUTFITS = ['TEE_SHORTS', 'TANK_SHORTS', 'TOP_LEGGINGS', 'SHORTS'] as const;
export const MANNEQUIN_COLORS = ['BLACK', 'CORAL', 'BLUE', 'GREEN', 'LILAC', 'SAND', 'MUSTARD'] as const;

export const MannequinLookSchema = z.object({
  skin: z.enum(MANNEQUIN_SKINS),
  outfit: z.enum(MANNEQUIN_OUTFITS),
  top: z.enum(MANNEQUIN_COLORS),
  bottom: z.enum(MANNEQUIN_COLORS),
}).strict();
export type MannequinLook = z.infer<typeof MannequinLookSchema>;

/** Aparência de quem ainda não escolheu. */
export function defaultMannequinLook(sex: AssessmentSex | null): MannequinLook {
  return { skin: 'MANNEQUIN', outfit: sex === 'FEMALE' ? 'TOP_LEGGINGS' : 'TEE_SHORTS', top: 'BLUE', bottom: 'BLACK' };
}

/** Uma avaliação, do jeito que o manequim precisa (perímetros em cm). */
export const MannequinEntrySchema = z.object({
  assessedOn: IsoDateSchema,
  sex: AssessmentSexSchema,
  heightCm: z.number().nullable(),
  weightKg: z.number().nullable(),
  bodyFatPercent: z.number().nullable(),
  measurements: z.record(BodySiteSchema, z.number()),
});
export type MannequinEntry = z.infer<typeof MannequinEntrySchema>;

export function mannequinEntry(a: Assessment): MannequinEntry {
  return { assessedOn: a.assessedOn, sex: a.sex, heightCm: a.heightCm, weightKg: a.weightKg,
    bodyFatPercent: a.composition.bodyFatPercent, measurements: a.measurements };
}

/** Corpo do aluno no app: a aparência salva e as avaliações, da mais antiga para a mais nova. */
export const MemberBodySchema = z.object({
  look: MannequinLookSchema.nullable(),
  entries: z.array(MannequinEntrySchema),
});
export type MemberBody = z.infer<typeof MemberBodySchema>;
