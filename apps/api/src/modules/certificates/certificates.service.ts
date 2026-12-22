import { createHash, randomUUID } from 'node:crypto';
import { HttpStatus, Injectable } from '@nestjs/common';
import type { MemberDocument } from '@prisma/client';
import {
  CERTIFICATE_CONSENT_VERSION, CERTIFICATE_MAX_BYTES, CERTIFICATE_TYPES, CERTIFICATE_VALID_MONTHS, certificateSituation, MemberCertificatesSchema, PendingCertificatesSchema, PERMISSIONS,
  type MedicalCertificate, type MemberCertificates, type MemberToday, type PendingCertificates, type ReviewCertificateInput,
} from '@shapeiro/contracts';
import { ApiException } from '../../common/exceptions/api.exception';
import type { AuthenticatedUser } from '../../common/types/request-context';
import { addMonths, businessDateOf, expiryInstant, startOfBusinessDay } from '../../common/utils/business-time';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { BusinessRulesService } from '../business-rules/business-rules.service';
import type { MutationMeta } from '../members/members.service';
import { LocalStorageService } from '../storage/local-storage.service';
import { EXTENSION_BY_MIME, sniffMediaType } from '../storage/media-signature';
import { MediaUrlService } from '../storage/media-url.service';

const CATEGORY = 'MEDICAL_CERTIFICATE' as const;
const PENDING_LIST = 100;
const invalid = (field: string, message: string) => new ApiException(HttpStatus.BAD_REQUEST, 'VALIDATION_ERROR', message, [{ field, code: 'invalid', message }]);

