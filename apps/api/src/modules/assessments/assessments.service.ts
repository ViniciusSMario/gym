import { HttpStatus, Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import {
  AnamnesisSchema, ASSESSMENT_PHOTO_MAX_BYTES, ASSESSMENT_PHOTO_TYPES, AssessmentSchema, ageOnDate, bodyComposition,
  type Assessment, type AssessmentListResponse, type BodySite, type CreateAssessmentSchema, type PhotoPose,
  type SaveAssessmentSchema, type SkinfoldSite,
} from '@shapeiro/contracts';
import { createHash, randomUUID } from 'node:crypto';
import type { z } from 'zod';
import { ApiException } from '../../common/exceptions/api.exception';
import type { AuthenticatedUser } from '../../common/types/request-context';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import type { MutationMeta } from '../members/members.service';
import { LocalStorageService } from '../storage/local-storage.service';
import { EXTENSION_BY_MIME, sniffMediaType } from '../storage/media-signature';
import { MediaUrlService } from '../storage/media-url.service';

type SaveInput = z.output<typeof SaveAssessmentSchema>;
type CreateInput = z.output<typeof CreateAssessmentSchema>;
const INCLUDE = { photos: { orderBy: { pose: 'asc' } }, member: { select: { birthDate: true } } } as const satisfies Prisma.PhysicalAssessmentInclude;
type Row = Prisma.PhysicalAssessmentGetPayload<{ include: typeof INCLUDE }>;

const day = (date: Date | null) => (date ? date.toISOString().slice(0, 10) : null);
const scaled = (value: number | null, factor: number) => (value === null ? null : Math.round(value * factor));
const unscaled = (value: number | null, factor: number) => (value === null ? null : value / factor);
/** { SITE: número } ↔ { SITE: inteiro escalado } */
const scaleMap = (map: Record<string, number>, factor: number) =>
  Object.fromEntries(Object.entries(map).map(([k, v]) => [k, Math.round(v * factor)]));
const unscaleMap = (json: Prisma.JsonValue, factor: number): Record<string, number> =>
  json && typeof json === 'object' && !Array.isArray(json)
    ? Object.fromEntries(Object.entries(json).filter(([, v]) => typeof v === 'number').map(([k, v]) => [k, (v as number) / factor]))
    : {};
const notFound = (what = 'Avaliação') => new ApiException(HttpStatus.NOT_FOUND, 'NOT_FOUND', `${what} não encontrada.`);

@Injectable()
export class AssessmentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly storage: LocalStorageService,
    private readonly urls: MediaUrlService,
  ) {}

  private async serialize(rows: Row[]): Promise<Assessment[]> {
    const ids = [...new Set(rows.map((r) => r.assessedByUserId).filter((id): id is string => Boolean(id)))];
    const users = ids.length ? await this.prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, fullName: true, displayName: true } }) : [];
    const names = new Map(users.map((u) => [u.id, u.displayName || u.fullName]));
    return rows.map((row) => {
      const assessedOn = day(row.assessedOn)!;
      const birth = day(row.member.birthDate);
      const age = birth ? ageOnDate(birth, assessedOn) : null;
      const weightKg = unscaled(row.weightGrams, 1000);
      const heightCm = unscaled(row.heightMm, 10);
      const bodyFatPercentInput = unscaled(row.bodyFatTenths, 10);
      const skinfolds = unscaleMap(row.skinfolds, 10) as Partial<Record<SkinfoldSite, number>>;
      const measurements = unscaleMap(row.measurements, 10) as Partial<Record<BodySite, number>>;
      return AssessmentSchema.parse({
        id: row.id, memberId: row.memberId, assessedOn, sex: row.sex, age, weightKg, heightCm,
        restingHeartRate: row.restingHeartRate, systolic: row.systolic, diastolic: row.diastolic, protocol: row.protocol,
        bodyFatPercentInput, skinfolds, measurements,
        anamnesis: AnamnesisSchema.parse(row.anamnesis ?? {}),
        notes: row.notes,
        composition: bodyComposition({ sex: row.sex, age, weightKg, heightCm, protocol: row.protocol, bodyFatPercentInput, skinfolds, measurements }),
        photos: row.photos.map((p) => ({
          id: p.id, pose: p.pose, url: this.urls.signedPath(p.id, undefined, 'assessment-photo'), createdAt: p.createdAt.toISOString(),
        })),
        assessedByName: row.assessedByUserId ? names.get(row.assessedByUserId) ?? null : null,
        createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString(),
      });
    });
  }

  private async find(organizationId: string, id: string): Promise<Row> {
    const row = await this.prisma.physicalAssessment.findFirst({ where: { organizationId, id }, include: INCLUDE });
    if (!row) throw notFound();
    return row;
  }

  async get(organizationId: string, id: string): Promise<Assessment> {
    return (await this.serialize([await this.find(organizationId, id)]))[0]!;
  }

  private async assertMember(organizationId: string, memberId: string): Promise<void> {
    const member = await this.prisma.member.findFirst({ where: { organizationId, id: memberId, deletedAt: null }, select: { id: true } });
    if (!member) {
      throw new ApiException(HttpStatus.BAD_REQUEST, 'VALIDATION_ERROR', 'Aluno não encontrado.',
        [{ field: 'memberId', code: 'invalid_member', message: 'Aluno não encontrado.' }]);
    }
  }

  async list(organizationId: string, memberId: string, limit: number): Promise<AssessmentListResponse> {
    await this.assertMember(organizationId, memberId);
    const rows = await this.prisma.physicalAssessment.findMany({
      where: { organizationId, memberId }, include: INCLUDE, orderBy: [{ assessedOn: 'desc' }, { createdAt: 'desc' }], take: limit,
    });
    return { items: await this.serialize(rows) };
  }

  private data(input: SaveInput, userId: string) {
    // Aceita até 1 dia à frente por causa de fuso; data futura de verdade é erro de digitação.
    const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
    if (input.assessedOn > tomorrow) {
      throw new ApiException(HttpStatus.BAD_REQUEST, 'VALIDATION_ERROR', 'A avaliação não pode ter data no futuro.',
        [{ field: 'assessedOn', code: 'future', message: 'Use a data em que a avaliação foi feita.' }]);
    }
    return {
      assessedOn: new Date(`${input.assessedOn}T00:00:00.000Z`), sex: input.sex,
      weightGrams: scaled(input.weightKg, 1000), heightMm: scaled(input.heightCm, 10),
      restingHeartRate: input.restingHeartRate, systolic: input.systolic, diastolic: input.diastolic, protocol: input.protocol,
      bodyFatTenths: scaled(input.bodyFatPercentInput, 10),
      skinfolds: scaleMap(input.skinfolds, 10), measurements: scaleMap(input.measurements, 10),
      anamnesis: input.anamnesis as Prisma.InputJsonValue, notes: input.notes, updatedByUserId: userId,
    };
  }

  async create(organizationId: string, user: AuthenticatedUser, input: CreateInput, meta: MutationMeta): Promise<Assessment> {
    await this.assertMember(organizationId, input.memberId);
    const row = await this.prisma.physicalAssessment.create({
      data: { organizationId, memberId: input.memberId, assessedByUserId: user.userId, ...this.data(input, user.userId) },
    });
    await this.audit.record({ organizationId, actorUserId: user.userId, action: 'assessment.created', resourceType: 'physical_assessment',
      resourceId: row.id, metadata: { memberId: input.memberId, assessedOn: input.assessedOn }, ...meta });
    return this.get(organizationId, row.id);
  }

  async save(organizationId: string, user: AuthenticatedUser, id: string, input: SaveInput, meta: MutationMeta): Promise<Assessment> {
    await this.find(organizationId, id);
    await this.prisma.physicalAssessment.update({ where: { id }, data: this.data(input, user.userId) });
    await this.audit.record({ organizationId, actorUserId: user.userId, action: 'assessment.updated', resourceType: 'physical_assessment',
      resourceId: id, metadata: { assessedOn: input.assessedOn }, ...meta });
    return this.get(organizationId, id);
  }

  /** Exclusão definitiva: avaliação e fotos (arquivos inclusive), porque são dados de saúde. */
  async remove(organizationId: string, user: AuthenticatedUser, id: string, meta: MutationMeta): Promise<void> {
    const row = await this.find(organizationId, id);
    await this.prisma.physicalAssessment.delete({ where: { id } });
    await Promise.all(row.photos.map((p) => this.storage.remove(p.storageKey)));
    await this.audit.record({ organizationId, actorUserId: user.userId, action: 'assessment.deleted', resourceType: 'physical_assessment',
      resourceId: id, metadata: { memberId: row.memberId, photos: row.photos.length }, ...meta });
  }

  /** Uma foto por pose (frente, lado, costas); enviar de novo troca a anterior. */
  async addPhoto(organizationId: string, user: AuthenticatedUser, id: string, pose: PhotoPose, declaredType: string | undefined,
    body: unknown, meta: MutationMeta): Promise<Assessment> {
    const row = await this.find(organizationId, id);
    if (!Buffer.isBuffer(body) || body.length === 0) {
      throw new ApiException(HttpStatus.BAD_REQUEST, 'VALIDATION_ERROR', 'Envie a foto no corpo da requisição.');
    }
    const declared = (declaredType ?? '').split(';')[0]!.trim().toLowerCase();
    const sniffed = sniffMediaType(body);
    if (!sniffed || sniffed !== declared || !(ASSESSMENT_PHOTO_TYPES as readonly string[]).includes(sniffed)) {
      throw new ApiException(HttpStatus.UNSUPPORTED_MEDIA_TYPE, 'VALIDATION_ERROR', 'Foto não aceita. Use JPG, PNG ou WebP.',
        [{ field: 'file', code: 'invalid_type', message: 'O conteúdo do arquivo não corresponde a uma foto JPG, PNG ou WebP.' }]);
    }
    if (body.length > ASSESSMENT_PHOTO_MAX_BYTES) {
      throw new ApiException(HttpStatus.PAYLOAD_TOO_LARGE, 'VALIDATION_ERROR', `Foto grande demais (máximo ${ASSESSMENT_PHOTO_MAX_BYTES / 1024 / 1024} MB).`);
    }
    const storageKey = `org/${organizationId}/assessments/${randomUUID()}.${EXTENSION_BY_MIME[sniffed]}`;
    await this.storage.put(storageKey, body);
    const previous = row.photos.find((p) => p.pose === pose);
    let photoId: string;
    try {
      const photo = await this.prisma.$transaction(async (tx) => {
        if (previous) await tx.assessmentPhoto.delete({ where: { id: previous.id } });
        return tx.assessmentPhoto.create({
          data: {
            organizationId, assessmentId: id, pose, mimeType: sniffed, sizeBytes: body.length, storageKey,
            sha256: createHash('sha256').update(body).digest('hex'), createdByUserId: user.userId,
          },
        });
      });
      photoId = photo.id;
    } catch (error) {
      await this.storage.remove(storageKey);
      throw error;
    }
    if (previous) await this.storage.remove(previous.storageKey);
    await this.audit.record({ organizationId, actorUserId: user.userId, action: 'assessment.photo_added', resourceType: 'physical_assessment',
      resourceId: id, metadata: { photoId, pose, replaced: Boolean(previous), sizeBytes: body.length }, ...meta });
    return this.get(organizationId, id);
  }

  async removePhoto(organizationId: string, user: AuthenticatedUser, id: string, photoId: string, meta: MutationMeta): Promise<Assessment> {
    const row = await this.find(organizationId, id);
    const photo = row.photos.find((p) => p.id === photoId);
    if (!photo) throw notFound('Foto');
    await this.prisma.assessmentPhoto.delete({ where: { id: photoId } });
    await this.storage.remove(photo.storageKey);
    await this.audit.record({ organizationId, actorUserId: user.userId, action: 'assessment.photo_removed', resourceType: 'physical_assessment',
      resourceId: id, metadata: { photoId, pose: photo.pose }, ...meta });
    return this.get(organizationId, id);
  }

  findPhoto(photoId: string) {
    return this.prisma.assessmentPhoto.findUnique({ where: { id: photoId }, select: { storageKey: true, mimeType: true } });
  }
}
