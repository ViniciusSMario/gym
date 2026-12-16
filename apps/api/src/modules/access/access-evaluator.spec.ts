import { DEFAULT_BUSINESS_RULES } from '@shapeiro/contracts';
import { describe, expect, it } from 'vitest';
import { expiryInstant } from '../../common/utils/business-time';
import { evaluateAccess, type AccessInput, type AccessSubscription } from './access-evaluator';

const SP = 'America/Sao_Paulo';
const at = (iso: string) => new Date(iso);

function sub(overrides: Partial<AccessSubscription> = {}): AccessSubscription {
  return {
    id: 'sub_1', unitId: 'unit_1', status: 'ACTIVE', discountStatus: 'NONE',
    startsAt: at('2026-02-10T12:00:00Z'),
    currentPeriodEnd: expiryInstant('2026-03-10', SP),
    frozenAt: null, frozenUntil: null, planAllUnitsAccess: false, hasSignedContract: true,
    timeZone: SP, ...overrides,
  };
}

function input(overrides: Partial<AccessInput> = {}): AccessInput {
  return {
    now: at('2026-03-01T15:00:00Z'), memberId: 'mem_1', unitId: 'unit_1', memberStatus: 'ACTIVE',
    blockedReason: null, subscription: sub(), viaHolder: false, hasValidMedicalCertificate: true,
    manualOverridesLast30Days: 0, actorIsSupervisor: false, rules: DEFAULT_BUSINESS_RULES, ...overrides,
  };
}

