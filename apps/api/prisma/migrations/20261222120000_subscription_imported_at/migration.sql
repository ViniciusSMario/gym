-- Plano trazido de outro sistema por planilha: não é venda do mês nem merece a mensagem de boas-vindas.
ALTER TABLE "subscriptions" ADD COLUMN "imported_at" TIMESTAMP(3);
