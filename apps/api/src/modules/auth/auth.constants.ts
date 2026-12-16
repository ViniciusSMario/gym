import type { CookieOptions } from 'express';

export const REFRESH_TOKEN_COOKIE_NAME = 'shapeiro_refresh_token';

/**
 * Cookie só por HTTPS em produção. `COOKIE_SECURE=false` existe para a instalação na rede local da
 * academia sem HTTPS (ex.: http://192.168.0.10); o guia de instalação explica o risco.
 */
export function cookieSecure(env: NodeJS.ProcessEnv = process.env): boolean {
  const flag = env.COOKIE_SECURE?.trim().toLowerCase();
  if (flag === 'false') return false;
  if (flag === 'true') return true;
  return env.NODE_ENV === 'production';
}

export function buildRefreshCookieOptions(maxAgeMs: number): CookieOptions {
  const apiPrefix = (process.env.API_PREFIX || 'api/v1').replace(/^\/+|\/+$/g, '');
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: cookieSecure(),
    path: `/${apiPrefix}/auth`,
    maxAge: maxAgeMs,
  };
}

export function buildClearRefreshCookieOptions(): CookieOptions {
  const apiPrefix = (process.env.API_PREFIX || 'api/v1').replace(/^\/+|\/+$/g, '');
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: cookieSecure(),
    path: `/${apiPrefix}/auth`,
  };
}

/** Cookie de sessão do app do aluno: outro nome e outro caminho, para não misturar com a equipe. */
export const MEMBER_REFRESH_COOKIE_NAME = 'shapeiro_member_refresh';

export function buildMemberRefreshCookieOptions(maxAgeMs?: number): CookieOptions {
  const apiPrefix = (process.env.API_PREFIX || 'api/v1').replace(/^\/+|\/+$/g, '');
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: cookieSecure(),
    path: `/${apiPrefix}/member-app/auth`,
    ...(maxAgeMs ? { maxAge: maxAgeMs } : {}),
  };
}
