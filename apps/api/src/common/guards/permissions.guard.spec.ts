import type { ExecutionContext } from '@nestjs/common';
import type { Reflector } from '@nestjs/core';
import { PERMISSIONS } from '@shapeiro/contracts';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuditService } from '../../modules/audit/audit.service';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';
import {
  ALLOW_AUTHENTICATED_KEY,
  REQUIRE_PERMISSIONS_KEY,
} from '../decorators/require-permissions.decorator';
import type { AuthenticatedUser, RequestWithContext } from '../types/request-context';
import { PermissionsGuard } from './permissions.guard';

function makeContext(request: Partial<RequestWithContext>): ExecutionContext {
  return {
    getHandler: () => (() => undefined),
    getClass: () => class DummyController {},
    switchToHttp: () => ({
      getRequest: () => request,
    }),
  } as unknown as ExecutionContext;
}

function makeUser(permissions: AuthenticatedUser['permissions']): AuthenticatedUser {
  return {
    userId: 'usr_1',
    organizationId: 'org_a',
    sessionFamilyId: 'fam_1',
    roleId: 'role_1',
    roleCode: 'VIEWER',
    roleName: 'Leitura',
    permissions,
    allUnitsAccess: true,
    accessibleUnitIds: ['unit_a1'],
    unitRoleOverrides: {},
  };
}

describe('PermissionsGuard (UNIT-03 — RBAC deny-by-default)', () => {
  let reflector: { getAllAndOverride: ReturnType<typeof vi.fn> };
  let auditService: { record: ReturnType<typeof vi.fn> };
  let guard: PermissionsGuard;

  beforeEach(() => {
    reflector = { getAllAndOverride: vi.fn() };
    auditService = { record: vi.fn().mockResolvedValue(undefined) };
    guard = new PermissionsGuard(
      reflector as unknown as Reflector,
      auditService as unknown as AuditService,
    );
  });

  it('dispensa autorização em rotas marcadas com @Public()', async () => {
    reflector.getAllAndOverride.mockImplementation((key: string) => key === IS_PUBLIC_KEY);

    const allowed = await guard.canActivate(makeContext({ headers: {} }));
    expect(allowed).toBe(true);
    expect(auditService.record).not.toHaveBeenCalled();
  });

  it('nega por padrão (deny-by-default) rota privada sem @RequirePermissions e grava AuditLog', async () => {
    reflector.getAllAndOverride.mockReturnValue(undefined);

    const req: Partial<RequestWithContext> = {
      user: makeUser([PERMISSIONS.UNITS_READ]),
      headers: {},
      method: 'GET',
      url: '/api/v1/secret-route',
    };

    await expect(guard.canActivate(makeContext(req))).rejects.toMatchObject({
      code: 'PERMISSION_DENIED',
    });

    expect(auditService.record).toHaveBeenCalledWith(
      expect.objectContaining({
        organizationId: 'org_a',
        action: 'security.permission_denied',
      }),
    );
  });

  it('bloqueia quando falta qualquer uma das permissões requeridas', async () => {
    reflector.getAllAndOverride.mockImplementation((key: string) => {
      if (key === REQUIRE_PERMISSIONS_KEY) {
        return [PERMISSIONS.UNITS_READ, PERMISSIONS.UNITS_CREATE];
      }
      return false;
    });

    const req: Partial<RequestWithContext> = {
      user: makeUser([PERMISSIONS.UNITS_READ]),
      headers: {},
      method: 'POST',
      url: '/api/v1/units',
    };

    await expect(guard.canActivate(makeContext(req))).rejects.toMatchObject({
      code: 'PERMISSION_DENIED',
    });
    expect(auditService.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'security.permission_denied',
        metadata: expect.objectContaining({
          missingPermissions: [PERMISSIONS.UNITS_CREATE],
        }),
      }),
    );
  });

  it('libera quando o usuário possui todas as permissões requeridas ou @AllowAuthenticated()', async () => {
    reflector.getAllAndOverride.mockImplementation((key: string) => {
      if (key === REQUIRE_PERMISSIONS_KEY) {
        return [PERMISSIONS.UNITS_READ, PERMISSIONS.UNITS_CREATE];
      }
      return false;
    });

    const ok = await guard.canActivate(
      makeContext({
        user: makeUser([PERMISSIONS.UNITS_READ, PERMISSIONS.UNITS_CREATE]),
        headers: {},
      }),
    );
    expect(ok).toBe(true);

    reflector.getAllAndOverride.mockImplementation((key: string) => key === ALLOW_AUTHENTICATED_KEY);
    const okAuth = await guard.canActivate(
      makeContext({
        user: makeUser([]),
        headers: {},
      }),
    );
    expect(okAuth).toBe(true);
  });
});
