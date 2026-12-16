import { z } from 'zod';
import { EntityIdSchema, IsoDateSchema, IsoDateTimeSchema, SafeAssetUrlSchema, StorageDriverSchema } from './common';

export const MemberGenderSchema = z.enum(['FEMALE', 'MALE', 'NON_BINARY', 'PREFER_NOT_TO_SAY', 'OTHER']);
export const MemberStatusSchema = z.enum(['LEAD', 'ACTIVE', 'FROZEN', 'INACTIVE', 'BLOCKED']);
export const MemberDisplayStatusSchema = z.enum(['NO_PLAN', 'ACTIVE', 'GRACE', 'PAST_DUE', 'FROZEN', 'CANCELED', 'BLOCKED']);
export type MemberDisplayStatus = z.infer<typeof MemberDisplayStatusSchema>;
export const DependentRelationshipSchema = z.enum(['SPOUSE', 'CHILD', 'PARENT', 'SIBLING', 'LEGAL_GUARDIAN', 'OTHER']);
export const MemberDocumentCategorySchema = z.enum(['IDENTIFICATION', 'MEDICAL_CERTIFICATE', 'PAR_Q', 'LGPD_CONSENT', 'HEALTH_CONSENT', 'CONTRACT_ATTACHMENT', 'OTHER']);
export const MemberDocumentStatusSchema = z.enum(['PENDING_REVIEW', 'APPROVED', 'REJECTED', 'EXPIRED']);
export type MemberGender = z.infer<typeof MemberGenderSchema>;
export type MemberStatus = z.infer<typeof MemberStatusSchema>;
export type DependentRelationship = z.infer<typeof DependentRelationshipSchema>;
export type MemberDocumentCategory = z.infer<typeof MemberDocumentCategorySchema>;
export type MemberDocumentStatus = z.infer<typeof MemberDocumentStatusSchema>;

const nullableText = z.string().nullable();
const nullableDateTime = IsoDateTimeSchema.nullable();

export const MemberSchema = z.object({
  id: EntityIdSchema,
  organizationId: EntityIdSchema,
  primaryUnitId: EntityIdSchema.nullable(),
  userId: EntityIdSchema.nullable(),
  registrationCode: nullableText,
  fullName: z.string().min(2).max(160),
  socialName: nullableText,
  email: z.string().email().nullable(),
  phone: nullableText,
  documentNumber: nullableText,
  holderMemberId: EntityIdSchema.nullable(),
  legalGuardianMemberId: EntityIdSchema.nullable(),
  legalGuardianName: nullableText,
  legalGuardianDocumentNumber: nullableText,
  legalGuardianPhone: nullableText,
  blockedReason: nullableText,
  birthDate: IsoDateSchema.nullable(),
  gender: MemberGenderSchema.nullable(),
  avatarUrl: SafeAssetUrlSchema.nullable(),
  status: MemberStatusSchema,
  addressLine1: nullableText,
  addressLine2: nullableText,
  neighborhood: nullableText,
  city: nullableText,
  state: nullableText,
  postalCode: nullableText,
  country: z.string().length(2),
  emergencyContactName: nullableText,
  emergencyContactPhone: nullableText,
  emergencyContactRelation: nullableText,
  healthNotes: nullableText,
  lgpdConsentAt: nullableDateTime,
  lgpdConsentVersion: nullableText,
  lgpdConsentIp: nullableText,
  healthDataConsentAt: nullableDateTime,
  marketingOptIn: z.boolean(),
  notes: nullableText,
  createdAt: IsoDateTimeSchema,
  updatedAt: IsoDateTimeSchema,
});
export type Member = z.infer<typeof MemberSchema>;
export const CreateMemberSchema = MemberSchema.omit({ id: true, organizationId: true, createdAt: true, updatedAt: true, lgpdConsentAt: true, lgpdConsentVersion: true, lgpdConsentIp: true, healthDataConsentAt: true, status: true, blockedReason: true }).partial({ primaryUnitId: true, userId: true, registrationCode: true, socialName: true, email: true, phone: true, documentNumber: true, holderMemberId: true, legalGuardianMemberId: true, legalGuardianName: true, legalGuardianDocumentNumber: true, legalGuardianPhone: true, birthDate: true, gender: true, avatarUrl: true, addressLine1: true, addressLine2: true, neighborhood: true, city: true, state: true, postalCode: true, country: true, emergencyContactName: true, emergencyContactPhone: true, emergencyContactRelation: true, healthNotes: true, marketingOptIn: true, notes: true });
export type CreateMemberInput = z.infer<typeof CreateMemberSchema>;
export const UpdateMemberSchema = CreateMemberSchema.partial();
export type UpdateMemberInput = z.infer<typeof UpdateMemberSchema>;

