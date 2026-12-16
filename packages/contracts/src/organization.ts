import { z } from 'zod';
import { EntityIdSchema, HexColorSchema, IsoDateTimeSchema, SafeAssetUrlSchema, SlugSchema } from './common';
import { ModuleKeySchema } from './modules';

export const OrganizationStatusSchema = z.enum(['ACTIVE', 'SUSPENDED', 'ARCHIVED']);
export type OrganizationStatus = z.infer<typeof OrganizationStatusSchema>;

const DomainHostSchema = z
  .string()
  .min(3)
  .max(253)
  .regex(
    /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i,
    'Domínio customizado inválido',
  );

export const OrganizationBrandingSchema = z.object({
  brandName: z.string().min(1).max(120).nullable(),
  logoUrl: SafeAssetUrlSchema.nullable(),
  faviconUrl: SafeAssetUrlSchema.nullable(),
  primaryColor: HexColorSchema.nullable(),
  accentColor: HexColorSchema.nullable(),
  // Campos adicionais de white label (Fase 1) — opcionais para 100% compatibilidade com Fase 0
  logoDarkUrl: SafeAssetUrlSchema.nullable().optional(),
  customDomain: DomainHostSchema.nullable().optional(),
  portalTagline: z.string().max(240).nullable().optional(),
  supportEmail: z.string().email().nullable().optional(),
  supportPhone: z.string().max(32).nullable().optional(),
});
export type OrganizationBranding = z.infer<typeof OrganizationBrandingSchema>;

export const OrganizationSchema = z.object({
  id: EntityIdSchema,
  name: z.string().min(2).max(160),
  slug: SlugSchema,
  legalName: z.string().max(200).nullable(),
  document: z.string().max(32).nullable(),
  locale: z.string().min(2).max(16).default('pt-BR'),
  timezone: z.string().min(2).max(64).default('America/Sao_Paulo'),
  currency: z.string().length(3).default('BRL'),
  status: OrganizationStatusSchema,
  branding: OrganizationBrandingSchema,
  enabledModules: z.array(ModuleKeySchema),
  createdAt: IsoDateTimeSchema,
  updatedAt: IsoDateTimeSchema,
});
export type Organization = z.infer<typeof OrganizationSchema>;

export const OrganizationSummarySchema = OrganizationSchema.pick({
  id: true,
  name: true,
  slug: true,
  locale: true,
  timezone: true,
  currency: true,
  status: true,
  branding: true,
});
export type OrganizationSummary = z.infer<typeof OrganizationSummarySchema>;

export const UpdateOrganizationBrandingSchema = OrganizationBrandingSchema.partial();
export type UpdateOrganizationBrandingInput = z.infer<typeof UpdateOrganizationBrandingSchema>;

export const UpdateOrganizationSchema = z.object({
  name: z.string().min(2).max(160).optional(),
  legalName: z.string().max(200).nullable().optional(),
  document: z.string().max(32).nullable().optional(),
  locale: z.string().min(2).max(16).optional(),
  timezone: z.string().min(2).max(64).optional(),
  branding: UpdateOrganizationBrandingSchema.optional(),
});
export type UpdateOrganizationInput = z.infer<typeof UpdateOrganizationSchema>;
