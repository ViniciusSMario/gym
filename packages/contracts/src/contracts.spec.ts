import { describe, expect, it } from 'vitest';
import {
  ALL_PERMISSION_KEYS,
  ApiErrorEnvelopeSchema,
  createApiErrorEnvelope,
  LoginRequestSchema,
  LoginResponseSchema,
  MODULE_CATALOG,
  MODULE_KEYS,
  OrganizationSchema,
  PERMISSION_CATALOG,
  PERMISSIONS,
  RefreshTokenRequestSchema,
  SessionUserSchema,
  UnitSchema,
} from './index';

const NOW = '2026-12-11T16:30:00.000Z';

describe('@shapeiro/contracts — Fase 0', () => {
  it('valida SessionUser com singleUnitMode booleano obrigatório', () => {
    const validSession = {
      id: 'usr_01',
      organizationId: 'org_01',
      email: 'admin@shapeiro.local',
      fullName: 'Ana Costa',
      displayName: 'Ana',
      avatarUrl: null,
      locale: 'pt-BR',
      status: 'ACTIVE',
      role: {
        id: 'rol_01',
        code: 'OWNER',
        name: 'Proprietário',
      },
      permissions: [PERMISSIONS.ORGANIZATION_READ, PERMISSIONS.UNITS_READ],
      allUnitsAccess: true,
      singleUnitMode: true,
      activeUnitId: 'uni_01',
      accessibleUnits: [
        {
          id: 'uni_01',
          organizationId: 'org_01',
          name: 'Unidade Centro',
          slug: 'centro',
          code: 'CTR-01',
          timezone: 'America/Sao_Paulo',
          isDefault: true,
          isActive: true,
        },
      ],
      enabledModules: ['core', 'finance'],
      organization: {
        id: 'org_01',
        name: 'Academia Shapeiro',
        slug: 'academia-shapeiro',
        locale: 'pt-BR',
        timezone: 'America/Sao_Paulo',
        currency: 'BRL',
        status: 'ACTIVE',
        branding: {
          brandName: 'Shapeiro',
          logoUrl: null,
          faviconUrl: null,
          primaryColor: '#d95838',
          accentColor: '#267d4c',
        },
      },
    };

    const parsed = SessionUserSchema.parse(validSession);
    expect(parsed.singleUnitMode).toBe(true);
    expect(parsed.organizationId).toBe('org_01');

    const { singleUnitMode: _omitted, ...missingSingleUnit } = validSession;
    expect(() => SessionUserSchema.parse(missingSingleUnit)).toThrow();
  });

  it('valida Organization e Unit completos', () => {
    const org = OrganizationSchema.parse({
      id: 'org_01',
      name: 'Academia Shapeiro',
      slug: 'academia-shapeiro',
      legalName: 'Shapeiro Esportes LTDA',
      document: '12345678000199',
      locale: 'pt-BR',
      timezone: 'America/Sao_Paulo',
      currency: 'BRL',
      status: 'ACTIVE',
      branding: {
        brandName: 'Shapeiro',
        logoUrl: null,
        faviconUrl: null,
        primaryColor: '#d95838',
        accentColor: null,
      },
      enabledModules: ['core'],
      createdAt: NOW,
      updatedAt: NOW,
    });
    expect(org.slug).toBe('academia-shapeiro');

    const unit = UnitSchema.parse({
      id: 'uni_01',
      organizationId: org.id,
      name: 'Unidade Centro',
      slug: 'unidade-centro',
      code: 'U01',
      email: 'centro@shapeiro.local',
      phone: '+5511999990000',
      timezone: 'America/Sao_Paulo',
      isDefault: true,
      isActive: true,
      address: {
        addressLine1: 'Rua Exemplo, 100',
        addressLine2: null,
        neighborhood: 'Centro',
        city: 'São Paulo',
        state: 'SP',
        postalCode: '01000-000',
        country: 'BR',
      },
      createdAt: NOW,
      updatedAt: NOW,
    });
    expect(unit.organizationId).toBe(org.id);
  });

  it('normaliza e valida payloads de login e refresh', () => {
    const login = LoginRequestSchema.parse({
      email: '  ADMIN@Shapeiro.local ',
      password: 'strong-password-123',
      organizationSlug: 'academia-shapeiro',
    });
    expect(login.email).toBe('admin@shapeiro.local');

    expect(() =>
      LoginRequestSchema.parse({
        email: 'invalido',
        password: '123',
      }),
    ).toThrow();

    const refresh = RefreshTokenRequestSchema.parse({
      refreshToken: 'rt_opaque_token_sample',
    });
    expect(refresh.refreshToken).toBe('rt_opaque_token_sample');

    const loginResponse = LoginResponseSchema.parse({
      tokens: {
        tokenType: 'Bearer',
        accessToken: 'jwt.access.sample',
        accessTokenExpiresAt: NOW,
        refreshToken: 'rt_sample',
        refreshTokenExpiresAt: NOW,
      },
      user: {
        id: 'usr_01',
        organizationId: 'org_01',
        email: 'admin@shapeiro.local',
        fullName: 'Ana Costa',
        displayName: null,
        avatarUrl: null,
        locale: 'pt-BR',
        status: 'ACTIVE',
        role: { id: 'rol_01', code: 'OWNER', name: 'Proprietário' },
        permissions: [PERMISSIONS.ORGANIZATION_READ],
        allUnitsAccess: true,
        singleUnitMode: false,
        activeUnitId: null,
        accessibleUnits: [],
        enabledModules: ['core'],
        organization: {
          id: 'org_01',
          name: 'Academia Shapeiro',
          slug: 'academia-shapeiro',
          locale: 'pt-BR',
          timezone: 'America/Sao_Paulo',
          currency: 'BRL',
          status: 'ACTIVE',
          branding: {
            brandName: null,
            logoUrl: null,
            faviconUrl: null,
            primaryColor: null,
            accentColor: null,
          },
        },
      },
    });
    expect(loginResponse.tokens.tokenType).toBe('Bearer');
  });

  it('valida envelope padrão de erro da API', () => {
    const envelope = createApiErrorEnvelope({
      code: 'VALIDATION_ERROR',
      message: 'Dados inválidos na requisição',
      statusCode: 400,
      requestId: 'req_123',
      path: '/api/v1/auth/login',
      details: [
        {
          field: 'email',
          code: 'invalid_string',
          message: 'E-mail inválido',
        },
      ],
    });

    expect(ApiErrorEnvelopeSchema.parse(envelope).error.code).toBe('VALIDATION_ERROR');
  });

  it('mantém catálogo RBAC e de módulos sincronizado com as chaves canônicas', () => {
    const catalogPermissionKeys = PERMISSION_CATALOG.map((item) => item.key).sort();
    const allPermissionKeys = [...ALL_PERMISSION_KEYS].sort();
    expect(catalogPermissionKeys).toEqual(allPermissionKeys);

    const catalogModuleKeys = MODULE_CATALOG.map((item) => item.key).sort();
    const allModuleKeys = [...MODULE_KEYS].sort();
    expect(catalogModuleKeys).toEqual(allModuleKeys);
  });
});
