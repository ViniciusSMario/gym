import { z } from 'zod';
import { EntityIdSchema, IsoDateTimeSchema } from './common';

/**
 * Chaves canônicas de permissão RBAC (formato `<recurso>.<ação>`).
 * Toda proteção de rota e ação de UI deve referenciar estas chaves.
 */
export const PERMISSIONS = {
  // Fase 0 — Fundação, Organização, Unidades, Usuários, RBAC e Auditoria
  ORGANIZATION_READ: 'organization.read',
  ORGANIZATION_UPDATE: 'organization.update',
  ORGANIZATION_MANAGE_MODULES: 'organization.manage_modules',

  UNITS_READ: 'units.read',
  UNITS_CREATE: 'units.create',
  UNITS_UPDATE: 'units.update',
  UNITS_DELETE: 'units.delete',

  USERS_READ: 'users.read',
  USERS_CREATE: 'users.create',
  USERS_UPDATE: 'users.update',
  USERS_DELETE: 'users.delete',

  ROLES_READ: 'roles.read',
  ROLES_CREATE: 'roles.create',
  ROLES_UPDATE: 'roles.update',
  ROLES_DELETE: 'roles.delete',

  AUDIT_READ: 'audit.read',
  RULES_MANAGE: 'rules.manage',

  // Fase 1 — Gestão Central (Departamentos, Equipes, Alunos, Dependentes, Documentos, Modalidades, Planos, Assinaturas, Matrículas, Contratos)
  DEPARTMENTS_READ: 'departments.read',
  DEPARTMENTS_WRITE: 'departments.write',
  TEAMS_READ: 'teams.read',
  TEAMS_WRITE: 'teams.write',

  MEMBERS_READ: 'members.read',
  MEMBERS_WRITE: 'members.write',
  MEMBERS_DELETE: 'members.delete',

  DEPENDENTS_READ: 'dependents.read',
  DEPENDENTS_WRITE: 'dependents.write',

  DOCUMENTS_READ: 'documents.read',
  DOCUMENTS_WRITE: 'documents.write',
  DOCUMENTS_APPROVE: 'documents.approve',

  MODALITIES_READ: 'modalities.read',
  MODALITIES_WRITE: 'modalities.write',

  PLANS_READ: 'plans.read',
  PLANS_WRITE: 'plans.write',
  PLANS_DELETE: 'plans.delete',

  SUBSCRIPTIONS_READ: 'subscriptions.read',
  SUBSCRIPTIONS_WRITE: 'subscriptions.write',
  SUBSCRIPTIONS_CANCEL: 'subscriptions.cancel',
  SUBSCRIPTIONS_DISCOUNT_APPROVE: 'subscriptions.discount_approve',

  ENROLLMENTS_READ: 'enrollments.read',
  ENROLLMENTS_WRITE: 'enrollments.write',
  ENROLLMENTS_CANCEL: 'enrollments.cancel',

  CONTRACTS_READ: 'contracts.read',
  CONTRACTS_WRITE: 'contracts.write',
  CONTRACTS_SIGN: 'contracts.sign',
  CONTRACTS_TERMINATE: 'contracts.terminate',

  // Fases 2–8 — Domínios reservados para consistência RBAC desde a Fase 0
  FINANCE_READ: 'finance.read',
  FINANCE_WRITE: 'finance.write',
  FINANCE_REFUND: 'finance.refund',
  SCHEDULE_READ: 'schedule.read',
  SCHEDULE_WRITE: 'schedule.write',
  ACCESS_READ: 'access.read',
  ACCESS_CHECKIN: 'access.checkin',
  ASSESSMENTS_READ: 'assessments.read',
  ASSESSMENTS_WRITE: 'assessments.write',
  WORKOUTS_READ: 'workouts.read',
  WORKOUTS_WRITE: 'workouts.write',
  CROSSFIT_READ: 'crossfit.read',
  CROSSFIT_WRITE: 'crossfit.write',
  CRM_READ: 'crm.read',
  CRM_WRITE: 'crm.write',
  INVENTORY_READ: 'inventory.read',
  INVENTORY_WRITE: 'inventory.write',
  POS_SELL: 'pos.sell',
  ANALYTICS_READ: 'analytics.read',
} as const;

