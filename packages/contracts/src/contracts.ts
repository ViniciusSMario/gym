import { z } from 'zod';
import { EntityIdSchema, IsoDateTimeSchema, SlugSchema, StorageDriverSchema } from './common';

export const ContractStatusSchema = z.enum(['DRAFT', 'PENDING_SIGNATURE', 'SIGNED', 'ACTIVE', 'EXPIRED', 'CANCELED', 'TERMINATED']);
export const ContractSignatureMethodSchema = z.enum(['DIGITAL_ACCEPTANCE', 'TYPED_SIGNATURE', 'DRAWN_SIGNATURE', 'IN_PERSON_PAPER', 'EXTERNAL_PROVIDER']);
export type ContractStatus = z.infer<typeof ContractStatusSchema>;
export type ContractSignatureMethod = z.infer<typeof ContractSignatureMethodSchema>;

export const ContractTemplateSchema = z.object({
  id: EntityIdSchema,
  organizationId: EntityIdSchema,
  unitId: EntityIdSchema.nullable(),
  name: z.string().min(2).max(160),
  slug: SlugSchema,
  version: z.number().int().positive(),
  bodyMarkdown: z.string().min(1),
  variables: z.unknown().nullable(),
  isDefault: z.boolean(),
  isActive: z.boolean(),
  createdAt: IsoDateTimeSchema,
  updatedAt: IsoDateTimeSchema,
});
export type ContractTemplate = z.infer<typeof ContractTemplateSchema>;
export const CreateContractTemplateSchema = ContractTemplateSchema.omit({ id: true, organizationId: true, createdAt: true, updatedAt: true, isActive: true }).partial({ unitId: true, version: true, variables: true, isDefault: true });
export type CreateContractTemplateInput = z.infer<typeof CreateContractTemplateSchema>;
export const UpdateContractTemplateSchema = CreateContractTemplateSchema.partial().extend({ isActive: z.boolean().optional() });
export type UpdateContractTemplateInput = z.infer<typeof UpdateContractTemplateSchema>;

export const ContractSchema = z.object({
  id: EntityIdSchema,
  organizationId: EntityIdSchema,
  unitId: EntityIdSchema,
  memberId: EntityIdSchema,
  enrollmentId: EntityIdSchema.nullable(),
  subscriptionId: EntityIdSchema.nullable(),
  templateId: EntityIdSchema.nullable(),
  contractNumber: z.string().nullable(),
  title: z.string().min(1).max(200),
  renderedBody: z.string().min(1),
  contentHashSha256: z.string().regex(/^[a-f0-9]{64}$/i).nullable(),
  status: ContractStatusSchema,
  effectiveFrom: IsoDateTimeSchema,
  effectiveUntil: IsoDateTimeSchema.nullable(),
  signedAt: IsoDateTimeSchema.nullable(),
  signatureMethod: ContractSignatureMethodSchema.nullable(),
  signedByName: z.string().nullable(),
  signedByDocument: z.string().nullable(),
  signedIpAddress: z.string().nullable(),
  signedUserAgent: z.string().nullable(),
  storageProvider: StorageDriverSchema.nullable(),
  signedDocumentStorageKey: z.string().nullable(),
  terminatedAt: IsoDateTimeSchema.nullable(),
  terminationReason: z.string().nullable(),
  createdAt: IsoDateTimeSchema,
  updatedAt: IsoDateTimeSchema,
});
export type Contract = z.infer<typeof ContractSchema>;
/** Conteúdo renderizado, hash e metadados de assinatura são gerados pelo servidor. */
export const CreateContractSchema = z.object({
  unitId: EntityIdSchema,
  memberId: EntityIdSchema,
  enrollmentId: EntityIdSchema.nullable().optional(),
  subscriptionId: EntityIdSchema.nullable().optional(),
  templateId: EntityIdSchema,
  effectiveFrom: IsoDateTimeSchema,
  effectiveUntil: IsoDateTimeSchema.nullable().optional(),
});
export type CreateContractInput = z.infer<typeof CreateContractSchema>;
export const UpdateContractSchema = z.object({ title: z.string().min(1).max(200).optional(), effectiveFrom: IsoDateTimeSchema.optional(), effectiveUntil: IsoDateTimeSchema.nullable().optional() });
export type UpdateContractInput = z.infer<typeof UpdateContractSchema>;
export const SignContractSchema = z.object({ method: ContractSignatureMethodSchema, signedByName: z.string().min(2).max(160), signedByDocument: z.string().max(64).optional(), accepted: z.literal(true) });
export type SignContractInput = z.infer<typeof SignContractSchema>;
export const TerminateContractSchema = z.object({ reason: z.string().min(1).max(500) });
export type TerminateContractInput = z.infer<typeof TerminateContractSchema>;
