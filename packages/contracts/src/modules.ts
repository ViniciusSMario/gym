import { z } from 'zod';
import { EntityIdSchema, IsoDateTimeSchema } from './common';

export const MODULE_KEYS = [
  'core',
  'finance',
  'schedule',
  'access',
  'assessments',
  'workouts',
  'crossfit',
  'portals',
  'crm',
  'inventory_pos',
  'analytics',
] as const;

export const ModuleKeySchema = z.enum(MODULE_KEYS);
export type ModuleKey = z.infer<typeof ModuleKeySchema>;

export interface ModuleCatalogItem {
  key: ModuleKey;
  name: string;
  /** O que some quando o dono desliga (ou o que a base cobre). */
  description: string;
  /** Base da academia: sempre ligado, não aparece como opção. */
  required: boolean;
  defaultEnabled: boolean;
  /** Reservado e sem tela na versão gratuita: não aparece e não liga (ADR-024). */
  hidden: boolean;
  phase: string;
}

/**
 * Módulos (ADR-024). A base (alunos e planos, mensalidades e caixa, check-in) é sempre ligada.
 * O dono liga e desliga só o que existe de verdade, e desligar vale no menu, na API, no app do aluno e nos avisos.
 */
export const MODULE_CATALOG: readonly ModuleCatalogItem[] = [
  { key: 'core', name: 'Alunos e planos', description: 'Cadastro do aluno já no plano, planos e preços, equipe e regras.', required: true, defaultEnabled: true, hidden: false, phase: '0-1' },
  { key: 'finance', name: 'Mensalidades e caixa', description: 'Mensalidades, recebimentos e o caixa do dinheiro da gaveta.', required: true, defaultEnabled: true, hidden: false, phase: '2' },
  { key: 'access', name: 'Check-in', description: 'Quem pode entrar hoje, liberação manual, QR do app do aluno e catraca.', required: true, defaultEnabled: true, hidden: false, phase: '3' },
  { key: 'schedule', name: 'Agenda de aulas', description: 'Grade da semana, reservas, presença e substituto. Desligado, some a agenda para a equipe.', required: false, defaultEnabled: true, hidden: false, phase: '3' },
  { key: 'workouts', name: 'Musculação', description: 'Biblioteca de exercícios e fichas de treino. Desligado, somem os treinos, o aviso "sem treino" e a ficha no app do aluno.', required: false, defaultEnabled: true, hidden: false, phase: '4' },
  { key: 'crossfit', name: 'CrossFit', description: 'WOD do dia, resultados, recordes e modo TV. Desligado, some o WOD para a equipe e no app do aluno.', required: false, defaultEnabled: false, hidden: false, phase: '5' },
  { key: 'assessments', name: 'Avaliação física', description: 'Avaliação passo a passo, manequim e evolução do corpo, para musculação e CrossFit. Desligado, somem a avaliação e os avisos de reavaliação.', required: false, defaultEnabled: true, hidden: false, phase: '3' },
  { key: 'portals', name: 'App do aluno', description: 'O aluno entra pelo celular para ver treino, WOD, evolução e o QR do check-in. Desligado, ninguém entra no app.', required: false, defaultEnabled: true, hidden: false, phase: '6' },
  { key: 'crm', name: 'WhatsApp e contatos', description: 'Conversas do WhatsApp da academia, funil de interessados e avisos automáticos. Desligado, some o WhatsApp para a equipe e nenhum aviso sai.', required: false, defaultEnabled: true, hidden: false, phase: '7' },
  { key: 'inventory_pos', name: 'Estoque e PDV', description: 'Fora da versão gratuita.', required: false, defaultEnabled: false, hidden: true, phase: '8' },
  { key: 'analytics', name: 'BI', description: 'Fora da versão gratuita.', required: false, defaultEnabled: false, hidden: true, phase: '8' },
] as const;

/** O que o dono liga e desliga na tela de módulos. */
export const OPTIONAL_MODULES = MODULE_CATALOG.filter((m) => !m.required && !m.hidden);
export const BASE_MODULES = MODULE_CATALOG.filter((m) => m.required);
export const isModuleRequired = (key: ModuleKey) => MODULE_CATALOG.some((m) => m.key === key && m.required);
export const isModuleHidden = (key: ModuleKey) => MODULE_CATALOG.some((m) => m.key === key && m.hidden);

export const OrganizationModuleSchema = z.object({
  id: EntityIdSchema,
  organizationId: EntityIdSchema,
  moduleKey: ModuleKeySchema,
  enabled: z.boolean(),
  config: z.record(z.unknown()).nullable(),
  enabledAt: IsoDateTimeSchema.nullable(),
  disabledAt: IsoDateTimeSchema.nullable(),
  createdAt: IsoDateTimeSchema,
  updatedAt: IsoDateTimeSchema,
});
export type OrganizationModule = z.infer<typeof OrganizationModuleSchema>;

/**
 * Payload para ativação/desativação de módulo na organização (Fase 1).
 * O módulo `core` é obrigatório e não pode ser desativado.
 */
export const ToggleOrganizationModuleSchema = z
  .object({
    moduleKey: ModuleKeySchema,
    enabled: z.boolean(),
    config: z.record(z.unknown()).nullable().optional(),
  })
  .refine((data) => !(data.enabled === false && MODULE_CATALOG.some((m) => m.key === data.moduleKey && m.required)), {
    message: 'Alunos e planos, mensalidades e caixa e check-in são a base da academia e não desligam.',
    path: ['enabled'],
  })
  .refine((data) => !(data.enabled === true && MODULE_CATALOG.some((m) => m.key === data.moduleKey && m.hidden)), {
    message: 'Este módulo não faz parte da versão gratuita.',
    path: ['enabled'],
  });
export type ToggleOrganizationModuleInput = z.infer<typeof ToggleOrganizationModuleSchema>;

export const UpdateOrganizationModulesSchema = z.object({
  modules: z.array(ToggleOrganizationModuleSchema).min(1).max(MODULE_KEYS.length),
}).refine((data) => new Set(data.modules.map((module) => module.moduleKey)).size === data.modules.length, {
  message: 'Cada módulo deve aparecer apenas uma vez',
  path: ['modules'],
});
export type UpdateOrganizationModulesInput = z.infer<typeof UpdateOrganizationModulesSchema>;

export const OrganizationModulesResponseSchema = z.object({
  organizationId: EntityIdSchema,
  modules: z.array(OrganizationModuleSchema),
});
export type OrganizationModulesResponse = z.infer<typeof OrganizationModulesResponseSchema>;
