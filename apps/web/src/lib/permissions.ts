import type { PermissionKey, SessionUser } from '@shapeiro/contracts';

/**
 * Verifica permissões a partir de /auth/me. A UI só esconde ações;
 * a autorização efetiva continua no servidor (RBAC).
 */
export function hasPermission(user: SessionUser | null | undefined, permission: PermissionKey): boolean {
  return Boolean(user?.permissions.includes(permission));
}
