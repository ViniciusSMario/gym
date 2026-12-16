import { z } from 'zod';
import { SlugSchema } from './common';

/** POST /onboarding (BUSINESS-RULES §1): academia + unidade principal + dono numa transação. */
export const OnboardingRequestSchema = z.object({
  organization: z.object({
    name: z.string().trim().min(2).max(160),
    slug: SlugSchema,
    legalName: z.string().trim().max(200).nullable().optional(),
    document: z.string().trim().max(32).nullable().optional(),
    timezone: z.string().min(2).max(64).optional(),
  }),
  /** Opcional: academia única (ADR-007). Sem ele, a unidade recebe o nome da academia. */
  unit: z.object({
    name: z.string().trim().min(2).max(160),
    slug: SlugSchema,
    timezone: z.string().min(2).max(64).optional(),
  }).optional(),
  owner: z.object({
    fullName: z.string().trim().min(2).max(160),
    email: z.string().trim().toLowerCase().email().max(254),
    password: z.string().min(8).max(128),
  }),
});
export type OnboardingRequest = z.infer<typeof OnboardingRequestSchema>;

/** `required` é true enquanto não existe nenhuma organização: a tela de primeiro acesso aparece. */
export const OnboardingStatusSchema = z.object({ required: z.boolean() });
export type OnboardingStatus = z.infer<typeof OnboardingStatusSchema>;
