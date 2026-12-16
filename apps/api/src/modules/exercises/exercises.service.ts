import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  EXERCISE_MEDIA_MAX_BYTES, EXERCISE_MEDIA_MAX_PER_EXERCISE, EXERCISE_MEDIA_TYPES, ExerciseSchema, ExerciseCreditSchema,
  ExerciseListQuerySchema, type CreateExerciseInput, type Exercise, type ExerciseListResponse, type UpdateExerciseInput,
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
import { searchTextOf } from './exercise-catalog';

const INCLUDE = { media: { orderBy: [{ position: 'asc' }, { createdAt: 'asc' }] } } as const satisfies Prisma.ExerciseInclude;
type ExerciseRow = Prisma.ExerciseGetPayload<{ include: typeof INCLUDE }>;
type ListQuery = z.output<typeof ExerciseListQuerySchema>;

const credit = (value: Prisma.JsonValue | null) => {
  const parsed = ExerciseCreditSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
};
const notFound = () => new ApiException(HttpStatus.NOT_FOUND, 'NOT_FOUND', 'Exercício não encontrado.');

@Injectable()
export class ExercisesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly storage: LocalStorageService,
    private readonly urls: MediaUrlService,
  ) {}

  serialize(row: ExerciseRow): Exercise {
    return ExerciseSchema.parse({
      id: row.id, source: row.source, name: row.name, nameEn: row.nameEn, category: row.category,
      primaryMuscles: row.primaryMuscles, secondaryMuscles: row.secondaryMuscles, equipment: row.equipment,
      instructions: row.instructions, credit: credit(row.credit), isActive: row.isActive,
      createdByUserId: row.createdByUserId, createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString(),
      media: row.media.map((media) => ({
        id: media.id, kind: media.kind, mimeType: media.mimeType, sizeBytes: media.sizeBytes, position: media.position,
        credit: credit(media.credit),
        url: row.source === 'CATALOG' ? `/exercicios/${media.storageKey}` : this.urls.signedPath(media.id),
      })),
    });
  }

  /** Catálogo (sem academia) + exercícios da própria academia. */
  private visible(organizationId: string): Prisma.ExerciseWhereInput {
    return { deletedAt: null, OR: [{ source: 'CATALOG', organizationId: null }, { source: 'CUSTOM', organizationId }] };
  }

  async list(organizationId: string, query: ListQuery): Promise<ExerciseListResponse> {
    const and: Prisma.ExerciseWhereInput[] = [this.visible(organizationId)];
    if (query.includeInactive !== 'true') and.push({ isActive: true });
    if (query.category) and.push({ category: query.category });
    if (query.source) and.push({ source: query.source });
    if (query.muscle) and.push({ OR: [{ primaryMuscles: { has: query.muscle } }, { secondaryMuscles: { has: query.muscle } }] });
    if (query.equipment?.length) and.push({ equipment: { hasSome: query.equipment } });
    for (const word of searchTextOf(query.q).split(/\s+/).filter(Boolean)) and.push({ searchText: { contains: word } });
    const where: Prisma.ExerciseWhereInput = { AND: and };
    const [totalItems, rows] = await this.prisma.$transaction([
      this.prisma.exercise.count({ where }),
      this.prisma.exercise.findMany({
        where, include: INCLUDE, orderBy: [{ media: { _count: 'desc' } }, { searchText: 'asc' }, { id: 'asc' }], // com mídia primeiro
        skip: (query.page - 1) * query.pageSize, take: query.pageSize,
      }),
    ]);
    return {
      items: rows.map((row) => this.serialize(row)),
      meta: { page: query.page, pageSize: query.pageSize, totalItems, totalPages: Math.ceil(totalItems / query.pageSize) },
    };
  }

  /** Vários de uma vez (ex.: as animações da ficha no app do aluno). */
  async many(organizationId: string, ids: string[]): Promise<Exercise[]> {
    if (!ids.length) return [];
    const rows = await this.prisma.exercise.findMany({ where: { AND: [this.visible(organizationId), { id: { in: [...new Set(ids)] } }] }, include: INCLUDE });
    return rows.map((row) => this.serialize(row));
  }

  async get(organizationId: string, id: string): Promise<Exercise> {
    const row = await this.prisma.exercise.findFirst({ where: { AND: [this.visible(organizationId), { id }] }, include: INCLUDE });
    if (!row) throw notFound();
    return this.serialize(row);
  }

  /** Só exercício da própria academia pode ser alterado; o do catálogo é só leitura. */
  private async ownCustom(organizationId: string, id: string) {
    const row = await this.prisma.exercise.findFirst({ where: { AND: [this.visible(organizationId), { id }] }, include: INCLUDE });
    if (!row) throw notFound();
    if (row.source !== 'CUSTOM') {
      throw new ApiException(HttpStatus.FORBIDDEN, 'FORBIDDEN', 'Exercícios do catálogo não podem ser alterados. Cadastre um exercício próprio.');
    }
    return row;
  }

  async create(organizationId: string, user: AuthenticatedUser, input: CreateExerciseInput, meta: MutationMeta): Promise<Exercise> {
    const row = await this.prisma.exercise.create({
      data: {
        organizationId, source: 'CUSTOM', name: input.name, searchText: searchTextOf(input.name), category: input.category,
        primaryMuscles: input.primaryMuscles ?? [], secondaryMuscles: input.secondaryMuscles ?? [], equipment: input.equipment ?? [],
        instructions: input.instructions || null, createdByUserId: user.userId,
      },
      include: INCLUDE,
    });
    await this.audit.record({ organizationId, actorUserId: user.userId, action: 'exercise.created', resourceType: 'exercise',
      resourceId: row.id, metadata: { name: row.name }, ...meta });
    return this.serialize(row);
  }

  async update(organizationId: string, user: AuthenticatedUser, id: string, input: UpdateExerciseInput, meta: MutationMeta): Promise<Exercise> {
    await this.ownCustom(organizationId, id);
    const row = await this.prisma.exercise.update({
      where: { id },
      data: {
        ...input,
        ...(input.name ? { searchText: searchTextOf(input.name) } : {}),
        ...(input.instructions !== undefined ? { instructions: input.instructions || null } : {}),
      },
      include: INCLUDE,
    });
    await this.audit.record({ organizationId, actorUserId: user.userId, action: 'exercise.updated', resourceType: 'exercise',
      resourceId: id, metadata: { fields: Object.keys(input) }, ...meta });
    return this.serialize(row);
  }

  async remove(organizationId: string, user: AuthenticatedUser, id: string, meta: MutationMeta): Promise<void> {
    await this.ownCustom(organizationId, id);
    await this.prisma.exercise.update({ where: { id }, data: { deletedAt: new Date(), isActive: false } });
    await this.audit.record({ organizationId, actorUserId: user.userId, action: 'exercise.deleted', resourceType: 'exercise',
      resourceId: id, ...meta });
  }

  async addMedia(organizationId: string, user: AuthenticatedUser, id: string, declaredType: string | undefined, body: unknown,
    meta: MutationMeta): Promise<Exercise> {
    const exercise = await this.ownCustom(organizationId, id);
    if (!Buffer.isBuffer(body) || body.length === 0) {
      throw new ApiException(HttpStatus.BAD_REQUEST, 'VALIDATION_ERROR', 'Envie o arquivo (imagem, GIF ou vídeo) no corpo da requisição.');
    }
    const declared = (declaredType ?? '').split(';')[0]!.trim().toLowerCase();
    const sniffed = sniffMediaType(body);
    const kind = sniffed ? EXERCISE_MEDIA_TYPES[sniffed as keyof typeof EXERCISE_MEDIA_TYPES] : undefined;
    if (!sniffed || !kind || sniffed !== declared) {
      throw new ApiException(HttpStatus.UNSUPPORTED_MEDIA_TYPE, 'VALIDATION_ERROR',
        'Arquivo não aceito. Use JPG, PNG, WebP, GIF, MP4 ou WebM.',
        [{ field: 'file', code: 'invalid_type', message: 'O conteúdo do arquivo não corresponde a um formato aceito.' }]);
    }
    if (body.length > EXERCISE_MEDIA_MAX_BYTES[kind]) {
      throw new ApiException(HttpStatus.PAYLOAD_TOO_LARGE, 'VALIDATION_ERROR',
        `Arquivo grande demais (máximo ${EXERCISE_MEDIA_MAX_BYTES[kind] / 1024 / 1024} MB).`);
    }
    if (exercise.media.length >= EXERCISE_MEDIA_MAX_PER_EXERCISE) {
      throw new ApiException(HttpStatus.CONFLICT, 'CONFLICT', `Cada exercício aceita até ${EXERCISE_MEDIA_MAX_PER_EXERCISE} arquivos.`);
    }
    const storageKey = `org/${organizationId}/exercises/${randomUUID()}.${EXTENSION_BY_MIME[sniffed]}`;
    await this.storage.put(storageKey, body);
    let mediaId: string;
    try {
      const position = exercise.media.reduce((max, m) => Math.max(max, m.position + 1), 0);
      const media = await this.prisma.exerciseMedia.create({
        data: {
          exerciseId: id, organizationId, kind, mimeType: sniffed, sizeBytes: body.length, position, storageProvider: 'LOCAL',
          storageKey, sha256: createHash('sha256').update(body).digest('hex'), createdByUserId: user.userId,
        },
      });
      mediaId = media.id;
    } catch (error) {
      await this.storage.remove(storageKey);
      throw error;
    }
    await this.audit.record({ organizationId, actorUserId: user.userId, action: 'exercise.media_added', resourceType: 'exercise',
      resourceId: id, metadata: { mediaId, kind, mimeType: sniffed, sizeBytes: body.length }, ...meta });
    return this.get(organizationId, id);
  }

  async removeMedia(organizationId: string, user: AuthenticatedUser, id: string, mediaId: string, meta: MutationMeta): Promise<Exercise> {
    const exercise = await this.ownCustom(organizationId, id);
    const media = exercise.media.find((m) => m.id === mediaId);
    if (!media) throw new ApiException(HttpStatus.NOT_FOUND, 'NOT_FOUND', 'Arquivo não encontrado.');
    await this.prisma.exerciseMedia.delete({ where: { id: media.id } });
    await this.storage.remove(media.storageKey);
    await this.audit.record({ organizationId, actorUserId: user.userId, action: 'exercise.media_removed', resourceType: 'exercise',
      resourceId: id, metadata: { mediaId }, ...meta });
    return this.get(organizationId, id);
  }

  /** Para a rota pública de arquivo (URL assinada): só mídia enviada por academia, de exercício não excluído. */
  async findUploadedMedia(mediaId: string) {
    return this.prisma.exerciseMedia.findFirst({
      where: { id: mediaId, storageProvider: 'LOCAL', organizationId: { not: null }, exercise: { deletedAt: null } },
      select: { storageKey: true, mimeType: true },
    });
  }
}
