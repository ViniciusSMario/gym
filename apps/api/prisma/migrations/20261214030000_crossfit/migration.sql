-- CreateEnum
CREATE TYPE "WodType" AS ENUM ('FOR_TIME', 'AMRAP', 'EMOM', 'TABATA', 'FREE');

-- CreateEnum
CREATE TYPE "WodScoreType" AS ENUM ('TIME', 'ROUNDS_REPS', 'REPS', 'LOAD', 'NONE');

-- CreateEnum
CREATE TYPE "WodDivision" AS ENUM ('RX', 'SCALED');

-- CreateTable
CREATE TABLE "wods" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "title" TEXT NOT NULL,
    "type" "WodType" NOT NULL,
    "score_type" "WodScoreType" NOT NULL,
    "time_cap_seconds" INTEGER,
    "duration_seconds" INTEGER,
    "interval_seconds" INTEGER,
    "rounds" INTEGER,
    "work_seconds" INTEGER,
    "rest_seconds" INTEGER,
    "description" TEXT NOT NULL,
    "scaled_description" TEXT,
    "benchmark_name" TEXT,
    "benchmark_key" TEXT,
    "notes" TEXT,
    "created_by_user_id" TEXT,
    "updated_by_user_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "wods_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "wod_results" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "wod_id" TEXT NOT NULL,
    "member_id" TEXT NOT NULL,
    "division" "WodDivision" NOT NULL,
    "time_seconds" INTEGER,
    "capped" BOOLEAN NOT NULL DEFAULT false,
    "rounds" INTEGER,
    "reps" INTEGER,
    "load_grams" INTEGER,
    "notes" TEXT,
    "recorded_by_user_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "wod_results_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "wods_organization_id_date_idx" ON "wods"("organization_id", "date");

-- CreateIndex
CREATE INDEX "wods_organization_id_benchmark_key_idx" ON "wods"("organization_id", "benchmark_key");

-- CreateIndex
CREATE UNIQUE INDEX "wods_organization_id_id_key" ON "wods"("organization_id", "id");

-- CreateIndex
CREATE INDEX "wod_results_organization_id_member_id_idx" ON "wod_results"("organization_id", "member_id");

-- CreateIndex
CREATE UNIQUE INDEX "wod_results_wod_id_member_id_key" ON "wod_results"("wod_id", "member_id");

-- AddForeignKey
ALTER TABLE "wods" ADD CONSTRAINT "wods_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wod_results" ADD CONSTRAINT "wod_results_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wod_results" ADD CONSTRAINT "wod_results_organization_id_wod_id_fkey" FOREIGN KEY ("organization_id", "wod_id") REFERENCES "wods"("organization_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wod_results" ADD CONSTRAINT "wod_results_organization_id_member_id_fkey" FOREIGN KEY ("organization_id", "member_id") REFERENCES "members"("organization_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Valores válidos (a API já valida; o banco garante).
ALTER TABLE "wods" ADD CONSTRAINT "wods_times_check" CHECK (
  ("time_cap_seconds" IS NULL OR "time_cap_seconds" BETWEEN 60 AND 7200)
  AND ("duration_seconds" IS NULL OR "duration_seconds" BETWEEN 60 AND 7200)
  AND ("interval_seconds" IS NULL OR "interval_seconds" BETWEEN 10 AND 600)
  AND ("rounds" IS NULL OR "rounds" BETWEEN 1 AND 100)
  AND ("work_seconds" IS NULL OR "work_seconds" BETWEEN 5 AND 600)
  AND ("rest_seconds" IS NULL OR "rest_seconds" BETWEEN 0 AND 600)
);
ALTER TABLE "wods" ADD CONSTRAINT "wods_format_check" CHECK (
  ("type" <> 'AMRAP' OR "duration_seconds" IS NOT NULL)
  AND ("type" <> 'EMOM' OR ("interval_seconds" IS NOT NULL AND "rounds" IS NOT NULL))
  AND ("type" <> 'TABATA' OR ("work_seconds" IS NOT NULL AND "rest_seconds" IS NOT NULL AND "rounds" IS NOT NULL))
);
ALTER TABLE "wod_results" ADD CONSTRAINT "wod_results_values_check" CHECK (
  ("time_seconds" IS NULL OR "time_seconds" BETWEEN 1 AND 7200)
  AND ("rounds" IS NULL OR "rounds" BETWEEN 0 AND 999)
  AND ("reps" IS NULL OR "reps" BETWEEN 0 AND 9999)
  AND ("load_grams" IS NULL OR "load_grams" > 0)
  AND (NOT "capped" OR "time_seconds" IS NULL)
);
