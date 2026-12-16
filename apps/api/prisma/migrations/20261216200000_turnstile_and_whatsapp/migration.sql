-- CreateEnum
CREATE TYPE "AccessDeviceKind" AS ENUM ('CONTROL_ID', 'RELAY', 'SIMULATOR');

-- CreateEnum
CREATE TYPE "AccessCommandType" AS ENUM ('RELEASE', 'ENROLL_FACE', 'ENROLL_CARD', 'FORGET');

-- CreateEnum
CREATE TYPE "AccessCommandStatus" AS ENUM ('PENDING', 'SENT', 'DONE', 'FAILED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "TurnstilePerson" AS ENUM ('MEMBER', 'STAFF', 'VISITOR', 'UNKNOWN');

-- CreateEnum
CREATE TYPE "TurnstileMethod" AS ENUM ('FACE', 'FINGER', 'CARD', 'QR', 'DESK', 'OTHER');

-- CreateEnum
CREATE TYPE "LeadStage" AS ENUM ('NEW', 'TALKING', 'TRIAL', 'VISITED', 'WON', 'LOST');

-- CreateEnum
CREATE TYPE "LeadSource" AS ENUM ('WHATSAPP', 'WALK_IN', 'REFERRAL', 'INSTAGRAM', 'OTHER');

-- CreateEnum
CREATE TYPE "WaDirection" AS ENUM ('IN', 'OUT', 'NOTE');

-- CreateEnum
CREATE TYPE "WaMessageStatus" AS ENUM ('PENDING', 'SENT', 'DELIVERED', 'READ', 'FAILED');

-- CreateTable
CREATE TABLE "access_devices" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "unit_id" TEXT NOT NULL,
    "name" VARCHAR(60) NOT NULL,
    "kind" "AccessDeviceKind" NOT NULL,
    "token_hash" TEXT NOT NULL,
    "entry_side" VARCHAR(16) NOT NULL DEFAULT 'clockwise',
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "last_seen_at" TIMESTAMP(3),
    "device_online" BOOLEAN,
    "device_info" VARCHAR(160),
    "bridge_version" VARCHAR(20),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "access_devices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "access_identities" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "member_id" TEXT,
    "user_id" TEXT,
    "face_at" TIMESTAMP(3),
    "card_number" VARCHAR(32),
    "card_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "access_identities_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "access_commands" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "device_id" TEXT NOT NULL,
    "type" "AccessCommandType" NOT NULL,
    "status" "AccessCommandStatus" NOT NULL DEFAULT 'PENDING',
    "payload" JSONB NOT NULL,
    "error" VARCHAR(300),
    "created_by_user_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMP(3),
    "finished_at" TIMESTAMP(3),

    CONSTRAINT "access_commands_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "turnstile_events" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "device_id" TEXT NOT NULL,
    "external_id" VARCHAR(64) NOT NULL,
    "person" "TurnstilePerson" NOT NULL,
    "member_id" TEXT,
    "user_id" TEXT,
    "person_name" VARCHAR(160),
    "method" "TurnstileMethod" NOT NULL,
    "allowed" BOOLEAN NOT NULL,
    "reason" VARCHAR(300) NOT NULL,
    "access_status" VARCHAR(40),
    "passed" BOOLEAN,
    "offline" BOOLEAN NOT NULL DEFAULT false,
    "at" TIMESTAMP(3) NOT NULL,
    "counted_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "turnstile_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "leads" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "name" VARCHAR(160) NOT NULL,
    "phone" VARCHAR(20),
    "source" "LeadSource" NOT NULL DEFAULT 'WHATSAPP',
    "stage" "LeadStage" NOT NULL DEFAULT 'NEW',
    "interest" VARCHAR(120),
    "notes" VARCHAR(1000),
    "trial_at" TIMESTAMP(3),
    "lost_reason" VARCHAR(160),
    "member_id" TEXT,
    "assigned_user_id" TEXT,
    "stage_changed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_user_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "leads_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "wa_connections" (
    "organization_id" TEXT NOT NULL,
    "wanted" BOOLEAN NOT NULL DEFAULT false,
    "number" VARCHAR(20),
    "connected_at" TIMESTAMP(3),
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "wa_connections_pkey" PRIMARY KEY ("organization_id")
);

-- CreateTable
CREATE TABLE "wa_conversations" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "phone" VARCHAR(20) NOT NULL,
    "phone_key" VARCHAR(12) NOT NULL,
    "jid" VARCHAR(80),
    "name" VARCHAR(160),
    "member_id" TEXT,
    "lead_id" TEXT,
    "assigned_user_id" TEXT,
    "done_at" TIMESTAMP(3),
    "unread" INTEGER NOT NULL DEFAULT 0,
    "last_message_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_preview" VARCHAR(160),
    "last_from_me" BOOLEAN NOT NULL DEFAULT false,
    "opted_out_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "wa_conversations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "wa_messages" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "conversation_id" TEXT NOT NULL,
    "wa_id" VARCHAR(80),
    "direction" "WaDirection" NOT NULL,
    "body" VARCHAR(4000) NOT NULL,
    "status" "WaMessageStatus" NOT NULL DEFAULT 'SENT',
    "error" VARCHAR(300),
    "media_kind" VARCHAR(16),
    "media_key" VARCHAR(200),
    "media_mime" VARCHAR(80),
    "media_name" VARCHAR(160),
    "author_user_id" TEXT,
    "automation_key" VARCHAR(40),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "wa_messages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "wa_quick_replies" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "title" VARCHAR(60) NOT NULL,
    "body" VARCHAR(1000) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "wa_quick_replies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "wa_automations" (
    "organization_id" TEXT NOT NULL,
    "key" VARCHAR(40) NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "template" VARCHAR(1000) NOT NULL,
    "days" INTEGER NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "wa_automations_pkey" PRIMARY KEY ("organization_id","key")
);