describe('Pode entrar? (BUSINESS-RULES §3)', () => {
  it('sem assinatura: Sem plano, bloqueia', () => {
    const d = evaluateAccess(input({ subscription: null }));
    expect(d).toMatchObject({ allowed: false, status: 'NO_PLAN' });
  });

  it('dentro do período pago libera, inclusive às 23:59 do vencimento no fuso', () => {
    expect(evaluateAccess(input()).allowed).toBe(true);
    const lastMinute = evaluateAccess(input({ now: at('2026-03-11T02:59:00Z') }));
    expect(lastMinute).toMatchObject({ allowed: true, status: 'ACTIVE' });
  });

  it('vencido há até 5 dias: libera em tolerância; no 6º dia: Inadimplente', () => {
    const grace = evaluateAccess(input({ now: at('2026-03-15T15:00:00Z') }));
    expect(grace).toMatchObject({ allowed: true, status: 'GRACE', reasonCode: 'GRACE' });
    expect(grace.graceUntil).toBe(expiryInstant('2026-03-15', SP).toISOString());
    const late = evaluateAccess(input({ now: at('2026-03-16T15:00:00Z') }));
    expect(late).toMatchObject({ allowed: false, status: 'PAST_DUE' });
  });

  it('mensalidade vencida e não paga: tolerância e depois Inadimplente, mesmo dentro do período (Fase 8)', () => {
    // hoje 01/03; mensalidade venceu em 25/02 → 4 dias: tolerância até 02/03
    const grace = evaluateAccess(input({ oldestOpenChargeDueDate: '2026-02-25' }));
    expect(grace).toMatchObject({ allowed: true, status: 'GRACE' });
    expect(grace.reason).toContain('mensalidade vencida em 25/02/2026');
    const late = evaluateAccess(input({ oldestOpenChargeDueDate: '2026-02-20' }));
    expect(late).toMatchObject({ allowed: false, status: 'PAST_DUE' });
    expect(late.reason).toContain('mensalidade vencida há 9 dias');
    // vence hoje ou no futuro: não atrapalha
    expect(evaluateAccess(input({ oldestOpenChargeDueDate: '2026-03-01' })).status).toBe('ACTIVE');
    expect(evaluateAccess(input({ oldestOpenChargeDueDate: '2026-03-10' })).status).toBe('ACTIVE');
  });

  it('período vencido e mensalidade vencida: conta a data mais antiga', () => {
    const d = evaluateAccess(input({ now: at('2026-03-13T15:00:00Z'), oldestOpenChargeDueDate: '2026-03-02' }));
    expect(d).toMatchObject({ allowed: false, status: 'PAST_DUE' });
    expect(evaluateAccess(input({ now: at('2026-03-13T15:00:00Z'), oldestOpenChargeDueDate: '2026-03-10' })).status).toBe('GRACE');
  });

  it('tolerância vem das regras da academia', () => {
    const rules = { ...DEFAULT_BUSINESS_RULES, accessGraceDays: 0 };
    expect(evaluateAccess(input({ rules, now: at('2026-03-11T15:00:00Z') })).status).toBe('PAST_DUE');
  });

  it('bloqueado nunca entra e não oferece liberação manual', () => {
    const d = evaluateAccess(input({ memberStatus: 'BLOCKED', blockedReason: 'Briga' }));
    expect(d).toMatchObject({ allowed: false, status: 'BLOCKED', manualOverrideAvailable: false });
    expect(d.reason).toContain('Briga');
  });

  it('congelado bloqueia até o fim do congelamento', () => {
    const frozen = sub({ status: 'FROZEN', frozenAt: at('2026-02-25T03:00:00Z'), frozenUntil: expiryInstant('2026-03-05', SP) });
    expect(evaluateAccess(input({ subscription: frozen })).status).toBe('FROZEN');
  });

  it('cancelado entra até o fim do período pago; depois, não', () => {
    const canceled = sub({ status: 'CANCELED' });
    expect(evaluateAccess(input({ subscription: canceled }))).toMatchObject({ allowed: true, status: 'CANCELED' });
    expect(evaluateAccess(input({ subscription: canceled, now: at('2026-03-12T15:00:00Z') })).allowed).toBe(false);
    const rules = { ...DEFAULT_BUSINESS_RULES, accessUntilEndOfPaidPeriod: false };
    expect(evaluateAccess(input({ subscription: canceled, rules })).allowed).toBe(false);
  });

  it('venda com desconto pendente não libera', () => {
    const pending = sub({ status: 'PENDING', discountStatus: 'PENDING' });
    const d = evaluateAccess(input({ subscription: pending }));
    expect(d.allowed).toBe(false);
    expect(d.reason).toMatch(/aprovação do desconto/);
  });

  it('plano de uma unidade não dá acesso a outra, salvo allUnitsAccess', () => {
    expect(evaluateAccess(input({ unitId: 'unit_2' })).reasonCode).toBe('WRONG_UNIT');
    expect(evaluateAccess(input({ unitId: 'unit_2', subscription: sub({ planAllUnitsAccess: true }) })).allowed).toBe(true);
  });

  it('atestado e contrato só bloqueiam quando a academia liga a regra', () => {
    expect(evaluateAccess(input({ hasValidMedicalCertificate: false })).allowed).toBe(true);
    const rules = { ...DEFAULT_BUSINESS_RULES, requireValidMedicalCertificate: true, requireSignedContract: true };
    expect(evaluateAccess(input({ rules, hasValidMedicalCertificate: false })).reasonCode).toBe('MEDICAL_CERTIFICATE');
    expect(evaluateAccess(input({ rules, subscription: sub({ hasSignedContract: false }) })).reasonCode).toBe('UNSIGNED_CONTRACT');
  });

  it('liberação manual: 1 por 30 dias para a recepção; gerente passa do limite', () => {
    const late = { now: at('2026-03-20T15:00:00Z') };
    expect(evaluateAccess(input({ ...late })).manualOverrideAvailable).toBe(true);
    expect(evaluateAccess(input({ ...late, manualOverridesLast30Days: 1 })).manualOverrideAvailable).toBe(false);
    expect(evaluateAccess(input({ ...late, manualOverridesLast30Days: 1, actorIsSupervisor: true })).manualOverrideAvailable).toBe(true);
    const off = { ...DEFAULT_BUSINESS_RULES, manualOverrideEnabled: false };
    expect(evaluateAccess(input({ ...late, rules: off, actorIsSupervisor: true })).manualOverrideAvailable).toBe(false);
  });
});
