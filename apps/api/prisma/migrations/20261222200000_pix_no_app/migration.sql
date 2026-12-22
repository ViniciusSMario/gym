-- Pix da academia (chave própria, sem intermediário) e o aviso "já paguei" do aluno.
ALTER TABLE "organizations" ADD COLUMN "pix_key_type" TEXT,
ADD COLUMN "pix_key" TEXT,
ADD COLUMN "pix_receiver_name" TEXT,
ADD COLUMN "pix_city" TEXT;

ALTER TABLE "charges" ADD COLUMN "pix_notice_at" TIMESTAMP(3);
