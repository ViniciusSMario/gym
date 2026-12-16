import { describe, expect, it } from 'vitest';
import { MemberActivateSchema, MemberLoginSchema, shortName } from './member-app';

describe('App do aluno (Fase 7)', () => {
  it('nome curto no ranking: primeiro nome + inicial do último sobrenome', () => {
    expect(shortName('Ana Carolina Souza')).toBe('Ana S.');
    expect(shortName('  bruno   lima ')).toBe('bruno L.');
    expect(shortName('Madonna')).toBe('Madonna');
    expect(shortName('')).toBe('');
  });

  it('ativação: e-mail normalizado, senha de 8+ e token no formato do convite', () => {
    const token = 'a'.repeat(43);
    expect(MemberActivateSchema.parse({ token, email: ' Ana@Exemplo.COM ', password: '12345678' }).email).toBe('ana@exemplo.com');
    expect(MemberActivateSchema.safeParse({ token, email: 'ana@exemplo.com', password: '1234567' }).success).toBe(false);
    expect(MemberActivateSchema.safeParse({ token: 'curto', email: 'ana@exemplo.com', password: '12345678' }).success).toBe(false);
    expect(MemberActivateSchema.safeParse({ token: `${'a'.repeat(40)}.$/`, email: 'ana@exemplo.com', password: '12345678' }).success).toBe(false);
    expect(MemberLoginSchema.safeParse({ email: 'ana@exemplo.com', password: 'x', extra: 1 }).success).toBe(false);
  });
});