@Injectable()
export class CertificatesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rules: BusinessRulesService,
    private readonly audit: AuditService,
    private readonly storage: LocalStorageService,
    private readonly urls: MediaUrlService,
  ) {}

  private async timezone(organizationId: string): Promise<string> {
    return (await this.prisma.organization.findUniqueOrThrow({ where: { id: organizationId }, select: { timezone: true } })).timezone;
  }

  private serialize(row: MemberDocument, tz: string): MedicalCertificate {
    return {
      id: row.id, status: row.status === 'EXPIRED' ? 'APPROVED' : row.status, fileUrl: this.urls.signedPath(row.id, undefined, 'member-document'), isPdf: row.mimeType === 'application/pdf',
      issuedOn: row.issuedAt ? businessDateOf(row.issuedAt, tz) : null, expiresOn: row.expiresAt ? businessDateOf(row.expiresAt, tz) : null,
      sentAt: row.createdAt.toISOString(), sentByMember: row.uploadedByUserId === null, rejectionReason: row.status === 'REJECTED' ? row.notes : null,
    };
  }

  async forMember(organizationId: string, memberId: string): Promise<MemberCertificates> {
    const [tz, rules, member, rows] = await Promise.all([
      this.timezone(organizationId), this.rules.resolve(organizationId),
      this.prisma.member.findFirst({ where: { organizationId, id: memberId, deletedAt: null }, select: { id: true } }),
      this.prisma.memberDocument.findMany({ where: { organizationId, memberId, category: CATEGORY, deletedAt: null }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 20 }),
    ]);
    if (!member) throw new ApiException(HttpStatus.NOT_FOUND, 'NOT_FOUND', 'Aluno não encontrado.');
    const items = rows.map((r) => this.serialize(r, tz));
    return MemberCertificatesSchema.parse({ required: rules.requireValidMedicalCertificate, ...certificateSituation(items, businessDateOf(new Date(), tz)), items });
  }

  /** O que o app mostra no início: recusado sempre; falta, vencido e perto de vencer só quando a academia exige. */
  async noticeFor(organizationId: string, memberId: string): Promise<MemberToday['certificateNotice']> {
    const { required, situation, validUntil } = await this.forMember(organizationId, memberId);
    if (situation === 'REJECTED' || (required && ['MISSING', 'EXPIRED', 'EXPIRING', 'PENDING'].includes(situation))) return { situation, validUntil };
    return null;
  }

  private async store(organizationId: string, declaredType: string | undefined, body: unknown): Promise<{ mimeType: string; storageKey: string; sizeBytes: number; checksumSha256: string }> {
    if (!Buffer.isBuffer(body) || body.length === 0) throw invalid('file', 'Envie a foto ou o PDF do atestado.');
    const declared = (declaredType ?? '').split(';')[0]!.trim().toLowerCase();
    const mimeType = sniffMediaType(body);
    if (!mimeType || mimeType !== declared || !(CERTIFICATE_TYPES as readonly string[]).includes(mimeType)) {
      throw new ApiException(HttpStatus.UNSUPPORTED_MEDIA_TYPE, 'VALIDATION_ERROR', 'Arquivo não aceito. Use foto (JPG, PNG ou WebP) ou PDF.',
        [{ field: 'file', code: 'invalid_type', message: 'O conteúdo do arquivo não é uma foto nem um PDF.' }]);
    }
    if (body.length > CERTIFICATE_MAX_BYTES) {
      throw new ApiException(HttpStatus.PAYLOAD_TOO_LARGE, 'VALIDATION_ERROR', `Arquivo grande demais (máximo ${CERTIFICATE_MAX_BYTES / 1024 / 1024} MB).`);
    }
    const storageKey = `org/${organizationId}/documents/${randomUUID()}.${EXTENSION_BY_MIME[mimeType]}`;
    await this.storage.put(storageKey, body);
    return { mimeType, storageKey, sizeBytes: body.length, checksumSha256: createHash('sha256').update(body).digest('hex') };
  }

  private checkIssued(issuedOn: string, today: string): void {
    if (Number.isNaN(Date.parse(`${issuedOn}T00:00:00Z`)) || issuedOn > today) throw invalid('issuedOn', 'A data do atestado não pode ser no futuro.');
    if (addMonths(issuedOn, CERTIFICATE_VALID_MONTHS) < today) throw invalid('issuedOn', `Este atestado tem mais de ${CERTIFICATE_VALID_MONTHS} meses. Envie um mais novo.`);
  }

  /** O aluno manda pelo app. O envio anterior que ainda não foi aprovado sai do lugar, com o arquivo. */
  async sendFromMember(organizationId: string, memberId: string, issuedOn: string, type: string | undefined, body: unknown, meta: MutationMeta): Promise<MemberCertificates> {
    const tz = await this.timezone(organizationId);
    this.checkIssued(issuedOn, businessDateOf(new Date(), tz));
    const file = await this.store(organizationId, type, body);
    let replaced: { id: string; storageKey: string }[] = [];
    let id: string;
    try {
      id = await this.prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM members WHERE organization_id = ${organizationId} AND id = ${memberId} FOR UPDATE`;
        replaced = await tx.memberDocument.findMany({
          where: { organizationId, memberId, category: CATEGORY, deletedAt: null, status: { in: ['PENDING_REVIEW', 'REJECTED'] }, uploadedByUserId: null }, select: { id: true, storageKey: true },
        });
        await tx.memberDocument.updateMany({ where: { organizationId, id: { in: replaced.map((r) => r.id) } }, data: { deletedAt: new Date() } });
        return (await tx.memberDocument.create({ data: {
          organizationId, memberId, category: CATEGORY, title: 'Atestado médico', fileName: `atestado.${EXTENSION_BY_MIME[file.mimeType]}`, ...file,
          status: 'PENDING_REVIEW', issuedAt: startOfBusinessDay(issuedOn, tz),
          consentAcceptedAt: new Date(), consentVersion: CERTIFICATE_CONSENT_VERSION, consentIpAddress: meta.ipAddress ?? null,
        } })).id;
      });
    } catch (error) {
      await this.storage.remove(file.storageKey);
      throw error;
    }
    for (const old of replaced) await this.storage.remove(old.storageKey);
    await this.audit.record({ organizationId, actorUserId: null, action: 'certificate.sent', resourceType: 'member_document', resourceId: id, metadata: { memberId, by: 'member' }, ...meta });
    return this.forMember(organizationId, memberId);
  }

  /** A recepção guarda o atestado entregue no balcão. Quem pode conferir já grava como aprovado. */
  async sendFromTeam(organizationId: string, user: AuthenticatedUser, memberId: string, dates: { issuedOn: string; expiresOn: string }, type: string | undefined, body: unknown,
    meta: MutationMeta): Promise<MemberCertificates> {
    const tz = await this.timezone(organizationId);
    const today = businessDateOf(new Date(), tz);
    this.checkIssued(dates.issuedOn, today);
    if (dates.expiresOn < today) throw invalid('expiresOn', 'A validade precisa ser de hoje em diante.');
    if (!(await this.prisma.member.count({ where: { organizationId, id: memberId, deletedAt: null } }))) throw new ApiException(HttpStatus.NOT_FOUND, 'NOT_FOUND', 'Aluno não encontrado.');
    const file = await this.store(organizationId, type, body);
    const approved = user.permissions.includes(PERMISSIONS.DOCUMENTS_APPROVE);
    try {
      const row = await this.prisma.memberDocument.create({ data: {
        organizationId, memberId, uploadedByUserId: user.userId, category: CATEGORY, title: 'Atestado médico', fileName: `atestado.${EXTENSION_BY_MIME[file.mimeType]}`, ...file,
        status: approved ? 'APPROVED' : 'PENDING_REVIEW', issuedAt: startOfBusinessDay(dates.issuedOn, tz), expiresAt: expiryInstant(dates.expiresOn, tz),
      } });
      await this.audit.record({ organizationId, actorUserId: user.userId, action: approved ? 'certificate.approved' : 'certificate.sent', resourceType: 'member_document', resourceId: row.id,
        metadata: { memberId, by: 'team', expiresOn: dates.expiresOn }, ...meta });
    } catch (error) {
      await this.storage.remove(file.storageKey);
      throw error;
    }
    return this.forMember(organizationId, memberId);
  }

  async pending(organizationId: string): Promise<PendingCertificates> {
    const where = { organizationId, category: CATEGORY, status: 'PENDING_REVIEW' as const, deletedAt: null, member: { deletedAt: null } };
    const [tz, total, rows] = await Promise.all([
      this.timezone(organizationId), this.prisma.memberDocument.count({ where }),
      this.prisma.memberDocument.findMany({ where, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], take: PENDING_LIST, include: { member: { select: { id: true, fullName: true, socialName: true } } } }),
    ]);
    return PendingCertificatesSchema.parse({ total, items: rows.map((r) => ({ ...this.serialize(r, tz), member: { id: r.member.id, name: r.member.socialName || r.member.fullName } })) });
  }

  private async find(organizationId: string, id: string): Promise<MemberDocument> {
    const row = await this.prisma.memberDocument.findFirst({ where: { organizationId, id, category: CATEGORY, deletedAt: null } });
    if (!row) throw new ApiException(HttpStatus.NOT_FOUND, 'NOT_FOUND', 'Atestado não encontrado.');
    return row;
  }

  async review(organizationId: string, user: AuthenticatedUser, id: string, input: ReviewCertificateInput, meta: MutationMeta): Promise<MemberCertificates> {
    const [row, tz] = await Promise.all([this.find(organizationId, id), this.timezone(organizationId)]);
    if (input.decision === 'APPROVE' && input.expiresOn < businessDateOf(new Date(), tz)) throw invalid('expiresOn', 'A validade precisa ser de hoje em diante.');
    // Só o que ainda está em conferência muda: duas pessoas decidindo ao mesmo tempo não se atropelam
    const changed = await this.prisma.memberDocument.updateMany({
      where: { organizationId, id, status: 'PENDING_REVIEW', deletedAt: null },
      data: input.decision === 'APPROVE' ? { status: 'APPROVED', expiresAt: expiryInstant(input.expiresOn, tz), notes: null } : { status: 'REJECTED', notes: input.reason },
    });
    if (!changed.count) throw new ApiException(HttpStatus.CONFLICT, 'CONFLICT', 'Este atestado já foi conferido.');
    await this.audit.record({ organizationId, actorUserId: user.userId, action: input.decision === 'APPROVE' ? 'certificate.approved' : 'certificate.rejected',
      resourceType: 'member_document', resourceId: id, metadata: { memberId: row.memberId, ...(input.decision === 'APPROVE' ? { expiresOn: input.expiresOn } : {}) }, ...meta });
    return this.forMember(organizationId, row.memberId);
  }

  /** Apaga o arquivo do disco; fica só o registro de que existiu. */
  async remove(organizationId: string, user: AuthenticatedUser, id: string, meta: MutationMeta): Promise<MemberCertificates> {
    const row = await this.find(organizationId, id);
    await this.prisma.memberDocument.update({ where: { id: row.id }, data: { deletedAt: new Date() } });
    await this.storage.remove(row.storageKey);
    await this.audit.record({ organizationId, actorUserId: user.userId, action: 'certificate.deleted', resourceType: 'member_document', resourceId: id, metadata: { memberId: row.memberId }, ...meta });
    return this.forMember(organizationId, row.memberId);
  }

  findFile(id: string) {
    return this.prisma.memberDocument.findFirst({ where: { id, deletedAt: null }, select: { storageKey: true, mimeType: true, fileName: true } });
  }
}
