import { ptBR } from './pt-BR';
import type { Dictionary } from './pt-BR';

export const DEFAULT_LOCALE = 'pt-BR' as const;

export const dictionaries: Record<string, Dictionary> = {
  'pt-BR': ptBR,
};

export function getDictionary(locale?: string | null): Dictionary {
  if (!locale) return ptBR;
  return dictionaries[locale] ?? ptBR;
}

export { ptBR };
export type { Dictionary };
