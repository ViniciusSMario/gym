import { z } from 'zod';
import { EntityIdSchema, IsoDateTimeSchema } from './common';

/** Prisma Json pode conter objeto, array, escalar ou null. */
export type AuditMetadata =
  | string | number | boolean | null
  | AuditMetadata[]
  | { [key: string]: AuditMetadata };

export const AuditMetadataSchema: z.ZodType<AuditMetadata> = z.lazy(() => z.union([
  z.string(), z.number().finite(), z.boolean(), z.null(),
  z.array(AuditMetadataSchema), z.record(AuditMetadataSchema),
]));

/** Campos retornados por GET /audit-logs, com createdAt serializado em ISO. */
export const AuditLogSchema = z.object({
  id: EntityIdSchema,
  organizationId: EntityIdSchema,
  unitId: EntityIdSchema.nullable(),
  actorUserId: EntityIdSchema.nullable(),
  action: z.string(),
  resourceType: z.string(),
  resourceId: z.string().nullable(),
  requestId: z.string().nullable(),
  ipAddress: z.string().nullable(),
  userAgent: z.string().nullable(),
  metadata: AuditMetadataSchema,
  createdAt: IsoDateTimeSchema,
});
export type AuditLog = z.infer<typeof AuditLogSchema>;

export const AuditLogListResponseSchema = z.object({
  items: z.array(AuditLogSchema),
  nextCursor: EntityIdSchema.nullable(),
});
export type AuditLogListResponse = z.infer<typeof AuditLogListResponseSchema>;

/** Mesmas regras do controller: coerção, tamanho da página e filtros opcionais. */
export const AuditQuerySchema = z.object({
  take: z.coerce.number().int().min(1).max(100).default(50),
  cursor: z.string().min(1).optional(),
  action: z.string().min(1).max(120).optional(),
});
export type AuditQuery = z.infer<typeof AuditQuerySchema>;
