import type { PermissionKey } from '@shapeiro/contracts';
import type { Request } from 'express';

export interface AuthenticatedUser {
  userId: string;
  organizationId: string;
  sessionFamilyId: string;
  roleId: string;
  roleCode: string;
  roleName: string;
  permissions: PermissionKey[];
  allUnitsAccess: boolean;
  accessibleUnitIds: string[];
  unitRoleOverrides: Record<string, { roleId: string; roleCode: string; roleName: string; permissions: PermissionKey[] }>;
}

export interface TenantContext {
  organizationId: string;
  unitId: string | null;
  requestId: string;
}

export interface AuthenticatedMember {
  accountId: string;
  memberId: string;
  organizationId: string;
  sessionFamilyId: string;
}

export interface RequestWithContext extends Request {
  requestId?: string;
  user?: AuthenticatedUser;
  /** Aluno autenticado no app (rotas /member-app). */
  member?: AuthenticatedMember;
  tenant?: TenantContext;
  cookies: Record<string, string | undefined>;
}
