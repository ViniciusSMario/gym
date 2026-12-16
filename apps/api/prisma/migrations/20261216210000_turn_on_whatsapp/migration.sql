-- O módulo existia desligado e sem tela (ADR-024). Agora tem tela: quem atualiza já recebe ligado.
UPDATE "organization_modules" SET "enabled" = true, "updated_at" = CURRENT_TIMESTAMP WHERE "module_key" = 'crm';
