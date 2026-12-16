import type { Prisma, PrismaClient } from '@prisma/client';
import { EquipmentSchema, ExerciseCategorySchema, ExerciseCreditSchema, MuscleSchema } from '@shapeiro/contracts';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { z } from 'zod';

/** Texto de busca: minúsculas, sem acento. */
export function searchTextOf(...parts: Array<string | null | undefined>): string {
  return parts.filter(Boolean).join(' ').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
}

const CatalogMediaSchema = z.object({
  kind: z.enum(['IMAGE', 'VIDEO']),
  file: z.string().regex(/^[a-z0-9-]+\.(webp|mp4)$/),
  mimeType: z.enum(['image/webp', 'video/mp4']),
  sizeBytes: z.number().int().nonnegative(),
  license: z.string().max(40),
  authors: z.array(z.string().max(200)).max(20),
  sourceUrl: z.string().url(),
  aiGenerated: z.boolean(),
});
const CatalogExerciseSchema = z.object({
  externalId: z.string().regex(/^wger:[0-9a-f-]{36}$/),
  name: z.string().min(2).max(120),
  nameEn: z.string().max(200).nullable(),
  category: ExerciseCategorySchema,
  primaryMuscles: z.array(MuscleSchema),
  secondaryMuscles: z.array(MuscleSchema),
  equipment: z.array(EquipmentSchema),
  credit: ExerciseCreditSchema,
  media: z.array(CatalogMediaSchema),
});
const CatalogFileSchema = z.object({ source: z.string(), generatedAt: z.string(), exercises: z.array(CatalogExerciseSchema) });
export type CatalogExercise = z.infer<typeof CatalogExerciseSchema>;

export function defaultCatalogPath(): string {
  const candidates = [
    resolve(__dirname, '../../../prisma/exercises/catalog.json'),
    resolve(__dirname, '../../../../prisma/exercises/catalog.json'),
    resolve(process.cwd(), 'prisma/exercises/catalog.json'),
    resolve(process.cwd(), 'apps/api/prisma/exercises/catalog.json'),
  ];
  const found = candidates.find((path) => existsSync(path));
  if (!found) throw new Error('Catálogo de exercícios não encontrado (prisma/exercises/catalog.json).');
  return found;
}

export function readCatalog(path = defaultCatalogPath()): CatalogExercise[] {
  return CatalogFileSchema.parse(JSON.parse(readFileSync(path, 'utf8'))).exercises;
}

export interface CatalogImportResult { created: number; updated: number; retired: number; media: number }

/**
 * Sincroniza o catálogo (organizationId nulo) com o arquivo. Idempotente: atualiza pelo externalId,
 * recria as mídias do catálogo e aposenta (deletedAt) o que saiu do arquivo, sem apagar.
 */
export async function importExerciseCatalog(prisma: PrismaClient, exercises = readCatalog()): Promise<CatalogImportResult> {
  const result: CatalogImportResult = { created: 0, updated: 0, retired: 0, media: 0 };
  for (const item of exercises) {
    const data = {
      name: item.name, nameEn: item.nameEn, searchText: searchTextOf(item.name, item.nameEn), category: item.category,
      primaryMuscles: item.primaryMuscles, secondaryMuscles: item.secondaryMuscles, equipment: item.equipment,
      credit: item.credit as Prisma.InputJsonValue, isActive: true, deletedAt: null,
    };
    await prisma.$transaction(async (tx) => {
      const existing = await tx.exercise.findUnique({ where: { externalId: item.externalId }, select: { id: true } });
      const row = existing
        ? await tx.exercise.update({ where: { id: existing.id }, data })
        : await tx.exercise.create({ data: { ...data, source: 'CATALOG', externalId: item.externalId } });
      if (existing) result.updated += 1; else result.created += 1;
      await tx.exerciseMedia.deleteMany({ where: { exerciseId: row.id } });
      await tx.exerciseMedia.createMany({
        data: item.media.map((media, position) => ({
          exerciseId: row.id, kind: media.kind, mimeType: media.mimeType, sizeBytes: media.sizeBytes, position,
          storageKey: media.file,
          credit: { source: 'wger', sourceUrl: media.sourceUrl, license: media.license, authors: media.authors },
        })),
      });
      result.media += item.media.length;
    });
  }
  const retired = await prisma.exercise.updateMany({
    where: { source: 'CATALOG', deletedAt: null, externalId: { notIn: exercises.map((e) => e.externalId) } },
    data: { deletedAt: new Date(), isActive: false },
  });
  result.retired = retired.count;
  return result;
}
