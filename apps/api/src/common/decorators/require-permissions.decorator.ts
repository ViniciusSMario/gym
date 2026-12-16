import { SetMetadata } from '@nestjs/common';
import type { PermissionKey } from '@shapeiro/contracts';

export const REQUIRE_PERMISSIONS_KEY = 'shapeiro:requirePermissions';
export const ALLOW_AUTHENTICATED_KEY = 'shapeiro:allowAuthenticated';

/**
 * Exige que o usuário autenticado possua TODAS as permissões informadas.
 * Política deny-by-default: rotas privadas sem @RequirePermissions ou @AllowAuthenticated são bloqueadas.
 */
export const RequirePermissions = (...permissions: PermissionKey[]) =>
  SetMetadata(REQUIRE_PERMISSIONS_KEY, permissions);

/**
 * Permite acesso a qualquer usuário autenticado válido (uso exclusivo em rotas da própria sessão, como /auth/me).
 */
export const AllowAuthenticated = () => SetMetadata(ALLOW_AUTHENTICATED_KEY, true);
