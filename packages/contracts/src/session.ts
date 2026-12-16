import { z } from 'zod';
import { EntityIdSchema, SafeAssetUrlSchema } from './common';
import { ModuleKeySchema } from './modules';
import { OrganizationSummarySchema } from './organization';
import { PermissionKeySchema } from './rbac';
import { UnitSummarySchema } from './unit';

export const UserStatusSchema = z.enum(['ACTIVE', 'INVITED', 'SUSPENDED', 'INACTIVE']);
export type UserStatus = z.infer<typeof UserStatusSchema>;

export const SessionRoleSchema = z.object({
  id: EntityIdSchema,
  code: z.string().min(2).max(64),
  name: z.string().min(2).max(120),
});
export type SessionRole = z.infer<typeof SessionRoleSchema>;

/**
 * Representação canônica do usuário autenticado na sessão.
 * `singleUnitMode: true` indica que a organização possui exatamente 1 unidade ativa,
 * instruindo o frontend a ocultar o seletor global de unidade.
 */
export const SessionUserSchema = z.object({
  id: EntityIdSchema,
  organizationId: EntityIdSchema,
  email: z.string().email(),
  fullName: z.string().min(2).max(160),
  displayName: z.string().max(100).nullable(),
  avatarUrl: SafeAssetUrlSchema.nullable(),
  locale: z.string().min(2).max(16).default('pt-BR'),
  status: UserStatusSchema,
  role: SessionRoleSchema,
  permissions: z.array(PermissionKeySchema),
  allUnitsAccess: z.boolean(),
  singleUnitMode: z.boolean(),
  activeUnitId: EntityIdSchema.nullable(),
  accessibleUnits: z.array(UnitSummarySchema),
  enabledModules: z.array(ModuleKeySchema),
  /** Onde a pessoa pode prescrever: o professor fica na área das especialidades dele (ADR-024). */
  trainingAreas: z.object({ workouts: z.boolean(), crossfit: z.boolean() }).default({ workouts: true, crossfit: true }),
  organization: OrganizationSummarySchema,
});
export type SessionUser = z.infer<typeof SessionUserSchema>;

export const SessionResponseSchema = z.object({
  user: SessionUserSchema,
});
export type SessionResponse = z.infer<typeof SessionResponseSchema>;

export const SwitchUnitRequestSchema = z.object({
  unitId: EntityIdSchema,
});
export type SwitchUnitRequest = z.infer<typeof SwitchUnitRequestSchema>;
