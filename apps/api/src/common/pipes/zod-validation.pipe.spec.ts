import { describe, expect, it } from 'vitest';
import { CreateUnitSchema, LoginRequestSchema } from '@shapeiro/contracts';
import { ApiException } from '../exceptions/api.exception';
import { ZodValidationPipe } from './zod-validation.pipe';

describe('ZodValidationPipe (UNIT-01)', () => {
  it('valida payload válido de login e normaliza e-mail', () => {
    const pipe = new ZodValidationPipe(LoginRequestSchema);
    const result = pipe.transform({
      email: '  Admin@Shapeiro.local ',
      password: 'TestPass!Phase0',
      organizationSlug: 'academia-shapeiro',
    });

    expect(result).toEqual({
      email: 'admin@shapeiro.local',
      password: 'TestPass!Phase0',
      organizationSlug: 'academia-shapeiro',
    });
  });

  it('rejeita campos extras desconhecidos (como organizationId forjado em CreateUnit)', () => {
    const pipe = new ZodValidationPipe(CreateUnitSchema);

    let thrown: unknown;
    try {
      pipe.transform({
        name: 'Unidade Sul',
        slug: 'unidade-sul',
        organizationId: 'org_b_forged',
      });
    } catch (error) {
      thrown = error;
    }

    expect(thrown).toBeInstanceOf(ApiException);
    const apiError = thrown as ApiException;
    expect(apiError.getStatus()).toBe(400);
    expect(apiError.code).toBe('VALIDATION_ERROR');
  });

  it('rejeita campos desconhecidos também em objetos aninhados e tipos inválidos', () => {
    const pipe = new ZodValidationPipe(CreateUnitSchema);

    expect(() =>
      pipe.transform({
        name: 'Unidade Norte',
        slug: 'unidade-norte',
        address: {
          city: 'São Paulo',
          injectedField: 'nope',
        },
      }),
    ).toThrow(ApiException);

    expect(() =>
      pipe.transform({
        name: 'Unidade Norte',
        slug: 'Slug Invalido!',
      }),
    ).toThrow(ApiException);
  });

  it('troca as mensagens padrão do Zod (em inglês) por português para a tela', () => {
    const pipe = new ZodValidationPipe(CreateUnitSchema);
    let thrown: unknown;
    try {
      pipe.transform({ name: 'A', slug: 'unidade-a', email: 'sem-arroba' });
    } catch (error) {
      thrown = error;
    }
    const apiError = thrown as ApiException;
    expect(apiError.message).toBe('Confira os campos destacados.');
    const byField = Object.fromEntries((apiError.details ?? []).map((d) => [d.field, d.message]));
    expect(byField).toMatchObject({ name: 'Digite pelo menos 2 letras.', email: 'E-mail inválido.' });
  });
});
