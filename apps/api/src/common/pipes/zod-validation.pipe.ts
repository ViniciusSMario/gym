import { HttpStatus, Injectable, PipeTransform } from '@nestjs/common';
import type { FieldError } from '@shapeiro/contracts';
import { ZodError, ZodIssue, ZodType, ZodTypeAny, ZodTypeDef } from 'zod';
import { ApiException } from '../exceptions/api.exception';

interface ZodInternalDef {
  typeName?: string;
  defaultValue?: () => unknown;
}

interface ZodLikeSchema {
  _def?: ZodInternalDef;
  shape?: Record<string, ZodTypeAny>;
  strict?: () => ZodTypeAny;
  extend?: (augmentation: Record<string, ZodTypeAny>) => ZodLikeSchema;
  unwrap?: () => ZodTypeAny;
  removeDefault?: () => ZodTypeAny;
  optional?: () => ZodTypeAny;
  nullable?: () => ZodTypeAny;
  default?: (value: unknown) => ZodTypeAny;
}

/**
 * Aplica .strict() recursivamente em ZodObject sem depender de `instanceof`
 * (seguro entre fronteiras CJS/ESM de workspaces como @shapeiro/contracts),
 * rejeitando propriedades desconhecidas como `organizationId` forjado.
 */
export function enforceStrictSchema<T extends ZodTypeAny>(schema: T): ZodTypeAny {
  const candidate = schema as unknown as ZodLikeSchema;
  const typeName = candidate?._def?.typeName;

  if (typeName === 'ZodObject' && candidate.shape && typeof candidate.strict === 'function') {
    const strictShape: Record<string, ZodTypeAny> = {};
    for (const [key, fieldSchema] of Object.entries(candidate.shape)) {
      strictShape[key] = enforceStrictSchema(fieldSchema);
    }

    if (typeof candidate.extend === 'function') {
      const extended = candidate.extend(strictShape);
      if (typeof extended.strict === 'function') {
        return extended.strict();
      }
    }

    return candidate.strict();
  }

  if (typeName === 'ZodOptional' && typeof candidate.unwrap === 'function') {
    const inner = enforceStrictSchema(candidate.unwrap()) as unknown as ZodLikeSchema;
    return typeof inner.optional === 'function' ? inner.optional() : schema;
  }

  if (typeName === 'ZodNullable' && typeof candidate.unwrap === 'function') {
    const inner = enforceStrictSchema(candidate.unwrap()) as unknown as ZodLikeSchema;
    return typeof inner.nullable === 'function' ? inner.nullable() : schema;
  }

  if (
    typeName === 'ZodDefault' &&
    typeof candidate.removeDefault === 'function' &&
    typeof candidate._def?.defaultValue === 'function'
  ) {
    const inner = enforceStrictSchema(candidate.removeDefault()) as unknown as ZodLikeSchema;
    return typeof inner.default === 'function'
      ? inner.default(candidate._def.defaultValue())
      : schema;
  }

  return schema;
}

/** Mensagem que a pessoa lê na tela: as padrão do Zod vêm em inglês e são trocadas por pt-BR. */
function messageFor(issue: ZodIssue): string {
  if (!/^(Invalid|String must|Number must|Array must|Required|Expected|Unrecognized)/.test(issue.message)) return issue.message;
  switch (issue.code) {
    case 'too_small': {
      const min = Number(issue.minimum);
      if (issue.type === 'array') return `Escolha pelo menos ${min}.`;
      if (issue.type === 'string') return min <= 1 ? 'Preencha este campo.' : `Digite pelo menos ${min} letras.`;
      return `O mínimo é ${min}.`;
    }
    case 'too_big': {
      const max = Number(issue.maximum);
      return issue.type === 'string' ? `Use no máximo ${max} letras.` : `O máximo é ${max}.`;
    }
    case 'invalid_string':
      return issue.validation === 'email' ? 'E-mail inválido.' : 'Formato inválido.';
    case 'invalid_type':
      return issue.received === 'undefined' || issue.received === 'null' ? 'Preencha este campo.' : 'Valor inválido.';
    case 'invalid_enum_value':
      return 'Escolha uma das opções.';
    case 'unrecognized_keys':
      return 'Campo não permitido.';
    default:
      return 'Valor inválido.';
  }
}

export function formatZodErrors(error: ZodError): FieldError[] {
  return error.issues.map((issue) => ({
    field: issue.path.length > 0 ? issue.path.join('.') : 'body',
    code: issue.code,
    message: messageFor(issue),
  }));
}

@Injectable()
export class ZodValidationPipe<TOutput = unknown> implements PipeTransform<unknown, TOutput> {
  private readonly effectiveSchema: ZodType<TOutput, ZodTypeDef, unknown>;

  constructor(schema: ZodType<TOutput, ZodTypeDef, unknown>, strict = true) {
    this.effectiveSchema = (strict ? enforceStrictSchema(schema) : schema) as ZodType<
      TOutput,
      ZodTypeDef,
      unknown
    >;
  }

  transform(value: unknown): TOutput {
    const result = this.effectiveSchema.safeParse(value);
    if (!result.success) {
      throw new ApiException(
        HttpStatus.BAD_REQUEST,
        'VALIDATION_ERROR',
        'Confira os campos destacados.',
        formatZodErrors(result.error),
      );
    }
    return result.data;
  }
}
