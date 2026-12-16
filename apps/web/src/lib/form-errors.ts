import { ptBR } from '../i18n';
import { ShapeiroApiError } from './api-client';

export type FieldErrors = Record<string, string>;

interface ValidationIssue {
  path: ReadonlyArray<string | number>;
  message: string;
  code?: string;
  type?: string;
  minimum?: number | bigint;
  maximum?: number | bigint;
  validation?: unknown;
  received?: unknown;
}

/**
 * Os contratos trazem mensagens próprias em pt-BR apenas em regras customizadas;
 * mensagens padrão do Zod (em inglês) são traduzidas aqui.
 */
function translateIssue(issue: ValidationIssue): string {
  const isDefaultMessage = /^(Invalid|String must|Number must|Array must|Required|Expected)/.test(issue.message);
  if (!isDefaultMessage) return issue.message;
  const v = ptBR.validation;
  switch (issue.code) {
    case 'too_small':
      if (issue.type === 'array') return v.arrayMin.replace('{min}', String(issue.minimum));
      return Number(issue.minimum) <= 1 ? v.required : v.tooShort.replace('{min}', String(issue.minimum));
    case 'too_big':
      return v.tooLong.replace('{max}', String(issue.maximum));
    case 'invalid_string':
      return issue.validation === 'email' ? v.email : v.format;
    case 'invalid_type':
      return issue.received === 'undefined' ? v.required : v.invalid;
    case 'invalid_enum_value':
      return v.option;
    default:
      return v.invalid;
  }
}

/** Converte issues do Zod em mensagens por campo (chave = caminho com ponto). */
export function zodFieldErrors(error: { issues: ReadonlyArray<ValidationIssue> }): FieldErrors {
  const result: FieldErrors = {};
  for (const issue of error.issues) {
    const key = issue.path.join('.') || 'form';
    if (!result[key]) result[key] = translateIssue(issue);
  }
  return result;
}

/** Extrai mensagem e erros por campo de um erro real da API. */
export function apiErrorFeedback(error: unknown): { message: string; fieldErrors: FieldErrors } {
  if (error instanceof ShapeiroApiError) {
    const fieldErrors: FieldErrors = {};
    for (const detail of error.details) {
      if (!fieldErrors[detail.field]) fieldErrors[detail.field] = detail.message;
    }
    return { message: error.message || ptBR.errors.genericDescription, fieldErrors };
  }
  return { message: ptBR.errors.genericDescription, fieldErrors: {} };
}
