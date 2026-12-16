import { CanActivate, ExecutionContext, HttpStatus, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { PermissionKey } from '@shapeiro/contracts';
import { AuditService } from '../../modules/audit/audit.service';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';
import {
  ALLOW_AUTHENTICATED_KEY,
  REQUIRE_PERMISSIONS_KEY,
} from '../decorators/require-permissions.decorator';
import { ApiException } from '../exceptions/api.exception';
import type { RequestWithContext } from '../types/request-context';

@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly auditService: AuditService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) {
      return true;
    }

    const request = context.switchToHttp().getRequest<RequestWithContext>();
    const user = request.user;
    if (!user) {
      throw new ApiException(
        HttpStatus.UNAUTHORIZED,
        'UNAUTHORIZED',
        'Autenticação obrigatória para acessar este recurso.',
      );
    }

    const allowAuthenticated = this.reflector.getAllAndOverride<boolean>(
      ALLOW_AUTHENTICATED_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (allowAuthenticated) {
      return true;
    }

    const requiredPermissions = this.reflector.getAllAndOverride<PermissionKey[] | undefined>(
      REQUIRE_PERMISSIONS_KEY,
      [context.getHandler(), context.getClass()],
    );

    // Política deny-by-default: nenhuma rota privada passa sem permissão explícita (T02 / UNIT-03)
    if (!requiredPermissions || requiredPermissions.length === 0) {
      await this.auditService.record({
        organizationId: user.organizationId,
        unitId: request.tenant?.unitId ?? null,
        actorUserId: user.userId,
        action: 'security.permission_denied',
        resourceType: 'route',
        resourceId: request.originalUrl || request.url,
        requestId: request.requestId ?? null,
        ipAddress: request.ip ?? null,
        userAgent: request.headers['user-agent'] ?? null,
        metadata: {
          reason: 'deny_by_default_missing_metadata',
          method: request.method,
          path: request.originalUrl || request.url,
        },
      });

      throw new ApiException(
        HttpStatus.FORBIDDEN,
        'PERMISSION_DENIED',
        'Acesso negado por padrão: rota sem declaração explícita de permissão.',
      );
    }

    const userPermissions = new Set(user.permissions);
    const missingPermissions = requiredPermissions.filter((perm) => !userPermissions.has(perm));

    if (missingPermissions.length > 0) {
      await this.auditService.record({
        organizationId: user.organizationId,
        unitId: request.tenant?.unitId ?? null,
        actorUserId: user.userId,
        action: 'security.permission_denied',
        resourceType: 'route',
        resourceId: request.originalUrl || request.url,
        requestId: request.requestId ?? null,
        ipAddress: request.ip ?? null,
        userAgent: request.headers['user-agent'] ?? null,
        metadata: {
          requiredPermissions,
          missingPermissions,
          roleCode: user.roleCode,
          method: request.method,
          path: request.originalUrl || request.url,
        },
      });

      throw new ApiException(
        HttpStatus.FORBIDDEN,
        'PERMISSION_DENIED',
        'Permissão insuficiente para executar esta operação.',
      );
    }

    return true;
  }
}
