import { describe, expect, it } from 'vitest';
import { assertProductionEnv, productionEnvProblems } from './production-env';

const ok = {
  NODE_ENV: 'production',
  JWT_ACCESS_SECRET: 'q8Yk2v7N1bXr4tLz9wP0sD3fG6hJ5mC8aE1uR7iO2pK4',
  DATABASE_URL: 'postgresql://shapeiro:SenhaForte123@postgres:5432/shapeiro',
  CORS_ORIGINS: 'https://academia.exemplo.com.br',
};

describe('Ambiente de produção (Fase 9)', () => {
  it('configuração completa passa', () => {
    expect(productionEnvProblems(ok)).toEqual([]);
    expect(() => assertProductionEnv(ok)).not.toThrow();
  });

  it('recusa os valores de exemplo do .env.example', () => {
    const problems = productionEnvProblems({
      ...ok,
      JWT_ACCESS_SECRET: 'CHANGE_ME_JWT_ACCESS_SECRET_MIN_32_CHARS',
      DATABASE_URL: 'postgresql://shapeiro:CHANGE_ME_POSTGRES_PASSWORD@localhost:5432/shapeiro',
    });
    expect(problems).toHaveLength(2);
    expect(() => assertProductionEnv({ ...ok, DATABASE_URL: 'postgresql://shapeiro:shapeiro_dev_only@x/db' })).toThrow(/senha de exemplo/);
  });

  it('segredo curto, banco ausente e CORS vazio', () => {
    expect(productionEnvProblems({ NODE_ENV: 'production', JWT_ACCESS_SECRET: 'curto' })).toHaveLength(3);
  });

  it('fora de produção não confere nada', () => {
    expect(() => assertProductionEnv({ NODE_ENV: 'development' })).not.toThrow();
  });
});

describe('Cookie seguro (Fase 9)', () => {
  it('segue o NODE_ENV e aceita desligar na rede local', async () => {
    const { cookieSecure } = await import('../../modules/auth/auth.constants');
    expect(cookieSecure({ NODE_ENV: 'production' })).toBe(true);
    expect(cookieSecure({ NODE_ENV: 'development' })).toBe(false);
    expect(cookieSecure({ NODE_ENV: 'production', COOKIE_SECURE: 'false' })).toBe(false);
    expect(cookieSecure({ NODE_ENV: 'development', COOKIE_SECURE: 'true' })).toBe(true);
  });
});
