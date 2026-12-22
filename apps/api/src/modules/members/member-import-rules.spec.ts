import type { MemberImportField } from '@shapeiro/contracts';
import { describe, expect, it } from 'vitest';
import {
  analyzeRows, isGone, isValidCpf, parseCpf, parseDate, parseDueDate, parseMoney, parsePhone, periodStartFor,
  type ExistingMember, type ImportContext, type ImportPlan,
} from './member-import-rules';

const TODAY = '2026-12-22';
const mensal: ImportPlan = { id: 'p1', name: 'Musculação Mensal', priceCents: 12000, autoRenew: true, billingCycle: 'MONTHLY', durationDays: null };
const avulso: ImportPlan = { id: 'p2', name: 'Verão 90 dias', priceCents: 30000, autoRenew: false, billingCycle: 'ONE_TIME', durationDays: 90 };
const person = (p: Partial<ExistingMember>): ExistingMember => ({ fullName: '', phone: null, email: null, documentNumber: null, birthDate: null, ...p });

function run(rows: Array<Partial<Record<MemberImportField, string>>>, ctx: Partial<ImportContext> = {}) {
  return analyzeRows(rows.map((cells, i) => ({ line: i + 2, cells })), {
    today: TODAY, rules: { requiredMemberFields: ['fullName', 'phone'], requireGuardianForMinors: true, minorAgeYears: 18 },
    plans: [mensal, avulso], planChoices: new Map(), existing: [], usedCodes: new Set(), ...ctx,
  });
}
const ok = { fullName: 'Ana Souza', phone: '38991000001' };

describe('leitura das células da planilha', () => {
  it('CPF: aceita pontuação, devolve o zero que o Excel tira e recusa o inventado', () => {
    expect(parseCpf('529.982.247-25')).toBe('52998224725');
    expect(parseCpf('1234567890'.padStart(10, '0'))).toBe('01234567890');
    expect(isValidCpf('01234567890')).toBe(true);
    expect(parseCpf('529.982.247-26')).toBeNull();
    expect(parseCpf('11111111111')).toBeNull();
    expect(parseCpf('5,29982E+10')).toBeNull();
  });

  it('telefone: tira o 55 e a pontuação e recusa número cortado pelo Excel', () => {
    expect(parsePhone('+55 (38) 99100-0001')).toBe('38991000001');
    expect(parsePhone('038 3221-0000')).toBe('3832210000');
    expect(parsePhone('55991000001')).toBe('55991000001'); // DDD 55 (RS), não é código do país
    expect(parsePhone('5,53899E+12')).toBeNull();
    expect(parsePhone('123')).toBeNull();
  });

  it('data: formato brasileiro e ISO, com ou sem hora; dia que não existe não passa', () => {
    expect(parseDate('05/03/1990')).toBe('1990-03-05');
    expect(parseDate('5/3/85', 26)).toBe('1985-03-05');
    expect(parseDate('5/3/10', 26)).toBe('2010-03-05');
    expect(parseDate('2026-12-31T00:00:00')).toBe('2026-12-31');
    expect(parseDate('31/12/2026 00:00')).toBe('2026-12-31');
    expect(parseDate('31/02/2026')).toBeNull();
    expect(parseDate('12/31/2026')).toBeNull();
  });

  it('vencimento só com o dia vira a próxima data, sem pular o fim do mês', () => {
    expect(parseDueDate('22', TODAY)).toEqual({ date: '2026-12-22', onlyDay: true });
    expect(parseDueDate('10', TODAY)).toEqual({ date: '2027-01-10', onlyDay: true });
    expect(parseDueDate('31', '2027-02-10')).toEqual({ date: '2027-02-28', onlyDay: true });
    expect(parseDueDate('0', TODAY)).toBeNull();
  });

  it('valor em reais nos formatos comuns', () => {
    expect(['R$ 129,90', '1.299,00', '129.9', '1.200', '0', '99'].map(parseMoney)).toEqual([12990, 129900, 12990, 120000, 0, 9900]);
    expect(parseMoney('cento e vinte')).toBeNull();
    expect(parseMoney('-10')).toBeNull();
  });

  it('situação de quem saiu, sem confundir com ativo', () => {
    expect(['Inativo', 'CANCELADA', 'Trancado', 'ex-aluno', 'Bloqueado'].every(isGone)).toBe(true);
    expect(['Ativo', 'Em dia', 'Inadimplente', '', 'Vencido'].some(isGone)).toBe(false);
  });

  it('início do período pelo ciclo do plano', () => {
    expect(periodStartFor('MONTHLY', null, '2027-01-10')).toBe('2026-12-10');
    expect(periodStartFor('ANNUAL', null, '2027-01-10')).toBe('2026-01-10');
    expect(periodStartFor('ONE_TIME', 90, '2027-01-10')).toBe('2026-10-12');
  });
});

