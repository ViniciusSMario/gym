import { describe, expect, it } from 'vitest';
import {
  AuditLogListResponseSchema, AuditLogSchema, AuditQuerySchema,
  CreateRoleBodySchema, CreateRoleSchema, CreateUserBodySchema, CreateUserSchema,
  PERMISSIONS, UnitListResponseSchema, UpdateRoleBodySchema, UpdateRoleSchema,
  UpdateUserBodySchema, UpdateUserSchema, UserListResponseSchema, UserSchema,
} from './index';

const NOW = '2026-12-12T10:00:00.000Z';
// Exemplos de contrato; nenhuma credencial ou registro real é usado nos testes.
const createUser = {
  email: 'ADMIN@example.com', password: 'example-password', fullName: 'Pessoa Exemplo', roleId: 'role-1',
};
const user = {
  id: 'user-1', organizationId: 'org-1', email: 'admin@example.com', fullName: 'Pessoa Exemplo',
  displayName: null, phone: null, avatarUrl: null, locale: 'pt-BR', roleId: 'role-1',
  status: 'ACTIVE', allUnitsAccess: false, unitIds: ['unit-1'], specialties: [], crefNumber: null, createdAt: NOW, updatedAt: NOW,
};
const auditLog = {
  id: 'audit-1', organizationId: 'org-1', unitId: null, actorUserId: null,
  action: 'user.created', resourceType: 'user', resourceId: 'user-1', requestId: null,
  ipAddress: null, userAgent: null, metadata: null, createdAt: NOW,
};

describe('Gestão — usuários internos', () => {
  it('preserva os campos serializados e o array direto de GET /users', () => {
    expect(UserSchema.parse(user)).toEqual(user);
    expect(UserListResponseSchema.parse([user])).toEqual([user]);
    expect(UserListResponseSchema.parse([])).toEqual([]);
    expect(UserListResponseSchema.safeParse({ items: [user] }).success).toBe(false);
    expect(UserSchema.parse({ ...user, password: 'example-password', passwordHash: 'example-hash' }))
      .toEqual(user);
    for (const field of Object.keys(user)) {
      const missing: Record<string, unknown> = { ...user };
      delete missing[field];
      expect(UserSchema.safeParse(missing).success, field).toBe(false);
    }
  });

  it('mantém defaults de criação e não normaliza o e-mail antes do serviço', () => {
    expect(CreateUserSchema.parse(createUser)).toEqual({ ...createUser, allUnitsAccess: true, unitIds: [], specialties: [] });
    expect(CreateUserSchema.safeParse({ ...createUser, email: ' admin@example.com ' }).success).toBe(false);
    expect(CreateUserSchema.parse({ ...createUser, organizationId: 'other-org' }))
      .not.toHaveProperty('organizationId');
    expect(CreateUserSchema.parse({ ...createUser, roleId: 'r'.repeat(100), unitIds: ['u'.repeat(100)] }).roleId)
      .toHaveLength(100); // O controller exige somente min(1) para estas referências.
  });

  it('mantém PATCH parcial, sem aplicar defaults ou apagar acesso omitido', () => {
    expect(UpdateUserSchema.parse({})).toEqual({});
    expect(UpdateUserSchema.parse({ fullName: 'Nome Alterado' })).toEqual({ fullName: 'Nome Alterado' });
    const update = { displayName: null, phone: null, avatarUrl: null, allUnitsAccess: false, unitIds: [] };
    expect(UpdateUserSchema.parse(update)).toEqual(update);
    expect(UpdateUserSchema.parse({ password: 'example-new-password' })).toEqual({ password: 'example-new-password' });
    expect(CreateUserSchema).toBe(CreateUserBodySchema);
    expect(UpdateUserSchema).toBe(UpdateUserBodySchema);
  });

  it.each([
    { email: 'invalid' }, { password: 'short' }, { password: 'p'.repeat(129) },
    { fullName: 'A' }, { fullName: 'n'.repeat(161) }, { displayName: 'n'.repeat(101) },
    { phone: '1'.repeat(33) }, { locale: 'p' }, { locale: 'p'.repeat(17) },
    { roleId: '' }, { unitIds: [''] }, { status: 'DELETED' }, { allUnitsAccess: 'true' },
    { avatarUrl: 'javascript:alert(1)' }, { avatarUrl: 'data:image/png;base64,example' },
  ])('rejeita campos inválidos em POST e PATCH: %j', (invalid) => {
    expect(CreateUserSchema.safeParse({ ...createUser, ...invalid }).success).toBe(false);
    expect(UpdateUserSchema.safeParse(invalid).success).toBe(false);
  });

  it('aceita limites, status existentes, URLs seguras e duplicatas para validação pelo serviço', () => {
    const fields = { password: 'p'.repeat(128), fullName: 'n'.repeat(160), displayName: 'n'.repeat(100),
      phone: '1'.repeat(32), locale: 'p'.repeat(16), unitIds: ['unit-1', 'unit-1'] };
    expect(CreateUserSchema.parse({ ...createUser, ...fields })).toMatchObject(fields);
    for (const status of ['ACTIVE', 'INVITED', 'SUSPENDED', 'INACTIVE']) {
      expect(CreateUserSchema.parse({ ...createUser, status }).status).toBe(status);
    }
    for (const avatarUrl of ['/uploads/avatar.png', 'https://cdn.example.com/avatar.png', null]) {
      expect(CreateUserSchema.parse({ ...createUser, avatarUrl }).avatarUrl).toBe(avatarUrl);
    }
  });
});

