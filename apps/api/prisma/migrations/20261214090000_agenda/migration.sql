-- CreateEnum
CREATE TYPE "ClassBookingStatus" AS ENUM ('BOOKED', 'CANCELED', 'ATTENDED', 'NO_SHOW');

-- AlterEnum
ALTER TYPE "ModalityCategory" ADD VALUE 'POWERLIFTING';

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "cref_number" TEXT,
ADD COLUMN     "specialties" "ModalityCategory"[] DEFAULT ARRAY[]::"ModalityCategory"[];

-- CreateTable
CREATE TABLE "class_schedules" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "modality_id" TEXT NOT NULL,
    "instructor_user_id" TEXT NOT NULL,
    "weekday" INTEGER NOT NULL,
    "start_minute" INTEGER NOT NULL,
    "duration_minutes" INTEGER NOT NULL,
    "capacity" INTEGER,
    "room" TEXT,
    "valid_from" DATE NOT NULL,
    "valid_until" DATE,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_by_user_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "class_schedules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "class_occurrences" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "schedule_id" TEXT NOT NULL,
    "class_date" DATE NOT NULL,
    "canceled" BOOLEAN NOT NULL DEFAULT false,
    "reason" TEXT,
    "substitute_instructor_user_id" TEXT,
    "updated_by_user_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "class_occurrences_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "class_bookings" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "schedule_id" TEXT NOT NULL,
    "member_id" TEXT NOT NULL,
    "class_date" DATE NOT NULL,
    "status" "ClassBookingStatus" NOT NULL DEFAULT 'BOOKED',
    "late_cancel" BOOLEAN NOT NULL DEFAULT false,
    "created_by_user_id" TEXT,
    "canceled_at" TIMESTAMP(3),
    "canceled_by_user_id" TEXT,
    "attendance_by_user_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "class_bookings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "class_schedules_organization_id_weekday_idx" ON "class_schedules"("organization_id", "weekday");

-- CreateIndex
CREATE INDEX "class_schedules_organization_id_instructor_user_id_idx" ON "class_schedules"("organization_id", "instructor_user_id");

-- CreateIndex
CREATE UNIQUE INDEX "class_schedules_organization_id_id_key" ON "class_schedules"("organization_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "class_occurrences_organization_id_schedule_id_class_date_key" ON "class_occurrences"("organization_id", "schedule_id", "class_date");

-- CreateIndex
CREATE INDEX "class_bookings_organization_id_member_id_class_date_idx" ON "class_bookings"("organization_id", "member_id", "class_date");

-- CreateIndex
CREATE INDEX "class_bookings_organization_id_schedule_id_class_date_idx" ON "class_bookings"("organization_id", "schedule_id", "class_date");

-- CreateIndex
CREATE UNIQUE INDEX "class_bookings_organization_id_schedule_id_class_date_membe_key" ON "class_bookings"("organization_id", "schedule_id", "class_date", "member_id");

-- AddForeignKey
ALTER TABLE "class_schedules" ADD CONSTRAINT "class_schedules_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "class_schedules" ADD CONSTRAINT "class_schedules_organization_id_modality_id_fkey" FOREIGN KEY ("organization_id", "modality_id") REFERENCES "modalities"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "class_schedules" ADD CONSTRAINT "class_schedules_organization_id_instructor_user_id_fkey" FOREIGN KEY ("organization_id", "instructor_user_id") REFERENCES "users"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "class_occurrences" ADD CONSTRAINT "class_occurrences_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "class_occurrences" ADD CONSTRAINT "class_occurrences_organization_id_schedule_id_fkey" FOREIGN KEY ("organization_id", "schedule_id") REFERENCES "class_schedules"("organization_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "class_occurrences" ADD CONSTRAINT "class_occurrences_organization_id_substitute_instructor_us_fkey" FOREIGN KEY ("organization_id", "substitute_instructor_user_id") REFERENCES "users"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "class_bookings" ADD CONSTRAINT "class_bookings_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "class_bookings" ADD CONSTRAINT "class_bookings_organization_id_schedule_id_fkey" FOREIGN KEY ("organization_id", "schedule_id") REFERENCES "class_schedules"("organization_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "class_bookings" ADD CONSTRAINT "class_bookings_organization_id_member_id_fkey" FOREIGN KEY ("organization_id", "member_id") REFERENCES "members"("organization_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Travas da agenda no banco (a API valida antes; isto impede dado torto por outro caminho)
ALTER TABLE "class_schedules"
  ADD CONSTRAINT "class_schedules_weekday_check" CHECK ("weekday" BETWEEN 0 AND 6),
  ADD CONSTRAINT "class_schedules_start_check" CHECK ("start_minute" BETWEEN 0 AND 1439),
  ADD CONSTRAINT "class_schedules_duration_check" CHECK ("duration_minutes" BETWEEN 15 AND 240),
  ADD CONSTRAINT "class_schedules_capacity_check" CHECK ("capacity" IS NULL OR "capacity" BETWEEN 1 AND 200),
  ADD CONSTRAINT "class_schedules_period_check" CHECK ("valid_until" IS NULL OR "valid_until" >= "valid_from");
