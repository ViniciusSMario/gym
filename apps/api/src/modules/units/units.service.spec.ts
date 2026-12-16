import { PERMISSIONS } from '@shapeiro/contracts';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../../common/types/request-context';
import type { PrismaService } from '../../prisma/prisma.service';
import type { AuditService } from '../audit/audit.service';
import { UnitsService } from './units.service';

function makeUnitRecord(id: string, organizationId: string, slug: string, isDefault = false) {
  const now = new Date('2026-12-11T16:30:00.000Z');
  return {
    id,
    organizationId,
    name: `Unidade ${slug}`,
    slug,
    code: slug.toUpperCase(),
    email: null,
    phone: null,
    timezone: 'America/Sao_Paulo',
    addressLine1: null,
    addressLine2: null,
    neighborhood: null,
    city: 'São Paulo',
    state: 'SP',
    postalCode: null,
    country: 'BR',
    isDefault,
    isActive: true,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
  };
}

describe('UnitsService — multi-tenancy e auditoria', () => {
  let prismaMock: {
    unit: {
      findMany: ReturnType<typeof vi.fn>;
      findFirst: ReturnType<typeof vi.fn>;
      updateMany: ReturnType<typeof vi.fn>;
      create: ReturnType<typeof vi.fn>;
      update: ReturnType<typeof vi.fn>;
    };
    userUnitAccess: { create: ReturnType<typeof vi.fn> };
    $queryRaw: ReturnType<typeof vi.fn>;
    $transaction: ReturnType<typeof vi.fn>;
  };
  let auditService: { record: ReturnType<typeof vi.fn> };
  let service: UnitsService;

  const adminUser: AuthenticatedUser = {
    userId: 'usr_admin_a',
    organizationId: 'org_a',
    sessionFamilyId: 'fam_a',
    roleId: 'role_admin',
    roleCode: 'ADMIN',
    roleName: 'Admin',
    permissions: [PERMISSIONS.UNITS_READ, PERMISSIONS.UNITS_CREATE],
    allUnitsAccess: true,
    accessibleUnitIds: [],
    unitRoleOverrides: {},
  };

  beforeEach(() => {
    prismaMock = {
      unit: {
        findMany: vi.fn(),
        findFirst: vi.fn(),
        updateMany: vi.fn().mockResolvedValue({ count: 0 }),
        create: vi.fn(),
        update: vi.fn(),
      },
      userUnitAccess: { create: vi.fn().mockResolvedValue({}) },
      $queryRaw: vi.fn().mockResolvedValue([{ id: 'org_a' }]),
      $transaction: vi.fn(async (cb: (tx: unknown) => Promise<unknown>) => cb(prismaMock)),
    };
    auditService = { record: vi.fn().mockResolvedValue(undefined) };
    service = new UnitsService(
      prismaMock as unknown as PrismaService,
      auditService as unknown as AuditService,
    );
  });

  it('lista unidades filtrando por organizationId e por accessibleUnitIds quando restrito', async () => {
    prismaMock.unit.findMany.mockResolvedValue([
      makeUnitRecord('u1', 'org_a', 'centro', true),
      makeUnitRecord('u2', 'org_a', 'sul', false),
    ]);

    const staffUser: AuthenticatedUser = {
      ...adminUser,
      allUnitsAccess: false,
      accessibleUnitIds: ['u1'],
    };

    const result = await service.listUnits('org_a', staffUser);
    expect(prismaMock.unit.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { organizationId: 'org_a', deletedAt: null },
      }),
    );
    expect(result.singleUnitMode).toBe(false);
    expect(result.items).toHaveLength(1);
    expect(result.items[0]!.id).toBe('u1');
  });

  it('consulta apenas unidade acessível do tenant', async () => {
    prismaMock.unit.findFirst.mockResolvedValue(makeUnitRecord('u1', 'org_a', 'centro'));
    const restricted = { ...adminUser, allUnitsAccess: false, accessibleUnitIds: ['u2'] };
    await expect(service.getUnit('org_a', restricted, 'u1')).rejects.toMatchObject({ code: 'UNIT_ACCESS_DENIED' });
  });

  it('PATCH isActive=false bloqueia desativar a última unidade ativa com trava da organização', async () => {
    prismaMock.unit.findFirst.mockResolvedValue(makeUnitRecord('u1', 'org_a', 'centro', true));
    (prismaMock.unit as unknown as { count: ReturnType<typeof vi.fn> }).count = vi.fn().mockResolvedValue(0);
    await expect(service.updateUnit('org_a', adminUser, 'u1', { isActive: false }))
      .rejects.toMatchObject({ code: 'CONFLICT', message: 'A organização precisa manter ao menos uma unidade ativa.' });
    const [sqlParts, orgParam] = prismaMock.$queryRaw.mock.calls[0]!;
    expect((sqlParts as string[]).join('?')).toMatch(/FROM organizations WHERE id = \? FOR UPDATE/);
    expect(orgParam).toBe('org_a');
    expect(prismaMock.unit.update).not.toHaveBeenCalled();
    expect(auditService.record).not.toHaveBeenCalled();
  });

  it('PATCH isActive=false desativa quando há outra unidade ativa e audita unit.updated', async () => {
    prismaMock.unit.findFirst.mockResolvedValue(makeUnitRecord('u1', 'org_a', 'centro'));
    (prismaMock.unit as unknown as { count: ReturnType<typeof vi.fn> }).count = vi.fn().mockResolvedValue(1);
    prismaMock.unit.update.mockResolvedValue({ ...makeUnitRecord('u1', 'org_a', 'centro'), isActive: false });
    const result = await service.updateUnit('org_a', adminUser, 'u1', { isActive: false });
    expect(result.isActive).toBe(false);
    expect(prismaMock.unit.update).toHaveBeenCalledWith({
      where: { organizationId_id: { organizationId: 'org_a', id: 'u1' } }, data: { isActive: false, isDefault: false },
    });
    expect(auditService.record).toHaveBeenCalledWith(expect.objectContaining({
      action: 'unit.updated', organizationId: 'org_a', metadata: { fields: ['isActive'] } }));
  });

  it('PATCH sem desativação não trava a organização', async () => {
    prismaMock.unit.findFirst.mockResolvedValue(makeUnitRecord('u1', 'org_a', 'centro'));
    prismaMock.unit.update.mockResolvedValue(makeUnitRecord('u1', 'org_a', 'centro'));
    await service.updateUnit('org_a', adminUser, 'u1', { name: 'Unidade Centro' });
    expect(prismaMock.$queryRaw).not.toHaveBeenCalled();
  });

  it('duas desativações simultâneas das 2 últimas unidades: só uma vence (lock serializa)', async () => {
    const active = new Set(['u1', 'u2']);
    let lockTail: Promise<void> = Promise.resolve();
    prismaMock.unit.findFirst.mockImplementation(async ({ where }: { where: { id: string } }) =>
      makeUnitRecord(where.id, 'org_a', where.id));
    prismaMock.$transaction.mockImplementation(async (cb: (tx: unknown) => Promise<unknown>) => {
      let release = () => {};
      let pending: Map<string, boolean> = new Map();
      const tx = {
        // Simula SELECT ... FOR UPDATE: espera a transação anterior terminar.
        $queryRaw: vi.fn(async () => {
          const previous = lockTail;
          lockTail = new Promise<void>((resolve) => { release = resolve; });
          await previous;
          return [{ id: 'org_a' }];
        }),
        unit: {
          count: vi.fn(async ({ where }: { where: { id: { not: string } } }) =>
            [...active].filter((unitId) => unitId !== where.id.not).length),
          update: vi.fn(async ({ where, data }: { where: { organizationId_id: { id: string } }; data: { isActive?: boolean } }) => {
            pending.set(where.organizationId_id.id, data.isActive ?? true);
            await new Promise((resolve) => setTimeout(resolve, 5));
            return { ...makeUnitRecord(where.organizationId_id.id, 'org_a', where.organizationId_id.id), isActive: false };
          }),
          findFirst: vi.fn(async ({ where }: { where: { id?: string } }) =>
            makeUnitRecord(where.id ?? 'u1', 'org_a', where.id ?? 'u1', true)),
          updateMany: vi.fn(),
        },
      };
      try {
        const result = await cb(tx);
        for (const [unitId, isActive] of pending) if (!isActive) active.delete(unitId); // commit
        return result;
      } finally {
        pending = new Map();
        release();
      }
    });

    const results = await Promise.allSettled([
      service.updateUnit('org_a', adminUser, 'u1', { isActive: false }),
      service.updateUnit('org_a', adminUser, 'u2', { isActive: false }),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const rejected = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
    expect(rejected).toHaveLength(1);
    expect(rejected[0]!.reason).toMatchObject({ code: 'CONFLICT' });
    expect(active.size).toBe(1);
  });
});

