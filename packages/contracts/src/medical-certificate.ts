/** Atestado médico: o aluno manda a foto ou o PDF pelo app e a equipe confere, com validade. */
import { z } from 'zod';
import { EntityIdSchema, IsoDateSchema, IsoDateTimeSchema } from './common';

export const CERTIFICATE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'] as const;
export const CERTIFICATE_MAX_BYTES = 8 * 1024 * 1024;
/** Validade sugerida, contada da data do atestado. A equipe muda ao aprovar. */
export const CERTIFICATE_VALID_MONTHS = 12;
/** O app avisa quando o atestado vence dentro destes dias. */
export const CERTIFICATE_WARN_DAYS = 30;
/** Versão do texto de autorização que o aluno aceita ao enviar (fica gravada com o arquivo). */
export const CERTIFICATE_CONSENT_VERSION = 'atestado-2026-12';

export const MedicalCertificateSchema = z.object({
  id: EntityIdSchema,
  status: z.enum(['PENDING_REVIEW', 'APPROVED', 'REJECTED']),
  /** Link assinado, vale 1 a 2 horas. */
  fileUrl: z.string(), isPdf: z.boolean(),
  issuedOn: IsoDateSchema.nullable(), expiresOn: IsoDateSchema.nullable(),
  sentAt: IsoDateTimeSchema, sentByMember: z.boolean(),
  rejectionReason: z.string().nullable(),
});
export type MedicalCertificate = z.infer<typeof MedicalCertificateSchema>;

export const CertificateSituationSchema = z.enum(['MISSING', 'PENDING', 'REJECTED', 'VALID', 'EXPIRING', 'EXPIRED']);
export type CertificateSituation = z.infer<typeof CertificateSituationSchema>;

export const MemberCertificatesSchema = z.object({
  /** A regra "Exigir atestado médico válido para entrar" está ligada. */
  required: z.boolean(),
  situation: CertificateSituationSchema,
  /** Até quando vale o atestado aprovado mais longo. */
  validUntil: IsoDateSchema.nullable(),
  items: z.array(MedicalCertificateSchema),
});
export type MemberCertificates = z.infer<typeof MemberCertificatesSchema>;

export const PendingCertificatesSchema = z.object({
  total: z.number().int(),
  items: z.array(MedicalCertificateSchema.extend({ member: z.object({ id: EntityIdSchema, name: z.string() }) })),
});
export type PendingCertificates = z.infer<typeof PendingCertificatesSchema>;

export const ReviewCertificateSchema = z.discriminatedUnion('decision', [
  z.object({ decision: z.literal('APPROVE'), expiresOn: IsoDateSchema }).strict(),
  z.object({ decision: z.literal('REJECT'), reason: z.string().trim().min(3, 'Diga ao aluno o que precisa mudar.').max(300) }).strict(),
]);
export type ReviewCertificateInput = z.infer<typeof ReviewCertificateSchema>;

/** `consent=1`: o aluno autorizou a academia a guardar o atestado (dado de saúde). */
export const MemberCertificateUploadSchema = z.object({ issuedOn: IsoDateSchema, consent: z.literal('1') }).strict();
export const TeamCertificateUploadSchema = z.object({ issuedOn: IsoDateSchema, expiresOn: IsoDateSchema }).strict();

/** Situação que vale para o aluno: aprovado em vigor vence qualquer outro; depois, o envio mais recente. */
export function certificateSituation(items: readonly Pick<MedicalCertificate, 'status' | 'expiresOn' | 'sentAt'>[], today: string): { situation: CertificateSituation; validUntil: string | null } {
  const approved = items.filter((i) => i.status === 'APPROVED');
  const inForce = approved.filter((i) => i.expiresOn === null || i.expiresOn >= today);
  const newest = [...items].sort((a, b) => b.sentAt.localeCompare(a.sentAt))[0];
  if (inForce.length) {
    const validUntil = inForce.some((i) => i.expiresOn === null) ? null : inForce.map((i) => i.expiresOn!).sort().at(-1)!;
    const warnFrom = new Date(Date.parse(`${today}T00:00:00Z`) + CERTIFICATE_WARN_DAYS * 86_400_000).toISOString().slice(0, 10);
    // Já mandou o próximo: nada a cobrar do aluno enquanto a equipe confere
    const expiring = validUntil !== null && validUntil <= warnFrom && newest?.status !== 'PENDING_REVIEW';
    return { situation: expiring ? 'EXPIRING' : 'VALID', validUntil };
  }
  if (newest?.status === 'PENDING_REVIEW') return { situation: 'PENDING', validUntil: null };
  if (newest?.status === 'REJECTED') return { situation: 'REJECTED', validUntil: null };
  return approved.length ? { situation: 'EXPIRED', validUntil: approved.map((i) => i.expiresOn!).sort().at(-1)! } : { situation: 'MISSING', validUntil: null };
}
