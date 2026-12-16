import type { ExecutionContext } from '@nestjs/common';
import type { Reflector } from '@nestjs/core';
import { PERMISSIONS, TENANT_HEADERS } from '@shapeiro/contracts';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuditService } from '../../modules/audit/audit.service';
import type { PrismaService } from '../../prisma/prisma.service';
import { ApiException } from '../exceptions/api.exception';
import type { AuthenticatedUser, RequestWithContext } from '../types/request-context';
import { computeSingleUnitMode, resolveActiveUnitId } from '../utils/single-unit-mode';
import { TenantGuard } from './tenant.guard';

function makeContext(request: Partial<RequestWithContext>): ExecutionContext {
  return {
    getHandler: () => (() => undefined),
    getClass: () => class DummyController {},
    switchToHttp: () => ({
      getRequest: () => request,
    }),
  } as unknown as ExecutionContext;
}

function makeUser(overrides: Partial<AuthenticatedUser> = {}): AuthenticatedUser {
  return {
    userId: 'usr_a',
    organizationId: 'org_a',
    sessionFamilyId: 'fam_a',
    roleId: 'role_a',
    roleCode: 'ADMIN',
    roleName: 'Admin',
    permissions: [PERMISSIONS.UNITS_READ],
    allUnitsAccess: false,
    accessibleUnitIds: ['unit_a1'],
    unitRoleOverrides: {},
    ...overrides,
  };
}

describe('computeSingleUnitMode & resolveActiveUnitId (UNIT-04)', () => {
  it('retorna true apenas quando existe exatamente 1 unidade ativa não soft-deleted', () => {
    expect(computeSingleUnitMode([])).toBe(false);
    expect(
      computeSingleUnitMode([{ isActive: true, deletedAt: null }]),
    ).toBe(true);
    expect(
      computeSingleUnitMode([
        { isActive: true, deletedAt: null },
        { isActive: true, deletedAt: null },
      ]),
    ).toBe(false);
    expect(
      computeSingleUnitMode([
        { isActive: true, deletedAt: null },
        { isActive: false, deletedAt: null },
        { isActive: true, deletedAt: new Date() },
      ]),
    ).toBe(true);
  });

  it('prioriza unidade solicitada válida, depois padrão do usuário, depois padrão da org', () => {
    const units = [
      { id: 'u1', isDefault: false },
      { id: 'u2', isDefault: true },
    ];
    expect(resolveActiveUnitId(units, 'u1', 'u2')).toBe('u1');
    expect(resolveActiveUnitId(units, 'u_invalida', 'u1')).toBe('u1');
    expect(resolveActiveUnitId(units, null, null)).toBe('u2');
    expect(resolveActiveUnitId([], 'u1', null)).toBeNull();
  });
});

describe('TenantGuard — isolamento multi-tenant e validação x-unit-id', () => {
  let reflector: { getAllAndOverride: ReturnType<typeof vi.fn> };
  let prisma: { unit: { findFirst: ReturnType<typeof vi.fn> } };
  let auditService: { record: ReturnType<typeof vi.fn> };
  let guard: TenantGuard;

  beforeEach(() => {
    reflector = { getAllAndOverride: vi.fn().mockReturnValue(false) };
    prisma = { unit: { findFirst: vi.fn() } };
    auditService = { record: vi.fn().mockResolvedValue(undefined) };

    guard = new TenantGuard(
      reflector as unknown as Reflector,
      prisma as unknown as PrismaService,
      auditService as unknown as AuditService,
    );
  });

  it('bloqueia tentativa de forjar organizationId do Tenant B no body e grava AuditLog', async () => {
    const req: Partial<RequestWithContext> = {
      user: makeUser({ organizationId: 'org_a' }),
      headers: {},
      body: { name: 'Hack', organizationId: 'org_b' },
      query: {},
      url: '/api/v1/units',
      ip: '127.0.0.1',
    };

    await expect(guard.canActivate(makeContext(req))).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
    });

    expect(auditService.record).toHaveBeenCalledWith(
      expect.objectContaining({
        organizationId: 'org_a',
        action: 'security.cross_tenant_blocked',
        resourceId: 'org_b',
      }),
    );
  });

  it('bloqueia header x-unit-id pertencente ao Tenant B (403 TENANT_ACCESS_DENIED) e audita', async () => {
    prisma.unit.findFirst.mockResolvedValue(null);

    const req: Partial<RequestWithContext> = {
      user: makeUser({ organizationId: 'org_a', allUnitsAccess: true }),
      headers: { [TENANT_HEADERS.UNIT_ID]: 'unit_b1' },
      body: {},
      query: {},
      url: '/api/v1/units',
    };

    await expect(guard.canActivate(makeContext(req))).rejects.toMatchObject({
      code: 'TENANT_ACCESS_DENIED',
    });

    expect(prisma.unit.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: 'unit_b1',
          organizationId: 'org_a',
        }),
      }),
    );
    expect(auditService.record).toHaveBeenCalledWith(
      expect.objectContaining({
        organizationId: 'org_a',
        action: 'security.cross_tenant_blocked',
        resourceId: 'unit_b1',
      }),
    );
  });

  it('bloqueia staff restrito à unit_a1 tentando enviar x-unit-id da unit_a2 (RBAC-04)', async () => {
    prisma.unit.findFirst.mockResolvedValue({ id: 'unit_a2', organizationId: 'org_a' });

    const req: Partial<RequestWithContext> = {
      user: makeUser({
        organizationId: 'org_a',
        allUnitsAccess: false,
        accessibleUnitIds: ['unit_a1'],
      }),
      headers: { [TENANT_HEADERS.UNIT_ID]: 'unit_a2' },
      body: {},
      query: {},
      url: '/api/v1/units',
    };

    await expect(guard.canActivate(makeContext(req))).rejects.toThrow(ApiException);
    await expect(guard.canActivate(makeContext(req))).rejects.toMatchObject({
      code: 'UNIT_ACCESS_DENIED',
    });
  });

  it('permite x-unit-id válida da mesma organização e popula request.tenant', async () => {
    prisma.unit.findFirst.mockResolvedValue({ id: 'unit_a1', organizationId: 'org_a' });

    const req: Partial<RequestWithContext> = {
      user: makeUser({
        organizationId: 'org_a',
        allUnitsAccess: false,
        accessibleUnitIds: ['unit_a1'],
      }),
      headers: { [TENANT_HEADERS.UNIT_ID]: 'unit_a1' },
      body: {},
      query: {},
      requestId: 'req_12345678',
      url: '/api/v1/units',
    };

    const allowed = await guard.canActivate(makeContext(req));
    expect(allowed).toBe(true);
    expect(req.tenant).toEqual({
      organizationId: 'org_a',
      unitId: 'unit_a1',
      requestId: 'req_12345678',
    });
  });
});