describe('conferência das linhas', () => {
  it('linha completa entra com plano, vencimento e valor', () => {
    const [row] = run([{ ...ok, planName: 'musculacao  MENSAL', dueDate: '10/01/2027', price: '99,90', documentNumber: '52998224725' }]);
    expect(row!.result).toMatchObject({ status: 'READY', problems: [], warnings: [],
      plan: { planId: 'p1', dueDate: '2027-01-10', priceCents: 9990, overdue: false } });
  });

  it('sem nome é erro; sem telefone ou menor sem responsável é cadastro incompleto', () => {
    const rows = run([{ phone: '38991000001' }, { fullName: 'Beto Lima' }, { ...ok, birthDate: '01/01/2015' },
      { fullName: 'Caio Melo', phone: '38991000009', birthDate: '01/01/2015', legalGuardianName: 'Rita Melo' }]);
    expect(rows.map((r) => r.result.status)).toEqual(['ERROR', 'INCOMPLETE', 'INCOMPLETE', 'READY']);
    expect(rows[1]!.result.problems).toEqual(['Falta telefone.']);
    expect(rows[2]!.result.problems).toEqual(['Menor de 18 anos sem responsável.']);
  });

  it('dado ruim sai em branco com aviso, sem derrubar a linha', () => {
    const [row] = run([{ ...ok, documentNumber: '123', email: 'ana@', birthDate: '31/02/1990', gender: '?' }]);
    expect(row!.result.status).toBe('READY');
    expect(row!.result.warnings).toHaveLength(4);
    expect(row!.data).toMatchObject({ documentNumber: null, email: null, birthDate: null, gender: null });
  });

  it('não duplica: CPF igual, ou mesmo nome com outro dado igual; homônimo com telefone diferente entra', () => {
    const existing = [person({ fullName: 'Ana Souza', phone: '(38) 99100-0001' }), person({ fullName: 'Zeca', documentNumber: '529.982.247-25' })];
    const rows = run([ok, { fullName: 'José Carlos', phone: '38991000002', documentNumber: '52998224725' },
      { fullName: 'ANA  SOUZA', phone: '38991000003' }, { fullName: 'Ana Souza', phone: '38991000003' }, { fullName: 'Ana Paula', phone: '38991000003' }], { existing });
    expect(rows.map((r) => r.result.status)).toEqual(['DUPLICATE', 'DUPLICATE', 'READY', 'DUPLICATE', 'READY']);
    expect(rows[1]!.result.problems).toEqual(['Já cadastrado: Zeca.']);
    expect(rows[3]!.result.problems).toEqual(['Repetido na planilha (linha 4).']);
    expect(rows[4]!.result.warnings).toEqual(['Mesmo telefone de outra pessoa (linha 4).']);
  });

  it('plano desconhecido entra sem plano; a escolha de quem importa vale mais que o nome', () => {
    const cells = { ...ok, planName: 'Plano Antigo', dueDate: '10/01/2027' };
    expect(run([cells])[0]!.result).toMatchObject({ status: 'READY', plan: null, warnings: ['O plano "Plano Antigo" não existe aqui: entra sem plano.'] });
    expect(run([cells], { planChoices: new Map([['plano antigo', 'p1']]) })[0]!.result.plan).toMatchObject({ planId: 'p1', priceCents: 12000 });
    expect(run([cells], { planChoices: new Map([['plano antigo', null]]) })[0]!.result).toMatchObject({ plan: null, warnings: [] });
  });

  it('vencido há pouco vira inadimplente; há muito, cancelado ou plano que não renova: sem plano', () => {
    const p = (cells: object) => run([{ ...ok, planName: 'Musculação Mensal', ...cells }])[0]!.result;
    expect(p({ dueDate: '10/12/2026' }).plan).toMatchObject({ overdue: true });
    expect(p({ dueDate: '10/08/2026' }).plan).toBeNull();
    expect(p({ dueDate: '10/01/2027', situation: 'Cancelado' }).plan).toBeNull();
    expect(p({ dueDate: '10/12/2026', planName: 'Verão 90 dias' }).plan).toBeNull();
    expect(p({}).warnings).toEqual(['Sem vencimento: entra sem plano.']);
  });

  it('código de matrícula repetido é descartado com aviso', () => {
    const rows = run([{ ...ok, registrationCode: '10' }, { fullName: 'Beto', phone: '38991000002', registrationCode: '10' }], { usedCodes: new Set(['7']) });
    expect(rows.map((r) => r.data.registrationCode)).toEqual(['10', null]);
  });
});
