import { z } from 'zod';
import { EntityIdSchema, IsoDateTimeSchema, SafeAssetUrlSchema } from './common';
import { ModalityCategorySchema } from './plans';
import { UserStatusSchema } from './session';

/** CREF: 6 dígitos, G (graduado) ou P (provisionado) e a UF do conselho. Ex.: 012345-G/SP. */
export const CREF_PATTERN = /^\d{6}-[GP]\/[A-Z]{2}$/;
/** Aceita "12345g sp", "012345-G/SP" etc. e devolve no formato oficial; null se não der. */
export function normalizeCref(text: string): string | null {
  const m = /^\s*(\d{1,6})\s*-?\s*([GPgp])\s*\/?\s*([A-Za-z]{2})\s*$/.exec(text);
  return m ? `${m[1]!.padStart(6, '0')}-${m[2]!.toUpperCase()}/${m[3]!.toUpperCase()}` : null;
}
const SpecialtiesSchema = z.array(ModalityCategorySchema).max(12).refine((v) => new Set(v).size === v.length, 'Especialidade repetida.');
const CrefSchema = z.string().regex(CREF_PATTERN, 'CREF no formato 012345-G/SP.');

/** Payload de POST /users; normalização do e-mail e referências ficam no servidor. */
export const CreateUserSchema = z.object({
  email: z.string().email().max(254),
  password: z.string().min(8).max(128),
  fullName: z.string().min(2).max(160),
  displayName: z.string().max(100).nullable().optional(),
  phone: z.string().max(32).nullable().optional(),
  avatarUrl: SafeAssetUrlSchema.nullable().optional(),
  locale: z.string().min(2).max(16).optional(),
  roleId: z.string().min(1),
  status: UserStatusSchema.optional(),
  // Academia única (ADR-007): toda a equipe acessa a unidade da academia
  allUnitsAccess: z.boolean().default(true),
  unitIds: z.array(z.string().min(1)).default([]),
  specialties: SpecialtiesSchema.default([]),
  crefNumber: CrefSchema.nullable().optional(),
});
export type CreateUserInput = z.infer<typeof CreateUserSchema>;

export const UpdateUserSchema = CreateUserSchema.partial();
export type UpdateUserInput = z.infer<typeof UpdateUserSchema>;

// Aliases para substituir os schemas locais dos controllers sem mudar os consumidores.
export const CreateUserBodySchema = CreateUserSchema;
export const UpdateUserBodySchema = UpdateUserSchema;
export type CreateUserBody = CreateUserInput;
export type UpdateUserBody = UpdateUserInput;

/** Usuário interno serializado pela API, sem senha/hash ou dados de sessão. */
export const UserSchema = z.object({
  id: EntityIdSchema,
  organizationId: EntityIdSchema,
  email: z.string().email().max(254),
  fullName: z.string().min(2).max(160),
  displayName: z.string().max(100).nullable(),
  phone: z.string().max(32).nullable(),
  avatarUrl: SafeAssetUrlSchema.nullable(),
  locale: z.string().min(2).max(16),
  roleId: EntityIdSchema,
  status: UserStatusSchema,
  allUnitsAccess: z.boolean(),
  unitIds: z.array(z.string().min(1)),
  specialties: z.array(ModalityCategorySchema),
  crefNumber: z.string().nullable(),
  createdAt: IsoDateTimeSchema,
  updatedAt: IsoDateTimeSchema,
});
export type User = z.infer<typeof UserSchema>;

/** GET /users responde um array direto. */
export const UserListResponseSchema = z.array(UserSchema);
export type UserListResponse = z.infer<typeof UserListResponseSchema>;
