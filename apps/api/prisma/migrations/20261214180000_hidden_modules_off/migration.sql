-- ADR-024: CRM, estoque/PDV e BI não fazem parte da versão gratuita (sem tela). Ficam desligados.
UPDATE "organization_modules"
SET "enabled" = false, "disabled_at" = COALESCE("disabled_at", NOW()), "enabled_at" = NULL, "updated_at" = NOW()
WHERE "module_key" IN ('crm', 'inventory_pos', 'analytics') AND "enabled" = true;
