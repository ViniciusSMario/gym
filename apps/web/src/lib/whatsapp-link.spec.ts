import { describe, expect, it } from 'vitest';
import { whatsappLink } from './whatsapp-link';

describe('whatsappLink', () => {
  it('põe o 55 uma vez só e tira a máscara', () => {
    expect(whatsappLink('(38) 99700-0001')).toBe('https://wa.me/5538997000001');
    expect(whatsappLink('+55 38 99700-0001')).toBe('https://wa.me/5538997000001');
  });
  it('não confunde o DDD 55 com o código do país', () => {
    expect(whatsappLink('(55) 99700-0001')).toBe('https://wa.me/5555997000001');
  });
  it('leva o texto escapado', () => {
    expect(whatsappLink('38997000001', 'Olá & tchau')).toBe('https://wa.me/5538997000001?text=Ol%C3%A1%20%26%20tchau');
  });
});