describe('Gestão — perfis', () => {
  const role = { code: 'CUSTOM_ROLE_2', name: 'Perfil Exemplo' };

  it('preserva defaults, descrições nulas e permissões do catálogo', () => {
    expect(CreateRoleSchema.parse(role)).toEqual({ ...role, permissions: [] });
    const full = { ...role, description: null, permissions: [PERMISSIONS.USERS_READ] };
    expect(CreateRoleSchema.parse(full)).toEqual(full);
    expect(CreateRoleSchema.parse({ ...role, permissions: [PERMISSIONS.USERS_READ, PERMISSIONS.USERS_READ] }).permissions)
      .toHaveLength(2); // A rejeição de duplicatas pertence ao serviço atual.
    expect(CreateRoleSchema).toBe(CreateRoleBodySchema);
    expect(UpdateRoleSchema).toBe(UpdateRoleBodySchema);
  });

  it('PATCH não recebe code nem aplica defaults de permissões', () => {
    expect(UpdateRoleSchema.parse({ code: 'IGNORED' })).toEqual({});
    expect(UpdateRoleSchema.parse({ name: 'Novo Nome' })).toEqual({ name: 'Novo Nome' });
    expect(UpdateRoleSchema.parse({ permissions: [], description: null })).toEqual({ permissions: [], description: null });
  });

  it.each(['aA', '1ADMIN', '_ADMIN', 'A-B', 'A B', 'A', 'A'.repeat(65)])('rejeita code inválido: %s', (code) => {
    expect(CreateRoleSchema.safeParse({ ...role, code }).success).toBe(false);
  });

  it('mantém os limites de code, name, description e as chaves válidas', () => {
    expect(CreateRoleSchema.parse({ code: 'A'.repeat(64), name: 'n'.repeat(120), description: 'd'.repeat(500) }).code)
      .toHaveLength(64);
    for (const fields of [{ name: 'A' }, { name: 'n'.repeat(121) }, { description: 'd'.repeat(501) }, { permissions: ['unknown.read'] }]) {
      expect(CreateRoleSchema.safeParse({ ...role, ...fields }).success).toBe(false);
      expect(UpdateRoleSchema.safeParse(fields).success).toBe(false);
    }
  });
});

describe('Gestão — auditoria e unidades', () => {
  it('preserva nulabilidade, data ISO e metadata JSON (objetos, arrays e escalares)', () => {
    for (const metadata of [null, 'text', 12, true, [1, null, { nested: false }], { fields: ['name'], count: 2 }]) {
      expect(AuditLogSchema.parse({ ...auditLog, metadata })).toEqual({ ...auditLog, metadata });
    }
    expect(AuditLogSchema.safeParse({ ...auditLog, metadata: { invalid: undefined } }).success).toBe(false);
    expect(AuditLogSchema.safeParse({ ...auditLog, metadata: undefined }).success).toBe(false);
    expect(AuditLogSchema.safeParse({ ...auditLog, createdAt: new Date(NOW) }).success).toBe(false);
  });

  it('valida páginas de auditoria com e sem continuação, sem envelope numérico', () => {
    for (const nextCursor of ['audit-1', null]) {
      const page = { items: [auditLog], nextCursor };
      expect(AuditLogListResponseSchema.parse(page)).toEqual(page);
    }
    expect(AuditLogListResponseSchema.parse({ items: [], nextCursor: null })).toEqual({ items: [], nextCursor: null });
    expect(AuditLogListResponseSchema.safeParse({ items: [] }).success).toBe(false);
  });

  it('preserva coerção, valor padrão e filtros do controller de auditoria', () => {
    expect(AuditQuerySchema.parse({})).toEqual({ take: 50 });
    expect(AuditQuerySchema.parse({ take: '100', cursor: 'a'.repeat(100), action: 'user.created', organizationId: 'ignored' }))
      .toEqual({ take: 100, cursor: 'a'.repeat(100), action: 'user.created' });
    expect(AuditQuerySchema.parse({ take: '1', action: 'a'.repeat(120) }).take).toBe(1);
    for (const query of [{ take: '0' }, { take: '101' }, { take: '1.5' }, { take: 'abc' }, { cursor: '' }, { action: '' }, { action: 'a'.repeat(121) }]) {
      expect(AuditQuerySchema.safeParse(query).success).toBe(false);
    }
  });

  it('valida o envelope de GET /units com todos os campos de Unit', () => {
    const unit = { id: 'unit-1', organizationId: 'org-1', name: 'Unidade Exemplo', slug: 'unidade-exemplo',
      code: null, email: null, phone: null, instagram: null, openingHours: null, timezone: 'America/Sao_Paulo', isDefault: true, isActive: true,
      address: { addressLine1: null, addressLine2: null, neighborhood: null, city: null, state: null, postalCode: null, country: 'BR' },
      createdAt: NOW, updatedAt: NOW };
    expect(UnitListResponseSchema.parse({ items: [unit], singleUnitMode: true }))
      .toEqual({ items: [unit], singleUnitMode: true });
    expect(UnitListResponseSchema.parse({ items: [], singleUnitMode: false })).toEqual({ items: [], singleUnitMode: false });
    expect(UnitListResponseSchema.safeParse({ items: [unit] }).success).toBe(false);
    expect(UnitListResponseSchema.safeParse({ items: [], singleUnitMode: 'true' }).success).toBe(false);
  });
});
