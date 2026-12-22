import { describe, expect, it } from 'vitest';
import { buildPixCode, crc16, isValidCnpj, maskPixKey, normalizePixKey, SavePixSettingsSchema } from './index';

/** Lê o código de volta (identificador + tamanho + valor), como o app do banco faz. */
function read(code: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (let i = 0; i < code.length;) {
    const size = Number(code.slice(i + 2, i + 4));
    out[code.slice(i, i + 2)] = code.slice(i + 4, i + 4 + size);
    i += 4 + size;
  }
  return out;
}

describe('Pix copia e cola', () => {
  it('bate com o exemplo do Manual do BR Code do Banco Central', () => {
    expect(buildPixCode({ key: '123e4567-e12b-12d1-a456-426655440000', receiverName: 'Fulano de Tal', city: 'BRASILIA' }))
      .toBe('00020126580014br.gov.bcb.pix0136123e4567-e12b-12d1-a456-4266554400005204000053039865802BR5913Fulano de Tal6008BRASILIA62070503***63041D3D');
    expect(crc16('123456789')).toBe('29B1');
  });

  it('leva o valor em reais, o identificador da cobrança e o nome sem acento, no tamanho do padrão', () => {
    const code = buildPixCode({ key: '+5539988000137', receiverName: 'Academia São João Musculação e Saúde Ltda', city: 'São José do Rio Preto', amountCents: 15990, reference: 'cmabc123def456ghi789jkl01' });
    const parts = read(code);
    expect(parts['54']).toBe('159.90');
    expect(parts['59']).toBe('Academia Sao Joao Muscula');
    expect(parts['59']!.length).toBeLessThanOrEqual(25);
    expect(parts['60']).toBe('Sao Jose do Rio');
    expect(read(parts['62']!)['05']).toBe('cmabc123def456ghi789jkl01');
    expect(read(parts['26']!)).toEqual({ '00': 'br.gov.bcb.pix', '01': '+5539988000137' });
    expect(crc16(code.slice(0, -4))).toBe(code.slice(-4));
  });

  it('centavos não perdem casa e identificador fora do padrão vira ***', () => {
    expect(read(buildPixCode({ key: 'a@b.co', receiverName: 'X', city: 'Y', amountCents: 5, reference: 'com-traço' }))['54']).toBe('0.05');
    expect(read(read(buildPixCode({ key: 'a@b.co', receiverName: 'X', city: 'Y', reference: 'com-traço' }))['62']!)['05']).toBe('***');
    expect(read(buildPixCode({ key: 'a@b.co', receiverName: '日本', city: '日本' }))['59']).toBe('ACADEMIA');
  });

  it('chave: limpa a pontuação e recusa a que não fecha', () => {
    expect(normalizePixKey('CPF', '012.345.678-90')).toBe('01234567890');
    expect(normalizePixKey('CPF', '012.345.678-91')).toBeNull();
    expect(normalizePixKey('CNPJ', '11.222.333/0001-81')).toBe('11222333000181');
    expect(normalizePixKey('CNPJ', '11.222.333/0001-82')).toBeNull();
    expect(isValidCnpj('12ABC34501DE35')).toBe(true); // exemplo da Receita para o CNPJ com letras
    expect(normalizePixKey('PHONE', '(11) 91234-5678')).toBe('+5511912345678');
    expect(normalizePixKey('PHONE', '+55 11 91234-5678')).toBe('+5511912345678');
    expect(normalizePixKey('PHONE', '91234-5678')).toBeNull();
    expect(normalizePixKey('EMAIL', ' Pix@Academia.com.br ')).toBe('pix@academia.com.br');
    expect(normalizePixKey('EMAIL', 'pix@')).toBeNull();
    expect(normalizePixKey('RANDOM', '123E4567-e12b-12d1-a456-426655440000')).toBe('123e4567-e12b-12d1-a456-426655440000');
    expect(normalizePixKey('RANDOM', '123e4567')).toBeNull();
  });

  it('o erro da chave diz o que conferir, no campo certo', () => {
    const res = SavePixSettingsSchema.safeParse({ keyType: 'CPF', key: '111.111.111-11', receiverName: 'Academia', city: 'Campinas' });
    expect(res.success).toBe(false);
    expect(res.error!.issues[0]).toMatchObject({ path: ['key'], message: 'CPF inválido. Confira os 11 números.' });
    expect(maskPixKey('01234567890')).toBe('012•••890');
  });
});
