import { SetMetadata } from '@nestjs/common';

export const IS_PUBLIC_KEY = 'shapeiro:isPublic';

/**
 * Marca uma rota como pública, dispensando JwtAuthGuard, TenantGuard e PermissionsGuard.
 */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);