export type PermissionKey = (typeof PERMISSIONS)[keyof typeof PERMISSIONS];

export const ALL_PERMISSION_KEYS = Object.values(PERMISSIONS) as [
  PermissionKey,
  ...PermissionKey[],
];

export const PermissionKeySchema = z.enum(ALL_PERMISSION_KEYS);

/** Academia única (ADR-007; ADR-026 removeu Gestor): Dono, Professor e Recepção. */
export const SYSTEM_ROLE_CODES = [
  'OWNER',
  'INSTRUCTOR',
  'RECEPTIONIST',
] as const;

export const SystemRoleCodeSchema = z.enum(SYSTEM_ROLE_CODES);

/** Nome e descrição de cada perfil fixo, usados no primeiro acesso e no `prisma:seed`. */
export const SYSTEM_ROLE_LABELS: Readonly<Record<(typeof SYSTEM_ROLE_CODES)[number], { name: string; description: string }>> = {
  OWNER: { name: 'Dono', description: 'Acesso total, incluindo equipe e regras da academia.' },
  INSTRUCTOR: { name: 'Professor', description: 'Alunos, treinos, avaliações físicas, CrossFit e check-in.' },
  RECEPTIONIST: { name: 'Recepção', description: 'Cadastro de alunos, vendas, check-in, WhatsApp e caixa próprio.' },
};
export type SystemRoleCode = z.infer<typeof SystemRoleCodeSchema>;

export const PermissionSchema = z.object({
  id: EntityIdSchema,
  key: PermissionKeySchema,
  resource: z.string().min(1),
  action: z.string().min(1),
  description: z.string().min(1),
});
export type Permission = z.infer<typeof PermissionSchema>;

export const RoleSchema = z.object({
  id: EntityIdSchema,
  organizationId: EntityIdSchema,
  code: z.string().min(2).max(64),
  name: z.string().min(2).max(120),
  description: z.string().max(500).nullable(),
  isSystem: z.boolean(),
  permissions: z.array(PermissionKeySchema),
  createdAt: IsoDateTimeSchema,
  updatedAt: IsoDateTimeSchema,
});
export type Role = z.infer<typeof RoleSchema>;

export const CreateRoleSchema = z.object({
  code: z.string().min(2).max(64).regex(/^[A-Z][A-Z0-9_]*$/),
  name: z.string().min(2).max(120),
  description: z.string().max(500).nullable().optional(),
  permissions: z.array(PermissionKeySchema).default([]),
});
export type CreateRoleInput = z.infer<typeof CreateRoleSchema>;

export const UpdateRoleSchema = CreateRoleSchema.omit({ code: true }).partial();
export type UpdateRoleInput = z.infer<typeof UpdateRoleSchema>;

export const CreateRoleBodySchema = CreateRoleSchema;
export const UpdateRoleBodySchema = UpdateRoleSchema;
export type CreateRoleBody = CreateRoleInput;
export type UpdateRoleBody = UpdateRoleInput;

export interface PermissionCatalogEntry {
  key: PermissionKey;
  resource: string;
  action: string;
  description: string;
}

