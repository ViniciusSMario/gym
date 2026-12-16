import { CanActivate, ExecutionContext, HttpStatus, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PermissionKey, PermissionKeySchema } from '@shapeiro/contracts';
import { TokenService } from '../../modules/auth/token.service';
import { PrismaService } from '../../prisma/prisma.service';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';
import { ApiException } from '../exceptions/api.exception';
import type { AuthenticatedUser, RequestWithContext } from '../types/request-context';

function extractValidPermissions(
  rolePermissions: ReadonlyArray<{ permission: { key: string } }>,
): PermissionKey[] {
  const keys = new Set<PermissionKey>();
  for (const item of rolePermissions) {
    const parsed = PermissionKeySchema.safeParse(item.permission.key);
    if (parsed.success) {
      keys.add(parsed.data);
    }
  }
  return Array.from(keys);
}

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly tokenService: TokenService,
    private readonly prisma: PrismaService,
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
    const authHeader = request.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new ApiException(
        HttpStatus.UNAUTHORIZED,
        'UNAUTHORIZED',
        'Token de autenticação ausente ou malformado.',
      );
    }

    const rawToken = authHeader.slice(7).trim();
    if (!rawToken) {
      throw new ApiException(
        HttpStatus.UNAUTHORIZED,
        'UNAUTHORIZED',
        'Token de autenticação ausente ou malformado.',
      );
    }

    let payload: { sub: string; orgId: string; sid: string; iat?: number };
    try {
      payload = await this.tokenService.verifyAccessToken(rawToken);
    } catch (error) {
      if (error instanceof Error && error.name === 'TokenExpiredError') {
        throw new ApiException(
          HttpStatus.UNAUTHORIZED,
          'TOKEN_EXPIRED',
          'Token de acesso expirado.',
        );
      }
      throw new ApiException(
        HttpStatus.UNAUTHORIZED,
        'TOKEN_INVALID',
        'Token de acesso inválido.',
      );
    }

    const user = await this.prisma.user.findFirst({
      where: {
        id: payload.sub,
        organizationId: payload.orgId,
        deletedAt: null,
      },
      include: {
        organization: {
          select: { id: true, status: true, deletedAt: true },
        },
        role: {
          include: {
            rolePermissions: {
              include: {
                permission: { select: { key: true } },
              },
            },
          },
        },
        unitAccesses: {
          include: {
            role: {
              include: {
                rolePermissions: {
                  include: {
                    permission: { select: { key: true } },
                  },
                },
              },
            },
          },
        },
      },
    });

    if (
      !user ||
      user.status !== 'ACTIVE' ||
      !user.role ||
      user.role.deletedAt !== null ||
      !user.organization ||
      user.organization.status !== 'ACTIVE' ||
      user.organization.deletedAt !== null
    ) {
      throw new ApiException(
        HttpStatus.UNAUTHORIZED,
        'TOKEN_REVOKED',
        'Sessão inválida ou conta inativa.',
      );
    }

    if (
      user.passwordChangedAt &&
      typeof payload.iat === 'number' &&
      payload.iat * 1000 < user.passwordChangedAt.getTime()
    ) {
      throw new ApiException(
        HttpStatus.UNAUTHORIZED,
        'TOKEN_REVOKED',
        'Sessão revogada após alteração de senha.',
      );
    }

    const activeSessionCount = await this.prisma.refreshToken.count({
      where: {
        organizationId: user.organizationId,
        userId: user.id,
        familyId: payload.sid,
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
    });

    if (activeSessionCount === 0) {
      throw new ApiException(
        HttpStatus.UNAUTHORIZED,
        'TOKEN_REVOKED',
        'Sessão encerrada ou revogada.',
      );
    }

    const unitRoleOverrides: AuthenticatedUser['unitRoleOverrides'] = {};
    for (const access of user.unitAccesses) {
      if (access.role && access.role.deletedAt === null) {
        unitRoleOverrides[access.unitId] = {
          roleId: access.role.id,
          roleCode: access.role.code,
          roleName: access.role.name,
          permissions: extractValidPermissions(access.role.rolePermissions),
        };
      }
    }

    request.user = {
      userId: user.id,
      organizationId: user.organizationId,
      sessionFamilyId: payload.sid,
      roleId: user.role.id,
      roleCode: user.role.code,
      roleName: user.role.name,
      permissions: extractValidPermissions(user.role.rolePermissions),
      allUnitsAccess: user.allUnitsAccess,
      accessibleUnitIds: user.unitAccesses.map((access) => access.unitId),
      unitRoleOverrides,
    };

    return true;
  }
}
