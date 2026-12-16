import { z } from 'zod';
import { EntityIdSchema, IsoDateTimeSchema, SlugSchema } from './common';

export const UnitAddressSchema = z.object({
  addressLine1: z.string().max(200).nullable(),
  addressLine2: z.string().max(120).nullable(),
  neighborhood: z.string().max(120).nullable(),
  city: z.string().max(120).nullable(),
  state: z.string().max(64).nullable(),
  postalCode: z.string().max(20).nullable(),
  country: z.string().length(2).default('BR'),
});
export type UnitAddress = z.infer<typeof UnitAddressSchema>;

export const UnitSchema = z.object({
  id: EntityIdSchema,
  organizationId: EntityIdSchema,
  name: z.string().min(2).max(160),
  slug: SlugSchema,
  code: z.string().max(32).nullable(),
  email: z.string().email().nullable(),
  phone: z.string().max(32).nullable(),
  instagram: z.string().max(80).nullable().default(null),
  openingHours: z.string().max(300).nullable().default(null),
  timezone: z.string().min(2).max(64).default('America/Sao_Paulo'),
  isDefault: z.boolean(),
  isActive: z.boolean(),
  address: UnitAddressSchema,
  createdAt: IsoDateTimeSchema,
  updatedAt: IsoDateTimeSchema,
});
export type Unit = z.infer<typeof UnitSchema>;

/** Envelope de GET /units, incluindo o indicador global de unidade única. */
export const UnitListResponseSchema = z.object({
  items: z.array(UnitSchema),
  singleUnitMode: z.boolean(),
});
export type UnitListResponse = z.infer<typeof UnitListResponseSchema>;

export const UnitSummarySchema = UnitSchema.pick({
  id: true,
  organizationId: true,
  name: true,
  slug: true,
  code: true,
  timezone: true,
  isDefault: true,
  isActive: true,
});
export type UnitSummary = z.infer<typeof UnitSummarySchema>;

export const CreateUnitSchema = z.object({
  name: z.string().min(2).max(160),
  slug: SlugSchema,
  code: z.string().max(32).nullable().optional(),
  email: z.string().email().nullable().optional(),
  phone: z.string().max(32).nullable().optional(),
  instagram: z.string().max(80).nullable().optional(),
  openingHours: z.string().max(300).nullable().optional(),
  timezone: z.string().min(2).max(64).optional(),
  isDefault: z.boolean().optional(),
  address: UnitAddressSchema.partial().optional(),
});
export type CreateUnitInput = z.infer<typeof CreateUnitSchema>;

export const UpdateUnitSchema = CreateUnitSchema.partial().extend({
  isActive: z.boolean().optional(),
});
export type UpdateUnitInput = z.infer<typeof UpdateUnitSchema>;