export const PERMISSION_CATALOG: readonly PermissionCatalogEntry[] = [
  // Fase 0
  { key: PERMISSIONS.ORGANIZATION_READ, resource: 'organization', action: 'read', description: 'Visualizar dados e configurações da organização' },
  { key: PERMISSIONS.ORGANIZATION_UPDATE, resource: 'organization', action: 'update', description: 'Atualizar dados e identidade white label da organização' },
  { key: PERMISSIONS.ORGANIZATION_MANAGE_MODULES, resource: 'organization', action: 'manage_modules', description: 'Ativar ou desativar módulos da organização' },

  { key: PERMISSIONS.UNITS_READ, resource: 'units', action: 'read', description: 'Listar e consultar unidades' },
  { key: PERMISSIONS.UNITS_CREATE, resource: 'units', action: 'create', description: 'Criar novas unidades' },
  { key: PERMISSIONS.UNITS_UPDATE, resource: 'units', action: 'update', description: 'Editar dados de unidades' },
  { key: PERMISSIONS.UNITS_DELETE, resource: 'units', action: 'delete', description: 'Desativar ou remover unidades' },

  { key: PERMISSIONS.USERS_READ, resource: 'users', action: 'read', description: 'Listar e consultar usuários internos' },
  { key: PERMISSIONS.USERS_CREATE, resource: 'users', action: 'create', description: 'Criar usuários internos' },
  { key: PERMISSIONS.USERS_UPDATE, resource: 'users', action: 'update', description: 'Atualizar usuários e vínculos de unidade' },
  { key: PERMISSIONS.USERS_DELETE, resource: 'users', action: 'delete', description: 'Desativar ou remover usuários' },

  { key: PERMISSIONS.ROLES_READ, resource: 'roles', action: 'read', description: 'Listar perfis e permissões RBAC' },
  { key: PERMISSIONS.ROLES_CREATE, resource: 'roles', action: 'create', description: 'Criar perfis RBAC personalizados' },
  { key: PERMISSIONS.ROLES_UPDATE, resource: 'roles', action: 'update', description: 'Atualizar permissões de perfis RBAC' },
  { key: PERMISSIONS.ROLES_DELETE, resource: 'roles', action: 'delete', description: 'Remover perfis RBAC personalizados' },

  { key: PERMISSIONS.AUDIT_READ, resource: 'audit', action: 'read', description: 'Consultar registros de auditoria' },
  { key: PERMISSIONS.RULES_MANAGE, resource: 'rules', action: 'manage', description: 'Alterar regras de negócio da academia e unidades' },

  // Fase 1
  { key: PERMISSIONS.DEPARTMENTS_READ, resource: 'departments', action: 'read', description: 'Listar e consultar departamentos' },
  { key: PERMISSIONS.DEPARTMENTS_WRITE, resource: 'departments', action: 'write', description: 'Criar, editar e desativar departamentos' },
  { key: PERMISSIONS.TEAMS_READ, resource: 'teams', action: 'read', description: 'Listar e consultar equipes e membros de equipe' },
  { key: PERMISSIONS.TEAMS_WRITE, resource: 'teams', action: 'write', description: 'Criar, editar equipes e gerenciar membros de equipe' },

  { key: PERMISSIONS.MEMBERS_READ, resource: 'members', action: 'read', description: 'Consultar cadastro de alunos e dependentes' },
  { key: PERMISSIONS.MEMBERS_WRITE, resource: 'members', action: 'write', description: 'Criar e editar alunos' },
  { key: PERMISSIONS.MEMBERS_DELETE, resource: 'members', action: 'delete', description: 'Inativar ou remover cadastro de alunos' },

  { key: PERMISSIONS.DEPENDENTS_READ, resource: 'dependents', action: 'read', description: 'Consultar dependentes vinculados a alunos' },
  { key: PERMISSIONS.DEPENDENTS_WRITE, resource: 'dependents', action: 'write', description: 'Criar, editar e remover dependentes de alunos' },

  { key: PERMISSIONS.DOCUMENTS_READ, resource: 'documents', action: 'read', description: 'Consultar documentos e termos de consentimento de alunos' },
  { key: PERMISSIONS.DOCUMENTS_WRITE, resource: 'documents', action: 'write', description: 'Enviar e gerenciar documentos de alunos' },
  { key: PERMISSIONS.DOCUMENTS_APPROVE, resource: 'documents', action: 'approve', description: 'Aprovar ou rejeitar documentos enviados por alunos' },

  { key: PERMISSIONS.MODALITIES_READ, resource: 'modalities', action: 'read', description: 'Listar e consultar modalidades' },
  { key: PERMISSIONS.MODALITIES_WRITE, resource: 'modalities', action: 'write', description: 'Criar, editar e desativar modalidades' },

  { key: PERMISSIONS.PLANS_READ, resource: 'plans', action: 'read', description: 'Consultar planos e regras comerciais' },
  { key: PERMISSIONS.PLANS_WRITE, resource: 'plans', action: 'write', description: 'Criar e editar planos' },
  { key: PERMISSIONS.PLANS_DELETE, resource: 'plans', action: 'delete', description: 'Desativar ou remover planos' },

  { key: PERMISSIONS.SUBSCRIPTIONS_READ, resource: 'subscriptions', action: 'read', description: 'Consultar assinaturas de alunos' },
  { key: PERMISSIONS.SUBSCRIPTIONS_WRITE, resource: 'subscriptions', action: 'write', description: 'Criar, renovar e congelar assinaturas' },
  { key: PERMISSIONS.SUBSCRIPTIONS_CANCEL, resource: 'subscriptions', action: 'cancel', description: 'Cancelar assinaturas de alunos' },
  { key: PERMISSIONS.SUBSCRIPTIONS_DISCOUNT_APPROVE, resource: 'subscriptions', action: 'discount_approve', description: 'Aprovar descontos acima do limite da recepção' },

  { key: PERMISSIONS.ENROLLMENTS_READ, resource: 'enrollments', action: 'read', description: 'Consultar matrículas' },
  { key: PERMISSIONS.ENROLLMENTS_WRITE, resource: 'enrollments', action: 'write', description: 'Criar e gerenciar matrículas' },
  { key: PERMISSIONS.ENROLLMENTS_CANCEL, resource: 'enrollments', action: 'cancel', description: 'Cancelar matrículas' },

  { key: PERMISSIONS.CONTRACTS_READ, resource: 'contracts', action: 'read', description: 'Consultar modelos de contrato e contratos emitidos' },
  { key: PERMISSIONS.CONTRACTS_WRITE, resource: 'contracts', action: 'write', description: 'Criar modelos de contrato e emitir contratos' },
  { key: PERMISSIONS.CONTRACTS_SIGN, resource: 'contracts', action: 'sign', description: 'Registrar assinatura de contratos' },
  { key: PERMISSIONS.CONTRACTS_TERMINATE, resource: 'contracts', action: 'terminate', description: 'Rescindir ou cancelar contratos vigentes' },

  // Fases 2–8
  { key: PERMISSIONS.FINANCE_READ, resource: 'finance', action: 'read', description: 'Consultar contas, lançamentos, fluxo de caixa e DRE' },
  { key: PERMISSIONS.FINANCE_WRITE, resource: 'finance', action: 'write', description: 'Registrar movimentações, cobranças e pagamentos' },
  { key: PERMISSIONS.FINANCE_REFUND, resource: 'finance', action: 'refund', description: 'Realizar estornos financeiros' },
  { key: PERMISSIONS.SCHEDULE_READ, resource: 'schedule', action: 'read', description: 'Consultar grade, turmas e reservas' },
  { key: PERMISSIONS.SCHEDULE_WRITE, resource: 'schedule', action: 'write', description: 'Gerenciar grade, turmas e reservas' },
  { key: PERMISSIONS.ACCESS_READ, resource: 'access', action: 'read', description: 'Consultar histórico de acessos e frequência' },
  { key: PERMISSIONS.ACCESS_CHECKIN, resource: 'access', action: 'checkin', description: 'Realizar check-in e liberar acesso' },
  { key: PERMISSIONS.ASSESSMENTS_READ, resource: 'assessments', action: 'read', description: 'Consultar anamneses e avaliações físicas' },
  { key: PERMISSIONS.ASSESSMENTS_WRITE, resource: 'assessments', action: 'write', description: 'Registrar anamneses e avaliações físicas' },
  { key: PERMISSIONS.WORKOUTS_READ, resource: 'workouts', action: 'read', description: 'Consultar biblioteca de exercícios e treinos' },
  { key: PERMISSIONS.WORKOUTS_WRITE, resource: 'workouts', action: 'write', description: 'Prescrever e editar treinos e periodizações' },
  { key: PERMISSIONS.CROSSFIT_READ, resource: 'crossfit', action: 'read', description: 'Consultar WODs, benchmarks e rankings' },
  { key: PERMISSIONS.CROSSFIT_WRITE, resource: 'crossfit', action: 'write', description: 'Programar WODs e gerenciar resultados CrossFit' },
  { key: PERMISSIONS.CRM_READ, resource: 'crm', action: 'read', description: 'Ver as conversas do WhatsApp e o funil de interessados' },
  { key: PERMISSIONS.CRM_WRITE, resource: 'crm', action: 'write', description: 'Responder no WhatsApp e cuidar do funil de interessados' },
  { key: PERMISSIONS.INVENTORY_READ, resource: 'inventory', action: 'read', description: 'Consultar estoque e equipamentos' },
  { key: PERMISSIONS.INVENTORY_WRITE, resource: 'inventory', action: 'write', description: 'Gerenciar estoque, compras e manutenções' },
  { key: PERMISSIONS.POS_SELL, resource: 'pos', action: 'sell', description: 'Registrar vendas no PDV' },
  { key: PERMISSIONS.ANALYTICS_READ, resource: 'analytics', action: 'read', description: 'Consultar indicadores gerenciais e BI' },
] as const;

