-- CreateEnum
CREATE TYPE "ExerciseSource" AS ENUM ('CATALOG', 'CUSTOM');

-- CreateEnum
CREATE TYPE "ExerciseCategory" AS ENUM ('CHEST', 'BACK', 'SHOULDERS', 'ARMS', 'LEGS', 'CALVES', 'ABS', 'CARDIO', 'MOBILITY');

-- CreateEnum
CREATE TYPE "ExerciseMediaKind" AS ENUM ('IMAGE', 'VIDEO');

-- CreateTable
CREATE TABLE "exercises" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT,
    "source" "ExerciseSource" NOT NULL,
    "external_id" TEXT,
    "name" TEXT NOT NULL,
    "name_en" TEXT,
    "search_text" TEXT NOT NULL,
    "category" "ExerciseCategory" NOT NULL,
    "primary_muscles" TEXT[],
    "secondary_muscles" TEXT[],
    "equipment" TEXT[],
    "instructions" TEXT,
    "credit" JSONB,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_by_user_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "exercises_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "exercise_media" (
    "id" TEXT NOT NULL,
    "exercise_id" TEXT NOT NULL,
    "organization_id" TEXT,
    "kind" "ExerciseMediaKind" NOT NULL,
    "mime_type" TEXT NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,
    "storage_provider" "StorageDriver",
    "storage_key" TEXT NOT NULL,
    "sha256" TEXT,
    "credit" JSONB,
    "created_by_user_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "exercise_media_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "exercises_external_id_key" ON "exercises"("external_id");

-- CreateIndex
CREATE INDEX "exercises_organization_id_deleted_at_idx" ON "exercises"("organization_id", "deleted_at");

-- CreateIndex
CREATE INDEX "exercises_category_idx" ON "exercises"("category");

-- CreateIndex
CREATE INDEX "exercise_media_exercise_id_position_idx" ON "exercise_media"("exercise_id", "position");

-- CreateIndex
CREATE INDEX "exercise_media_organization_id_idx" ON "exercise_media"("organization_id");

-- CreateIndex
CREATE UNIQUE INDEX "exercise_media_exercise_id_storage_key_key" ON "exercise_media"("exercise_id", "storage_key");

-- AddForeignKey
ALTER TABLE "exercises" ADD CONSTRAINT "exercises_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "exercise_media" ADD CONSTRAINT "exercise_media_exercise_id_fkey" FOREIGN KEY ("exercise_id") REFERENCES "exercises"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "exercise_media" ADD CONSTRAINT "exercise_media_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Catálogo não tem academia; exercício do professor sempre tem.
ALTER TABLE "exercises" ADD CONSTRAINT "exercises_source_org_check" CHECK (
  ("source" = 'CATALOG' AND "organization_id" IS NULL) OR ("source" = 'CUSTOM' AND "organization_id" IS NOT NULL)
);
ALTER TABLE "exercise_media" ADD CONSTRAINT "exercise_media_size_check" CHECK ("size_bytes" >= 0);
