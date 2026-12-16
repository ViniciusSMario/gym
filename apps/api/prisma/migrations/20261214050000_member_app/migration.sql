-- AlterTable
ALTER TABLE "workout_sessions" ADD COLUMN     "self_recorded" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "wod_results" ADD COLUMN     "self_recorded" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "member_app_accounts" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "member_id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "password_hash" TEXT NOT NULL,
    "last_login_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "member_app_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "member_app_invites" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "member_id" TEXT NOT NULL,
    "token_hash" TEXT NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "used_at" TIMESTAMP(3),
    "created_by_user_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "member_app_invites_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "member_app_sessions" (
    "id" TEXT NOT NULL,
    "account_id" TEXT NOT NULL,
    "family_id" TEXT NOT NULL,
    "token_hash" TEXT NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "rotated_at" TIMESTAMP(3),
    "revoked_at" TIMESTAMP(3),
    "user_agent" TEXT,
    "ip_address" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "member_app_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "member_app_accounts_member_id_key" ON "member_app_accounts"("member_id");

-- CreateIndex
CREATE UNIQUE INDEX "member_app_accounts_email_key" ON "member_app_accounts"("email");

-- CreateIndex
CREATE UNIQUE INDEX "member_app_accounts_organization_id_member_id_key" ON "member_app_accounts"("organization_id", "member_id");

-- CreateIndex
CREATE UNIQUE INDEX "member_app_invites_token_hash_key" ON "member_app_invites"("token_hash");

-- CreateIndex
CREATE INDEX "member_app_invites_organization_id_member_id_idx" ON "member_app_invites"("organization_id", "member_id");

-- CreateIndex
CREATE UNIQUE INDEX "member_app_sessions_token_hash_key" ON "member_app_sessions"("token_hash");

-- CreateIndex
CREATE INDEX "member_app_sessions_account_id_family_id_idx" ON "member_app_sessions"("account_id", "family_id");

-- AddForeignKey
ALTER TABLE "member_app_accounts" ADD CONSTRAINT "member_app_accounts_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "member_app_accounts" ADD CONSTRAINT "member_app_accounts_organization_id_member_id_fkey" FOREIGN KEY ("organization_id", "member_id") REFERENCES "members"("organization_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "member_app_invites" ADD CONSTRAINT "member_app_invites_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "member_app_invites" ADD CONSTRAINT "member_app_invites_organization_id_member_id_fkey" FOREIGN KEY ("organization_id", "member_id") REFERENCES "members"("organization_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "member_app_sessions" ADD CONSTRAINT "member_app_sessions_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "member_app_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- E-mail de login sempre em minúsculas (a API normaliza; o banco garante).
ALTER TABLE "member_app_accounts" ADD CONSTRAINT "member_app_accounts_email_lower_check" CHECK ("email" = lower("email"));
