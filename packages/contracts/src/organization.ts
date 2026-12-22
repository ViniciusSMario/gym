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

/** Imagens da marca enviadas pela academia. SVG fica de fora no servidor: pode carregar script. */
export const BRAND_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const;
export const BRAND_IMAGE_MAX_BYTES = 2 * 1024 * 1024;
/** `logo`: como a academia mandou. `icon`: versão quadrada, para menu, aba do navegador e tela inicial do celular. */
export const BrandImageKindSchema = z.enum(['logo', 'icon']);
export type BrandImageKind = z.infer<typeof BrandImageKindSchema>;
/** Caminho (a partir da base da API) das imagens enviadas; o resto é endereço externo ou estático do site. */
export const BRAND_FILES_PATH = '/branding/files/';

/** GET /branding: só o que pode aparecer antes do login. Tudo nulo enquanto não há uma academia única cadastrada. */
export const PublicBrandingSchema = z.object({
  name: z.string().nullable(),
  tagline: z.string().nullable(),
  logoUrl: SafeAssetUrlSchema.nullable(),
  iconUrl: SafeAssetUrlSchema.nullable(),
  primaryColor: HexColorSchema.nullable(),
});
export type PublicBranding = z.infer<typeof PublicBrandingSchema>;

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
