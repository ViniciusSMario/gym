import { describe, expect, it } from 'vitest';
import {
  AuthTokensSchema,
  MemberSchema,
  OrganizationBrandingSchema,
  SafeAssetUrlSchema,
  SessionUserSchema,
  UpdateOrganizationBrandingSchema,
} from './index';

describe('URLs de assets e transporte de refresh token', () => {
  it.each([
    'https://cdn.example.com/logo.png',
    'https://cdn.example.com/logo.png?v=2#brand',
    '/uploads/logo.png',
    '/uploads/avatar.png?v=2',
  ])('aceita HTTPS e caminho local: %s', (url) => {
    expect(SafeAssetUrlSchema.parse(url)).toBe(url);
    expect(SessionUserSchema.shape.avatarUrl.parse(url)).toBe(url);
    expect(MemberSchema.shape.avatarUrl.parse(url)).toBe(url);
    expect(UpdateOrganizationBrandingSchema.parse({ logoUrl: url, faviconUrl: url, logoDarkUrl: url }))
      .toEqual({ logoUrl: url, faviconUrl: url, logoDarkUrl: url });
  });

  it.each([
    '', 'javascript:alert(1)', 'JaVaScRiPt:alert(1)', 'data:image/svg+xml,<svg/>',
    'http://cdn.example.com/logo.png', 'file:///tmp/logo.png', 'vbscript:alert(1)',
    '//evil.example/logo.png', '/\\evil.example/logo.png', '/%2fevil.example/logo.png',
    '/%5cevil.example/logo.png', '/%252fevil.example/logo.png',
    '/uploads/../secret', '/uploads/%2e%2e/secret', '/uploads/./logo.png',
    '/uploads/%00logo.png', '/uploads/%0alogo.png', '/uploads/%zz.png',
    '\nhttps://cdn.example.com/logo.png', 'https://cdn.example.com/lo\tgo.png',
    ' https://cdn.example.com/logo.png', 'https://user:password@cdn.example.com/logo.png',
    'uploads/logo.png',
  ])('rejeita esquema ou caminho inseguro: %s', (url) => {
    expect(SafeAssetUrlSchema.safeParse(url).success).toBe(false);
    expect(SessionUserSchema.shape.avatarUrl.safeParse(url).success).toBe(false);
    expect(MemberSchema.shape.avatarUrl.safeParse(url).success).toBe(false);
    for (const field of ['logoUrl', 'faviconUrl', 'logoDarkUrl']) {
      expect(UpdateOrganizationBrandingSchema.safeParse({ [field]: url }).success).toBe(false);
    }
  });

  it('mantém branding e avatar nulos compatíveis com a Fase 0', () => {
    expect(OrganizationBrandingSchema.parse({
      brandName: null, logoUrl: null, faviconUrl: null, primaryColor: null, accentColor: null,
    }).logoUrl).toBeNull();
    expect(SessionUserSchema.shape.avatarUrl.parse(null)).toBeNull();
  });

  it('aceita resposta com refresh apenas em cookie e mantém clientes explícitos compatíveis', () => {
    const tokens = {
      tokenType: 'Bearer', accessToken: 'example-access-token',
      accessTokenExpiresAt: '2026-12-12T12:00:00.000Z',
      refreshTokenExpiresAt: '2026-12-19T12:00:00.000Z',
    };
    expect(AuthTokensSchema.parse(tokens)).not.toHaveProperty('refreshToken');
    expect(AuthTokensSchema.parse({ ...tokens, refreshToken: 'example-refresh-token' }).refreshToken)
      .toBe('example-refresh-token');
    expect(AuthTokensSchema.safeParse({ ...tokens, refreshToken: '' }).success).toBe(false);
  });
});
