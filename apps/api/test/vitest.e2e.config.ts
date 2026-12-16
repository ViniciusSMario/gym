import { defineConfig } from 'vitest/config';
import { decoratorMetadataPlugin } from './vitest-decorator-metadata.plugin';

/**
 * Configuração Vitest dedicada à suíte de integração Supertest + PostgreSQL real (Fase 0).
 * Execução (a partir de apps/api, com PostgreSQL de teste migrado):
 *   DATABASE_URL=postgresql://.../shapeiro_test npm run test:e2e
 *
 * O plugin de metadados é obrigatório: sem ele a injeção do Nest por tipo
 * falha (Reflector indefinido nos guards) e todas as rotas retornam 500.
 */
export default defineConfig({
  plugins: [decoratorMetadataPlugin()],
  esbuild: false,
  test: {
    environment: 'node',
    globals: true,
    include: ['test/**/*.e2e-spec.ts'],
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
