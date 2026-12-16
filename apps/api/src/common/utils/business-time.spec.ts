import { describe, expect, it } from 'vitest';
import {
  addDays, addMonths, ageOn, businessDateOf, businessDateToDateColumn, dateColumnToBusinessDate,
  diffDays, expiryInstant, startOfBusinessDay, zonedInstant,
} from './business-time';

const SP = 'America/Sao_Paulo';

describe('business-time (BUSINESS-RULES §4)', () => {
  it('data de negócio segue o fuso da unidade, não o UTC', () => {
    // 01:30 UTC do dia 10 ainda é dia 9 em São Paulo (UTC-3)
    expect(businessDateOf(new Date('2026-03-10T01:30:00Z'), SP)).toBe('2026-03-09');
    expect(businessDateOf(new Date('2026-03-10T03:00:00Z'), SP)).toBe('2026-03-10');
    expect(businessDateOf(new Date('2026-03-10T01:30:00Z'), 'UTC')).toBe('2026-03-10');
  });

  it('vencimento vale até 23:59:59 do dia no fuso', () => {
    expect(expiryInstant('2026-03-09', SP).toISOString()).toBe('2026-03-10T02:59:59.000Z');
    expect(startOfBusinessDay('2026-03-09', SP).toISOString()).toBe('2026-03-09T03:00:00.000Z');
  });

  it('trata horário de verão (Nova York, março)', () => {
    expect(zonedInstant('2026-03-08', 12 * 3600, 'America/New_York').toISOString()).toBe('2026-03-08T16:00:00.000Z');
    expect(zonedInstant('2026-03-07', 12 * 3600, 'America/New_York').toISOString()).toBe('2026-03-07T17:00:00.000Z');
  });

  it('dia de cobrança 29/30/31 em mês curto vira o último dia do mês', () => {
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonths('2028-01-31', 1)).toBe('2028-02-29');
    expect(addMonths('2026-02-28', 1, 31)).toBe('2026-03-31');
    expect(addMonths('2026-11-30', 3)).toBe('2027-02-28');
    expect(addMonths('2026-01-31', 1, undefined, false)).toBe('2026-03-03');
  });

  it('soma e diferença de dias atravessam mês e ano', () => {
    expect(addDays('2026-12-28', 7)).toBe('2027-01-04');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(diffDays('2026-12-28', '2027-01-04')).toBe(7);
    expect(diffDays('2026-03-10', '2026-03-05')).toBe(-5);
  });

  it('idade completa conta o aniversário', () => {
    expect(ageOn('2008-12-13', '2026-12-12')).toBe(17);
    expect(ageOn('2008-12-13', '2026-12-13')).toBe(18);
  });

  it('converte de e para coluna @db.Date sem deslocar o dia', () => {
    expect(dateColumnToBusinessDate(businessDateToDateColumn('2026-02-28'))).toBe('2026-02-28');
  });

  it('recusa data malformada', () => {
    expect(() => addDays('2026-2-1', 1)).toThrow();
  });
});
