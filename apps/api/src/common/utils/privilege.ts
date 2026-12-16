import { HttpStatus } from '@nestjs/common';
import type { PermissionKey } from '@shapeiro/contracts';
import { ApiException } from '../exceptions/api.exception';
import type { AuthenticatedUser } from '../types/request-context';

/**
 * Impede escalada de privilégio: o ator só pode conceder permissões que ele mesmo possui
 * na sessão autenticada (papel efetivo calculado no servidor).
 */
export function assertCanGrantPermissions(
  actor: Pick<AuthenticatedUser, 'permissions'>,
  requested: readonly string[],
): void {
  const owned = new Set<string>(actor.permissions as PermissionKey[]);
  const missing = requested.filter((key) => !owned.has(key));
  if (missing.length > 0) {
    throw new ApiException(
      HttpStatus.FORBIDDEN,
      'PERMISSION_DENIED',
      'Não é permitido conceder permissões que o usuário autenticado não possui.',
    );
  }
}

/**
 * Impede que o ator conceda acesso a unidades fora do seu próprio escopo.
 */
export function assertCanGrantUnits(
  actor: Pick<AuthenticatedUser, 'allUnitsAccess' | 'accessibleUnitIds'>,
  allUnitsAccess: boolean | undefined,
  unitIds: readonly string[] | undefined,
): void {
  if (actor.allUnitsAccess) {
    return;
  }
  if (allUnitsAccess === true) {
    throw new ApiException(
      HttpStatus.FORBIDDEN,
      'PERMISSION_DENIED',
      'Somente usuários com acesso a todas as unidades podem conceder esse acesso.',
    );
  }
  const allowed = new Set(actor.accessibleUnitIds);
  if ((unitIds ?? []).some((unitId) => !allowed.has(unitId))) {
    throw new ApiException(
      HttpStatus.FORBIDDEN,
      'UNIT_ACCESS_DENIED',
      'Não é permitido conceder acesso a unidades fora do seu escopo.',
    );
  }
}