describe('UnitsService — unidade principal (BUSINESS-RULES §2)', () => {
  const admin: AuthenticatedUser = {
    userId: 'usr_admin_a', organizationId: 'org_a', sessionFamilyId: 'fam_a', roleId: 'role_admin',
    roleCode: 'ADMIN', roleName: 'Admin', permissions: [PERMISSIONS.UNITS_UPDATE, PERMISSIONS.UNITS_DELETE],
    allUnitsAccess: true, accessibleUnitIds: [], unitRoleOverrides: {},
  };

  function setup(units: Array<{ id: string; isDefault: boolean; isActive?: boolean; createdAt: string }>) {
    const rows = units.map((u) => ({ ...makeUnitRecord(u.id, 'org_a', u.id, u.isDefault),
      isActive: u.isActive ?? true, createdAt: new Date(u.createdAt) }));
    const matches = (row: (typeof rows)[number], where: Record<string, unknown>) =>
      Object.entries(where).every(([key, value]) => {
        if (key === 'organizationId') return true;
        if (key === 'id' && value && typeof value === 'object') return row.id !== (value as { not: string }).not;
        return (row as Record<string, unknown>)[key] === value;
      });
    const unit = {
      findFirst: vi.fn(async ({ where, orderBy }: { where: Record<string, unknown>; orderBy?: unknown }) => {
        const found = rows.filter((row) => matches(row, where));
        if (orderBy) found.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
        return found[0] ?? null;
      }),
      count: vi.fn(async ({ where }: { where: Record<string, unknown> }) => rows.filter((row) => matches(row, where)).length),
      updateMany: vi.fn(async ({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
        rows.filter((row) => matches(row, where)).forEach((row) => Object.assign(row, data));
        return { count: 1 };
      }),
      update: vi.fn(async ({ where, data }: { where: { organizationId_id: { id: string } }; data: Record<string, unknown> }) => {
        const row = rows.find((r) => r.id === where.organizationId_id.id)!;
        if ('deletedAt' in data && data.deletedAt) Object.assign(row, data);
        else Object.assign(row, data);
        return { ...row };
      }),
    };
    const prisma = { unit, $queryRaw: vi.fn().mockResolvedValue([]),
      $transaction: vi.fn(async (cb: (tx: unknown) => Promise<unknown>) => cb(prisma)) };
    const audit = { record: vi.fn().mockResolvedValue(undefined) };
    const service = new UnitsService(prisma as unknown as PrismaService, audit as unknown as AuditService);
    const defaults = () => rows.filter((r) => r.isDefault && r.isActive && !r.deletedAt).map((r) => r.id);
    return { service, rows, audit, defaults, prisma };
  }

  it('recusa desmarcar isDefault da única principal com 409 default_unit_required', async () => {
    const { service, defaults } = setup([
      { id: 'u1', isDefault: true, createdAt: '2026-01-01' }, { id: 'u2', isDefault: false, createdAt: '2026-02-01' }]);
    await expect(service.updateUnit('org_a', admin, 'u1', { isDefault: false }))
      .rejects.toMatchObject({ code: 'CONFLICT', details: [expect.objectContaining({ code: 'default_unit_required' })] });
    expect(defaults()).toEqual(['u1']);
  });

  it('recusa marcar como principal uma unidade inativa (409)', async () => {
    const { service } = setup([
      { id: 'u1', isDefault: true, createdAt: '2026-01-01' }, { id: 'u2', isDefault: false, isActive: false, createdAt: '2026-02-01' }]);
    await expect(service.updateUnit('org_a', admin, 'u2', { isDefault: true })).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  it('desativar a principal promove a ativa mais antiga e audita unit.default_promoted', async () => {
    const { service, defaults, audit } = setup([
      { id: 'u1', isDefault: true, createdAt: '2026-01-01' },
      { id: 'u3', isDefault: false, createdAt: '2026-05-01' },
      { id: 'u2', isDefault: false, createdAt: '2026-02-01' }]);
    const result = await service.updateUnit('org_a', admin, 'u1', { isActive: false });
    expect(result).toMatchObject({ isActive: false, isDefault: false });
    expect(defaults()).toEqual(['u2']);
    expect(audit.record).toHaveBeenCalledWith(expect.objectContaining({
      action: 'unit.default_promoted', resourceId: 'u2', metadata: expect.objectContaining({ previousUnitId: 'u1' }) }));
  });

  it('desativar unidade que não é principal não promove nada', async () => {
    const { service, defaults, audit } = setup([
      { id: 'u1', isDefault: true, createdAt: '2026-01-01' }, { id: 'u2', isDefault: false, createdAt: '2026-03-01' }]);
    await service.updateUnit('org_a', admin, 'u2', { isActive: false });
    expect(defaults()).toEqual(['u1']);
    expect(audit.record).not.toHaveBeenCalledWith(expect.objectContaining({ action: 'unit.default_promoted' }));
  });

  it('trocar a principal por outra ativa (isDefault:true) mantém exatamente uma principal', async () => {
    const { service, defaults } = setup([
      { id: 'u1', isDefault: true, createdAt: '2026-01-01' }, { id: 'u2', isDefault: false, createdAt: '2026-03-01' }]);
    await service.updateUnit('org_a', admin, 'u2', { isDefault: true });
    expect(defaults()).toEqual(['u2']);
  });
});
