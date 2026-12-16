-- CreateEnum
CREATE TYPE "AssessmentSex" AS ENUM ('FEMALE', 'MALE');

-- CreateEnum
CREATE TYPE "BodyFatProtocol" AS ENUM ('NONE', 'POLLOCK_3', 'POLLOCK_7', 'BIOIMPEDANCE');

-- CreateEnum
CREATE TYPE "PhotoPose" AS ENUM ('FRONT', 'SIDE', 'BACK');

-- CreateTable
CREATE TABLE "physical_assessments" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "member_id" TEXT NOT NULL,
    "assessed_on" DATE NOT NULL,
    "sex" "AssessmentSex" NOT NULL,
    "weight_grams" INTEGER,
    "height_mm" INTEGER,
    "resting_heart_rate" INTEGER,
    "systolic" INTEGER,
    "diastolic" INTEGER,
    "protocol" "BodyFatProtocol" NOT NULL DEFAULT 'NONE',
    "body_fat_tenths" INTEGER,
    "skinfolds" JSONB NOT NULL DEFAULT '{}',
    "measurements" JSONB NOT NULL DEFAULT '{}',
    "anamnesis" JSONB NOT NULL DEFAULT '{}',
    "notes" TEXT,
    "assessed_by_user_id" TEXT,
    "updated_by_user_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "physical_assessments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assessment_photos" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "assessment_id" TEXT NOT NULL,
    "pose" "PhotoPose" NOT NULL,
    "mime_type" TEXT NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "storage_key" TEXT NOT NULL,
    "sha256" TEXT NOT NULL,
    "created_by_user_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "assessment_photos_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "physical_assessments_organization_id_member_id_assessed_on_idx" ON "physical_assessments"("organization_id", "member_id", "assessed_on");

-- CreateIndex
CREATE UNIQUE INDEX "physical_assessments_organization_id_id_key" ON "physical_assessments"("organization_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "assessment_photos_storage_key_key" ON "assessment_photos"("storage_key");

-- CreateIndex
CREATE UNIQUE INDEX "assessment_photos_assessment_id_pose_key" ON "assessment_photos"("assessment_id", "pose");

-- AddForeignKey
ALTER TABLE "physical_assessments" ADD CONSTRAINT "physical_assessments_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "physical_assessments" ADD CONSTRAINT "physical_assessments_organization_id_member_id_fkey" FOREIGN KEY ("organization_id", "member_id") REFERENCES "members"("organization_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assessment_photos" ADD CONSTRAINT "assessment_photos_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assessment_photos" ADD CONSTRAINT "assessment_photos_organization_id_assessment_id_fkey" FOREIGN KEY ("organization_id", "assessment_id") REFERENCES "physical_assessments"("organization_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Valores válidos (a API já valida; o banco garante).
ALTER TABLE "physical_assessments" ADD CONSTRAINT "physical_assessments_values_check" CHECK (
  ("weight_grams" IS NULL OR "weight_grams" BETWEEN 20000 AND 400000)
  AND ("height_mm" IS NULL OR "height_mm" BETWEEN 800 AND 2500)
  AND ("resting_heart_rate" IS NULL OR "resting_heart_rate" BETWEEN 25 AND 220)
  AND ("body_fat_tenths" IS NULL OR "body_fat_tenths" BETWEEN 20 AND 700)
  AND (("systolic" IS NULL AND "diastolic" IS NULL) OR ("systolic" > "diastolic" AND "diastolic" >= 30 AND "systolic" <= 260))
  AND jsonb_typeof("skinfolds") = 'object' AND jsonb_typeof("measurements") = 'object' AND jsonb_typeof("anamnesis") = 'object'
);
ALTER TABLE "assessment_photos" ADD CONSTRAINT "assessment_photos_size_check" CHECK ("size_bytes" > 0 AND "size_bytes" <= 8388608);