/** Padrão da seção 15. O onboarding grava estas chaves em RolePermission; os perfis são fixos. */
export const DEFAULT_ROLE_PERMISSIONS: Readonly<Record<SystemRoleCode, readonly PermissionKey[]>> = {
  OWNER: ALL_PERMISSION_KEYS,
  RECEPTIONIST: [
    PERMISSIONS.MEMBERS_READ, PERMISSIONS.MEMBERS_WRITE,
    PERMISSIONS.DEPENDENTS_READ, PERMISSIONS.DEPENDENTS_WRITE,
    // Quem recebe o atestado no balcão é quem confere
    PERMISSIONS.DOCUMENTS_READ, PERMISSIONS.DOCUMENTS_WRITE, PERMISSIONS.DOCUMENTS_APPROVE,
    PERMISSIONS.PLANS_READ, PERMISSIONS.SUBSCRIPTIONS_READ, PERMISSIONS.SUBSCRIPTIONS_WRITE,
    PERMISSIONS.SUBSCRIPTIONS_CANCEL, PERMISSIONS.ENROLLMENTS_READ,
    PERMISSIONS.ENROLLMENTS_WRITE, PERMISSIONS.ENROLLMENTS_CANCEL,
    PERMISSIONS.CONTRACTS_READ, PERMISSIONS.CONTRACTS_WRITE, PERMISSIONS.CONTRACTS_SIGN,
    PERMISSIONS.FINANCE_WRITE, PERMISSIONS.SCHEDULE_READ, PERMISSIONS.SCHEDULE_WRITE,
    PERMISSIONS.ACCESS_READ, PERMISSIONS.ACCESS_CHECKIN,
    PERMISSIONS.CRM_READ, PERMISSIONS.CRM_WRITE,
  ],
  INSTRUCTOR: [
    PERMISSIONS.MEMBERS_READ, PERMISSIONS.SCHEDULE_READ, PERMISSIONS.ACCESS_READ,
    PERMISSIONS.ACCESS_CHECKIN, PERMISSIONS.ASSESSMENTS_READ,
    PERMISSIONS.ASSESSMENTS_WRITE, PERMISSIONS.WORKOUTS_READ,
    PERMISSIONS.WORKOUTS_WRITE, PERMISSIONS.CROSSFIT_READ,
    PERMISSIONS.CROSSFIT_WRITE,
  ],
};
