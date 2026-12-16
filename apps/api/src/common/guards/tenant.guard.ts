import { randomUUID } from 'node:crypto';
import { CanActivate, ExecutionContext, HttpStatus, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { TENANT_HEADERS } from '@shapeiro/contracts';
import { AuditService } from '../../modules/audit/audit.service';
import { PrismaService } from '../../prisma/prisma.service';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';
import { ApiException } from '../exceptions/api.exception';
import type { RequestWithContext } from '../types/request-context';

@Injectable()
export class TenantGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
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
    if (!user?.organizationId) {
      throw new ApiException(
        HttpStatus.UNAUTHORIZED,
        'UNAUTHORIZED',
        'Contexto de organização autenticado não encontrado.',
      );
    }

    const requestId = request.requestId || randomUUID();
    const ipAddress = request.ip ?? null;
    const userAgent = request.headers['user-agent'] ?? null;

    // Impede forjamento de organizationId no corpo ou query string (T01 / TEN-03)
    const bodyObj =
      request.body && typeof request.body === 'object' && !Array.isArray(request.body)
        ? (request.body as Record<string, unknown>)
        : undefined;
    const queryObj =
      request.query && typeof request.query === 'object'
        ? (request.query as Record<string, unknown>)
        : undefined;

    const forgedInBody = bodyObj && Object.prototype.hasOwnProperty.call(bodyObj, 'organizationId');
    const forgedInQuery =
      queryObj && Object.prototype.hasOwnProperty.call(queryObj, 'organizationId');

    if (forgedInBody || forgedInQuery) {
      const attemptedOrgId = String(
        forgedInBody ? bodyObj?.organizationId : queryObj?.organizationId,
      );
      if (attemptedOrgId !== user.organizationId) {
        await this.auditService.record({
          organizationId: user.organizationId,
          actorUserId: user.userId,
          action: 'security.cross_tenant_blocked',
          resourceType: 'organization',
          resourceId: attemptedOrgId,
          requestId,
          ipAddress,
          userAgent,
          metadata: {
            reason: 'organization_id_forged_in_request',
            source: forgedInBody ? 'body' : 'query',
            path: request.originalUrl || request.url,
          },
        });
      }

      throw new ApiException(
        HttpStatus.BAD_REQUEST,
        'VALIDATION_ERROR',
        'O campo organizationId é resolvido exclusivamente no servidor e não pode ser enviado pelo cliente.',
        [
          {
            field: 'organizationId',
            code: 'forbidden_field',
            message: 'Campo não permitido na requisição.',
          },
        ],
      );
    }

    // Validação rigorosa do cabeçalho x-unit-id contra a organização e UserUnitAccess (T01 / T04 / RBAC-04 / TEN-04)
    const rawUnitHeader = request.headers[TENANT_HEADERS.UNIT_ID];
    const requestedUnitId =
      typeof rawUnitHeader === 'string'
        ? rawUnitHeader.trim()
        : Array.isArray(rawUnitHeader)
          ? rawUnitHeader[0]?.trim()
          : undefined;

    let resolvedUnitId: string | null = null;

    if (requestedUnitId) {
      const unit = await this.prisma.unit.findFirst({
        where: {
          id: requestedUnitId,
          organizationId: user.organizationId,
          deletedAt: null,
          isActive: true,
        },
        select: {
          id: true,
          organizationId: true,
        },
      });

      if (!unit) {
        await this.auditService.record({
          organizationId: user.organizationId,
          actorUserId: user.userId,
          action: 'security.cross_tenant_blocked',
          resourceType: 'unit',
          resourceId: requestedUnitId,
          requestId,
          ipAddress,
          userAgent,
          metadata: {
            reason: 'invalid_or_cross_tenant_unit_header',
            header: TENANT_HEADERS.UNIT_ID,
            path: request.originalUrl || request.url,
          },
        });

        throw new ApiException(
          HttpStatus.FORBIDDEN,
          'TENANT_ACCESS_DENIED',
          'Unidade inválida ou não pertencente à organização autenticada.',
        );
      }

      if (!user.allUnitsAccess && !user.accessibleUnitIds.includes(unit.id)) {
        await this.auditService.record({
          organizationId: user.organizationId,
          unitId: unit.id,
          actorUserId: user.userId,
          action: 'security.cross_tenant_blocked',
          resourceType: 'unit',
          resourceId: unit.id,
          requestId,
          ipAddress,
          userAgent,
          metadata: {
            reason: 'unit_access_not_assigned',
            header: TENANT_HEADERS.UNIT_ID,
            path: request.originalUrl || request.url,
          },
        });

        throw new ApiException(
          HttpStatus.FORBIDDEN,
          'UNIT_ACCESS_DENIED',
          'Usuário não possui permissão de acesso à unidade informada.',
        );
      }

      // Aplica override de papel por unidade caso configurado em UserUnitAccess
      const override = user.unitRoleOverrides[unit.id];
      if (override) {
        request.user = {
          ...user,
          roleId: override.roleId,
          roleCode: override.roleCode,
          roleName: override.roleName,
          permissions: override.permissions,
        };
      }

      resolvedUnitId = unit.id;
    }

    request.tenant = {
      organizationId: user.organizationId,
      unitId: resolvedUnitId,
      requestId,
    };

    return true;
  }
}
