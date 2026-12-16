import { describe, expect, it } from 'vitest';
import { REFRESH_TOKEN_COOKIE_NAME } from '../../modules/auth/auth.constants';
import { isRefreshRequestPath, refreshSessionTracker } from './shapeiro-throttler.guard';

describe('ShapeiroThrottlerGuard — renovação de sessão', () => {
  it('reconhece /auth/refresh com barra final, query e maiúsculas', () => {
    expect(isRefreshRequestPath({ path: '/api/v1/auth/refresh' })).toBe(true);
    expect(isRefreshRequestPath({ path: '/api/v1/AUTH/Refresh/' })).toBe(true);
    expect(isRefreshRequestPath({ originalUrl: '/api/v1/auth/refresh?x=1' })).toBe(true);
    expect(isRefreshRequestPath({ path: '/api/v1/auth/login' })).toBe(false);
  });

  it('conta por sessão: cookies diferentes no mesmo IP caem em baldes diferentes', () => {
    const a = refreshSessionTracker({ ip: '10.0.0.1', cookies: { [REFRESH_TOKEN_COOKIE_NAME]: 'token-a' } });
    const b = refreshSessionTracker({ ip: '10.0.0.1', cookies: { [REFRESH_TOKEN_COOKIE_NAME]: 'token-b' } });
    expect(a).toMatch(/^refresh:[0-9a-f]{32}$/);
    expect(a).not.toBe(b);
    // O token nunca aparece em claro na chave do limite
    expect(a).not.toContain('token-a');
  });

  it('usa o token do body quando não há cookie', () => {
    const fromBody = refreshSessionTracker({ cookies: {}, body: { refreshToken: 'token-a' } });
    const fromCookie = refreshSessionTracker({ cookies: { [REFRESH_TOKEN_COOKIE_NAME]: 'token-a' } });
    expect(fromBody).toBe(fromCookie);
  });

  it('sem token ou com token grande demais devolve null (o guard cai para o IP)', () => {
    expect(refreshSessionTracker({ cookies: {} })).toBeNull();
    expect(refreshSessionTracker({ cookies: { [REFRESH_TOKEN_COOKIE_NAME]: 'x'.repeat(513) } })).toBeNull();
    expect(refreshSessionTracker({ cookies: {}, body: { refreshToken: 123 } })).toBeNull();
  });
});