-- CreateTable
CREATE TABLE "wa_automation_sends" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "key" VARCHAR(40) NOT NULL,
    "dedupe_key" VARCHAR(120) NOT NULL,
    "phone_key" VARCHAR(12) NOT NULL,
    "person_name" VARCHAR(160) NOT NULL,
    "ok" BOOLEAN NOT NULL DEFAULT false,
    "error" VARCHAR(300),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "wa_automation_sends_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "access_devices_token_hash_key" ON "access_devices"("token_hash");

-- CreateIndex
CREATE INDEX "access_devices_organization_id_deleted_at_idx" ON "access_devices"("organization_id", "deleted_at");

-- CreateIndex
CREATE UNIQUE INDEX "access_devices_organization_id_id_key" ON "access_devices"("organization_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "access_identities_user_id_key" ON "access_identities"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "access_identities_organization_id_number_key" ON "access_identities"("organization_id", "number");

-- CreateIndex
CREATE UNIQUE INDEX "access_identities_organization_id_member_id_key" ON "access_identities"("organization_id", "member_id");

-- CreateIndex
CREATE UNIQUE INDEX "access_identities_organization_id_card_number_key" ON "access_identities"("organization_id", "card_number");

-- CreateIndex
CREATE INDEX "access_commands_device_id_status_created_at_idx" ON "access_commands"("device_id", "status", "created_at");

-- CreateIndex
CREATE INDEX "turnstile_events_organization_id_at_idx" ON "turnstile_events"("organization_id", "at");

-- CreateIndex
CREATE INDEX "turnstile_events_organization_id_member_id_at_idx" ON "turnstile_events"("organization_id", "member_id", "at");

-- CreateIndex
CREATE INDEX "turnstile_events_counted_at_allowed_idx" ON "turnstile_events"("counted_at", "allowed");

-- CreateIndex
CREATE UNIQUE INDEX "turnstile_events_device_id_external_id_key" ON "turnstile_events"("device_id", "external_id");

-- CreateIndex
CREATE INDEX "leads_organization_id_stage_deleted_at_idx" ON "leads"("organization_id", "stage", "deleted_at");

-- CreateIndex
CREATE INDEX "leads_organization_id_phone_idx" ON "leads"("organization_id", "phone");

-- CreateIndex
CREATE UNIQUE INDEX "leads_organization_id_id_key" ON "leads"("organization_id", "id");

-- CreateIndex
CREATE INDEX "wa_conversations_organization_id_done_at_last_message_at_idx" ON "wa_conversations"("organization_id", "done_at", "last_message_at");

-- CreateIndex
CREATE UNIQUE INDEX "wa_conversations_organization_id_id_key" ON "wa_conversations"("organization_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "wa_conversations_organization_id_phone_key_key" ON "wa_conversations"("organization_id", "phone_key");

-- CreateIndex
CREATE INDEX "wa_messages_conversation_id_created_at_idx" ON "wa_messages"("conversation_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "wa_messages_organization_id_wa_id_key" ON "wa_messages"("organization_id", "wa_id");

-- CreateIndex
CREATE INDEX "wa_quick_replies_organization_id_idx" ON "wa_quick_replies"("organization_id");

-- CreateIndex
CREATE INDEX "wa_automation_sends_organization_id_created_at_idx" ON "wa_automation_sends"("organization_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "wa_automation_sends_organization_id_key_dedupe_key_key" ON "wa_automation_sends"("organization_id", "key", "dedupe_key");

-- AddForeignKey
ALTER TABLE "access_devices" ADD CONSTRAINT "access_devices_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "access_identities" ADD CONSTRAINT "access_identities_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "access_identities" ADD CONSTRAINT "access_identities_organization_id_member_id_fkey" FOREIGN KEY ("organization_id", "member_id") REFERENCES "members"("organization_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "access_identities" ADD CONSTRAINT "access_identities_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "access_commands" ADD CONSTRAINT "access_commands_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "access_commands" ADD CONSTRAINT "access_commands_organization_id_device_id_fkey" FOREIGN KEY ("organization_id", "device_id") REFERENCES "access_devices"("organization_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "turnstile_events" ADD CONSTRAINT "turnstile_events_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "turnstile_events" ADD CONSTRAINT "turnstile_events_organization_id_device_id_fkey" FOREIGN KEY ("organization_id", "device_id") REFERENCES "access_devices"("organization_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leads" ADD CONSTRAINT "leads_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leads" ADD CONSTRAINT "leads_organization_id_member_id_fkey" FOREIGN KEY ("organization_id", "member_id") REFERENCES "members"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leads" ADD CONSTRAINT "leads_assigned_user_id_fkey" FOREIGN KEY ("assigned_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wa_connections" ADD CONSTRAINT "wa_connections_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wa_conversations" ADD CONSTRAINT "wa_conversations_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wa_conversations" ADD CONSTRAINT "wa_conversations_organization_id_member_id_fkey" FOREIGN KEY ("organization_id", "member_id") REFERENCES "members"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wa_conversations" ADD CONSTRAINT "wa_conversations_organization_id_lead_id_fkey" FOREIGN KEY ("organization_id", "lead_id") REFERENCES "leads"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wa_conversations" ADD CONSTRAINT "wa_conversations_assigned_user_id_fkey" FOREIGN KEY ("assigned_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wa_messages" ADD CONSTRAINT "wa_messages_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wa_messages" ADD CONSTRAINT "wa_messages_organization_id_conversation_id_fkey" FOREIGN KEY ("organization_id", "conversation_id") REFERENCES "wa_conversations"("organization_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wa_messages" ADD CONSTRAINT "wa_messages_author_user_id_fkey" FOREIGN KEY ("author_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wa_quick_replies" ADD CONSTRAINT "wa_quick_replies_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wa_automations" ADD CONSTRAINT "wa_automations_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wa_automation_sends" ADD CONSTRAINT "wa_automation_sends_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