/** Bloqueio é a única mudança manual do status de acesso do aluno. */
export const SetMemberBlockSchema = z.object({ blocked: z.boolean(), reason: z.string().trim().min(1).max(500) });

/** Consentimento é registrado pelo servidor, com data e IP obtidos da requisição. */
export const RecordMemberConsentSchema = z.object({
  memberId: EntityIdSchema,
  kind: z.enum(['LGPD', 'HEALTH_DATA']),
  accepted: z.literal(true),
  version: z.string().min(1).max(64),
});
export type RecordMemberConsentInput = z.infer<typeof RecordMemberConsentSchema>;

export const DependentSchema = z.object({
  id: EntityIdSchema,
  organizationId: EntityIdSchema,
  memberId: EntityIdSchema,
  linkedMemberId: EntityIdSchema.nullable(),
  fullName: z.string().min(2).max(160),
  relationship: DependentRelationshipSchema,
  documentNumber: nullableText,
  birthDate: IsoDateSchema.nullable(),
  email: z.string().email().nullable(),
  phone: nullableText,
  isActive: z.boolean(),
  notes: nullableText,
  createdAt: IsoDateTimeSchema,
  updatedAt: IsoDateTimeSchema,
});
export type Dependent = z.infer<typeof DependentSchema>;
export const CreateDependentSchema = DependentSchema.omit({ id: true, organizationId: true, createdAt: true, updatedAt: true, isActive: true }).partial({ linkedMemberId: true, documentNumber: true, birthDate: true, email: true, phone: true, notes: true });
export type CreateDependentInput = z.infer<typeof CreateDependentSchema>;
export const UpdateDependentSchema = CreateDependentSchema.omit({ memberId: true }).partial().extend({ isActive: z.boolean().optional() });
export type UpdateDependentInput = z.infer<typeof UpdateDependentSchema>;

export const MemberDocumentSchema = z.object({
  id: EntityIdSchema,
  organizationId: EntityIdSchema,
  memberId: EntityIdSchema,
  uploadedByUserId: EntityIdSchema.nullable(),
  category: MemberDocumentCategorySchema,
  title: z.string().min(1).max(200),
  fileName: z.string().min(1).max(255),
  mimeType: z.string().min(3).max(128),
  sizeBytes: z.number().int().nonnegative(),
  checksumSha256: z.string().regex(/^[a-f0-9]{64}$/i).nullable(),
  storageProvider: StorageDriverSchema,
  storageKey: z.string().min(1),
  status: MemberDocumentStatusSchema,
  issuedAt: nullableDateTime,
  expiresAt: nullableDateTime,
  consentAcceptedAt: nullableDateTime,
  consentVersion: nullableText,
  consentIpAddress: nullableText,
  notes: nullableText,
  createdAt: IsoDateTimeSchema,
  updatedAt: IsoDateTimeSchema,
});
export type MemberDocument = z.infer<typeof MemberDocumentSchema>;
/** A chave de storage e os metadados do upload são preenchidos pelo servidor. */
export const CreateMemberDocumentSchema = MemberDocumentSchema.pick({ memberId: true, category: true, title: true, issuedAt: true, expiresAt: true, notes: true }).partial({ issuedAt: true, expiresAt: true, notes: true });
export type CreateMemberDocumentInput = z.infer<typeof CreateMemberDocumentSchema>;
export const ReviewMemberDocumentSchema = z.object({ status: z.enum(['APPROVED', 'REJECTED']), notes: nullableText.optional() });
export type ReviewMemberDocumentInput = z.infer<typeof ReviewMemberDocumentSchema>;
