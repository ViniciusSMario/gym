import { describe, expect, it } from 'vitest';
import { isLoginRequestPath, normalizeRequestPath } from '../src/common/guards/shapeiro-throttler.guard';
import { parseAndValidateCorsOrigins, resolveTrustProxyConfig } from '../src/main';
import { SafeBrandingSchema } from '../src/modules/organizations/organizations.controller';

describe('Regressões de configuração de segurança da Fase 0', () => {
  it('SEC-02: identifica login com query e barra final sem permitir bypass do rate limit', () => {
    for (const path of ['/api/v1/auth/login', '/api/v1/auth/login/', '/api/v1/auth/login/?q=1']) {
      expect(isLoginRequestPath({ originalUrl: path } as never)).toBe(true);
      expect(normalizeRequestPath({ originalUrl: path } as never)).toBe('/api/v1/auth/login');
    }
    expect(isLoginRequestPath({ originalUrl: '/api/v1/auth/logout' } as never)).toBe(false);
  });

  it('SEC-07: URLs de marca rejeitam esquemas executáveis e aceitam HTTPS', () => {
    const branding = {
      brandName: 'Shapeiro',
      logoUrl: 'https://assets.example/logo.svg',
      faviconUrl: null,
      primaryColor: '#d95838',
      accentColor: '#267d4c',
    };
    expect(SafeBrandingSchema.safeParse({ branding }).success).toBe(true);
    for (const url of ['javascript:alert(1)', 'data:text/html,<script>alert(1)</script>']) {
      expect(SafeBrandingSchema.safeParse({ branding: { ...branding, logoUrl: url } }).success).toBe(false);
      expect(SafeBrandingSchema.safeParse({ branding: { ...branding, faviconUrl: url } }).success).toBe(false);
    }
  });

  it('SEC-07: CORS com credenciais rejeita origem curinga e mantém allowlist explícita', () => {
    expect(() => parseAndValidateCorsOrigins('*')).toThrow();
    expect(() => parseAndValidateCorsOrigins('https://app.example,*')).toThrow();
    expect(parseAndValidateCorsOrigins('https://app.example, http://localhost:3000')).toEqual([
      'https://app.example',
      'http://localhost:3000',
    ]);
  });

  it('SEC-07: TRUST_PROXY habilita somente os saltos configurados', () => {
    expect(resolveTrustProxyConfig(undefined)).toBeUndefined();
    expect(resolveTrustProxyConfig('false')).toBe(false);
    expect(resolveTrustProxyConfig('true')).toBe(1);
    expect(resolveTrustProxyConfig('2')).toBe(2);
  });
});
