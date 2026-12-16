import ts from 'typescript';
import type { Plugin } from 'vite';

/**
 * O Vitest transpila TypeScript com esbuild, que NÃO emite `design:paramtypes`
 * (emitDecoratorMetadata). Sem esses metadados o Nest não resolve injeção por
 * tipo no construtor e injeta `undefined` (ex.: Reflector nos guards globais),
 * fazendo toda rota responder 500. Este plugin transpila os .ts da API com o
 * compilador TypeScript, igual ao `nest build`, mantendo o comportamento real.
 */
export function decoratorMetadataPlugin(): Plugin {
  return {
    name: 'shapeiro:ts-decorator-metadata',
    enforce: 'pre',
    transform(code, id) {
      const file = id.split('?')[0];
      if (!file.endsWith('.ts') || file.endsWith('.d.ts') || file.includes('/node_modules/')) {
        return null;
      }
      const output = ts.transpileModule(code, {
        fileName: file,
        compilerOptions: {
          target: ts.ScriptTarget.ES2022,
          module: ts.ModuleKind.ESNext,
          experimentalDecorators: true,
          emitDecoratorMetadata: true,
          useDefineForClassFields: false,
          esModuleInterop: true,
          sourceMap: true,
          inlineSources: true,
        },
      });
      return { code: output.outputText, map: output.sourceMapText ?? null };
    },
  };
}
