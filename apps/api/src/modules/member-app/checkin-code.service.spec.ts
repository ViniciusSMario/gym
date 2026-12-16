import { describe, expect, it } from 'vitest';
import { CheckinCodeService } from './checkin-code.service';

const tokens = { derivedSecret: (purpose: string) => `segredo-de-teste-${purpose}` } as never;
const service = new CheckinCodeService(tokens);
const NOW = Date.UTC(2026, 11, 13, 15, 0, 0);

describe('QR de check-in (Fase 7)', () => {
  it('vale para o aluno certo, na academia certa, por 60 segundos', () => {
    const { code, expiresAt } = service.issue('org-a', 'member-1', NOW);
    expect(expiresAt.getTime()).toBe(NOW + 60_000);
    expect(service.verify('org-a', code, NOW + 59_000)).toBe('member-1');
    expect(service.verify('org-a', code, NOW + 61_000)).toBeNull();
    expect(service.verify('org-b', code, NOW)).toBeNull();
  });

  it('recusa código adulterado ou com validade esticada', () => {
    const { code } = service.issue('org-a', 'member-1', NOW);
    const [prefix, , exp, sig] = code.split('.');
    expect(service.verify('org-a', `${prefix}.member-2.${exp}.${sig}`, NOW)).toBeNull();
    expect(service.verify('org-a', `${prefix}.member-1.${Number(exp) + 600}.${sig}`, NOW)).toBeNull();
    expect(service.verify('org-a', 'qualquer-coisa', NOW)).toBeNull();
    // Validade muito à frente nem é aceita, mesmo assinada
    const future = service.issue('org-a', 'member-1', NOW + 3_600_000).code;
    expect(service.verify('org-a', future, NOW)).toBeNull();
  });
});
