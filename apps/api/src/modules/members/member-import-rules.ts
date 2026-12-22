/**
 * Regras puras da importação por planilha: transformam o texto das células em dado do sistema.
 * Na dúvida, a célula fica de fora com aviso; nada é adivinhado em silêncio.
 */
import {
  MEMBER_IMPORT_MAX_OVERDUE_DAYS, phoneKey, type BusinessRuleValues, type MemberGender, type MemberImportField,
  type MemberImportRow, type MemberImportRowResult, type PlanBillingCycle,
} from '@shapeiro/contracts';
import { addDays, addMonths, ageOn, daysInMonth, diffDays } from '../../common/utils/business-time';

/** Compara nomes sem acento, maiúscula, pontuação nem espaço repetido. */
export const foldText = (value: string | null | undefined): string => (value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

const digits = (value: string) => value.replace(/\D/g, '');
/** O Excel troca número comprido por "5,51E+12": os algarismos do fim já se perderam. */
const cutByExcel = (value: string) => /^\d+([.,]\d+)?E\+?\d+$/i.test(value.trim());

export function isValidCpf(cpf: string): boolean {
  if (!/^\d{11}$/.test(cpf) || /^(\d)\1{10}$/.test(cpf)) return false;
  const check = (len: number) => {
    let sum = 0;
    for (let i = 0; i < len; i += 1) sum += Number(cpf[i]) * (len + 1 - i);
    return ((sum * 10) % 11) % 10;
  };
  return check(9) === Number(cpf[9]) && check(10) === Number(cpf[10]);
}

/** CPF com ou sem pontuação; devolve os zeros da frente que o Excel tira. */
export function parseCpf(raw: string): string | null {
  const d = digits(raw);
  if (cutByExcel(raw) || d.length < 8 || d.length > 11) return null;
  const cpf = d.padStart(11, '0');
  return isValidCpf(cpf) ? cpf : null;
}

/** Telefone em algarismos, sem o 55. Sem DDD passa (com aviso de quem chama). */
export function parsePhone(raw: string): string | null {
  if (cutByExcel(raw)) return null;
  let d = digits(raw).replace(/^0+/, '');
  if (d.startsWith('55') && (d.length === 12 || d.length === 13)) d = d.slice(2);
  return d.length >= 8 && d.length <= 11 ? d : null;
}

/** 31/12/2026, 31-12-26, 2026-12-31 (com ou sem hora). Ano de 2 algarismos: até `pivot` é 20xx. */
export function parseDate(raw: string, pivot = 99): string | null {
  const text = raw.trim().replace(/[T ]\d{1,2}:\d{2}.*$/, '');
  let y: number; let m: number; let d: number;
  const iso = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(text);
  const br = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})$/.exec(text);
  if (iso) { y = Number(iso[1]); m = Number(iso[2]); d = Number(iso[3]); }
  else if (br) {
    d = Number(br[1]); m = Number(br[2]); y = Number(br[3]);
    if (br[3]!.length === 2) y += y <= pivot ? 2000 : 1900;
  } else return null;
  if (y < 1900 || y > 2200 || m < 1 || m > 12 || d < 1 || d > daysInMonth(y, m)) return null;
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** Vencimento: data completa ou só o dia do mês (10 = próximo dia 10, contando hoje). */
export function parseDueDate(raw: string, today: string): { date: string; onlyDay: boolean } | null {
  const day = /^(?:dia\s*)?(\d{1,2})$/i.exec(raw.trim());
  if (day) {
    const n = Number(day[1]);
    if (n < 1 || n > 31) return null;
    const first = `${today.slice(0, 7)}-01`;
    const thisMonth = addMonths(first, 0, n);
    return { date: thisMonth >= today ? thisMonth : addMonths(first, 1, n), onlyDay: true };
  }
  const date = parseDate(raw);
  return date ? { date, onlyDay: false } : null;
}

/** "R$ 1.299,90", "129.9", "129" em centavos. */
export function parseMoney(raw: string): number | null {
  let text = raw.trim().replace(/^R\$\s*/i, '').replace(/\s/g, '');
  if (text.includes(',')) text = text.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(text)) text = text.replace(/\./g, '');
  if (!/^\d{1,7}(\.\d+)?$/.test(text)) return null;
  return Math.round(Number(text) * 100);
}

export function parseGender(raw: string): MemberGender | null {
  const text = foldText(raw);
  if (/^(f|fem|feminino|mulher)$/.test(text)) return 'FEMALE';
  if (/^(m|masc|masculino|homem)$/.test(text)) return 'MALE';
  if (/^(nao binario|nb)$/.test(text)) return 'NON_BINARY';
  if (/^(o|outro|outros|outra)$/.test(text)) return 'OTHER';
  if (/^(prefiro nao dizer|prefere nao dizer|nao informado|nao informada|indefinido)$/.test(text)) return 'PREFER_NOT_TO_SAY';
  return null;
}

/** Quem saiu, trancou ou foi bloqueado no sistema antigo entra só com o cadastro. */
export const isGone = (situation: string): boolean =>
  /(^| )(inativ|cancel|tranc|suspen|bloque|desist|encerr|congel|ex aluno|desligad|desativ)/.test(foldText(situation));

/** Início do período que termina no vencimento. */
export function periodStartFor(billingCycle: PlanBillingCycle, durationDays: number | null, dueDate: string): string {
  const months: Partial<Record<PlanBillingCycle, number>> = { MONTHLY: 1, QUARTERLY: 3, SEMIANNUAL: 6, ANNUAL: 12 };
  const n = months[billingCycle];
  if (n) return addMonths(dueDate, -n);
  if (billingCycle === 'DAILY') return dueDate;
  if (billingCycle === 'WEEKLY') return addDays(dueDate, -7);
  return addDays(dueDate, -(durationDays && durationDays > 0 ? durationDays : 30));
}

const EMAIL = /^[^\s@<>(),;:"[\]\\]+@[^\s@<>(),;:"[\]\\]+\.[a-z]{2,}$/i;
const brDate = (date: string) => date.split('-').reverse().join('/');

export interface ImportPlan { id: string; name: string; priceCents: number; autoRenew: boolean; billingCycle: PlanBillingCycle; durationDays: number | null }
export interface ExistingMember {
  fullName: string; phone: string | null; email: string | null; documentNumber: string | null; birthDate: string | null;
}
export interface ImportContext {
  today: string;
  rules: Pick<BusinessRuleValues, 'requiredMemberFields' | 'requireGuardianForMinors' | 'minorAgeYears'>;
  plans: ImportPlan[];
  /** Escolha de quem importa, por nome da planilha já sem acento. `null` = sem plano. */
  planChoices: Map<string, string | null>;
  existing: ExistingMember[];
  /** Códigos de matrícula já usados, inclusive por aluno excluído (o banco não aceita repetir). */
  usedCodes: Set<string>;
}

export interface ImportMemberData {
  fullName: string; phone: string | null; email: string | null; documentNumber: string | null; birthDate: string | null;
  gender: MemberGender | null; registrationCode: string | null; memberSince: string | null;
  legalGuardianName: string | null; legalGuardianPhone: string | null;
  emergencyContactName: string | null; emergencyContactPhone: string | null;
  addressLine1: string | null; neighborhood: string | null; city: string | null; state: string | null; postalCode: string | null;
  notes: string | null;
}
export interface AnalyzedRow { result: MemberImportRowResult; data: ImportMemberData; plan: ImportPlan | null }

const REQUIRED_LABELS: Record<string, string> = {
  fullName: 'nome', phone: 'telefone', email: 'e-mail', documentNumber: 'CPF', birthDate: 'data de nascimento',
};

/** Acha a mesma pessoa: CPF igual, ou nome igual com outro dado que bate (ou sem nada para comparar). */
class People {
  private readonly byCpf = new Map<string, string>();
  private readonly byName = new Map<string, Array<{ person: ExistingMember; label: string }>>();
  private readonly byPhone = new Map<string, string>();

  add(person: ExistingMember, label: string): void {
    const cpf = digits(person.documentNumber ?? '');
    if (cpf && !this.byCpf.has(cpf)) this.byCpf.set(cpf, label);
    const name = foldText(person.fullName);
    this.byName.set(name, [...(this.byName.get(name) ?? []), { person, label }]);
    const phone = phoneKey(person.phone);
    if (phone && !this.byPhone.has(phone)) this.byPhone.set(phone, label);
  }

  samePerson(p: ExistingMember): string | null {
    const cpf = digits(p.documentNumber ?? '');
    if (cpf && this.byCpf.has(cpf)) return this.byCpf.get(cpf)!;
    for (const { person, label } of this.byName.get(foldText(p.fullName)) ?? []) {
      const otherCpf = digits(person.documentNumber ?? '');
      if (cpf && otherCpf) continue; // CPFs diferentes: homônimos
      const pairs: Array<[string | null, string | null]> = [
        [phoneKey(p.phone), phoneKey(person.phone)], [p.email, person.email?.toLowerCase() ?? null], [p.birthDate, person.birthDate],
      ];
      const comparable = pairs.filter(([a, b]) => a && b);
      if (comparable.length === 0 || comparable.some(([a, b]) => a === b)) return label;
    }
    return null;
  }

  samePhone(phone: string | null): string | null {
    const key = phoneKey(phone);
    return key ? this.byPhone.get(key) ?? null : null;
  }
}

export function analyzeRows(rows: MemberImportRow[], ctx: ImportContext): AnalyzedRow[] {
  const registered = new People();
  for (const m of ctx.existing) registered.add(m, m.fullName);
  const inFile = new People();
  const codes = new Set(ctx.usedCodes);
  const planById = new Map(ctx.plans.map((p) => [p.id, p]));
  const planByName = new Map(ctx.plans.map((p) => [foldText(p.name), p]));

  return rows.map(({ line, cells }) => {
    const problems: string[] = [];
    const missing: string[] = [];
    const warnings: string[] = [];
    const text = (field: MemberImportField, max: number): string | null => {
      const value = (cells[field] ?? '').replace(/\s+/g, ' ').trim();
      if (value.length > max) warnings.push(`Texto comprido demais, foi cortado: ${value.slice(0, 30)}...`);
      return value ? value.slice(0, max) : null;
    };
    const parsed = <T>(field: MemberImportField, parse: (raw: string) => T | null, label: string): T | null => {
      const raw = (cells[field] ?? '').trim();
      if (!raw) return null;
      const value = parse(raw);
      if (value === null) {
        warnings.push(cutByExcel(raw) ? `${label} cortado pelo Excel (${raw}): ficou em branco.` : `${label} inválido (${raw.slice(0, 40)}): ficou em branco.`);
      }
      return value;
    };

    const birthDate = parsed('birthDate', (raw) => {
      const date = parseDate(raw, Number(ctx.today.slice(2, 4)));
      return date && date <= ctx.today && ageOn(date, ctx.today) <= 120 ? date : null;
    }, 'Data de nascimento');
    const data: ImportMemberData = {
      fullName: text('fullName', 160) ?? '',
      phone: parsed('phone', parsePhone, 'Telefone'),
      email: parsed('email', (raw) => (EMAIL.test(raw) && raw.length <= 254 ? raw.toLowerCase() : null), 'E-mail'),
      documentNumber: parsed('documentNumber', parseCpf, 'CPF'),
      birthDate,
      gender: parsed('gender', parseGender, 'Sexo'),
      registrationCode: text('registrationCode', 60),
      memberSince: parsed('memberSince', (raw) => { const date = parseDate(raw); return date && date <= ctx.today ? date : null; }, 'Aluno desde'),
      legalGuardianName: text('legalGuardianName', 160),
      legalGuardianPhone: parsed('legalGuardianPhone', parsePhone, 'Telefone do responsável'),
      emergencyContactName: text('emergencyContactName', 160),
      emergencyContactPhone: parsed('emergencyContactPhone', parsePhone, 'Telefone de emergência'),
      addressLine1: text('addressLine1', 200), neighborhood: text('neighborhood', 120), city: text('city', 120),
      state: text('state', 40), postalCode: text('postalCode', 12), notes: text('notes', 1000),
    };
    if (data.phone && data.phone.length < 10) warnings.push('Telefone sem DDD: o WhatsApp não vai funcionar até completar.');

    // Quem é: sem nome não dá para cadastrar; quem já existe não entra de novo
    if (data.fullName.length < 2) problems.push(data.fullName ? 'Nome curto demais.' : 'Sem nome.');
    let duplicate = false;
    if (problems.length === 0) {
      const known = registered.samePerson(data);
      const repeated = known ? null : inFile.samePerson(data);
      if (known) { duplicate = true; problems.push(`Já cadastrado: ${known}.`); }
      else if (repeated) { duplicate = true; problems.push(`Repetido na planilha (${repeated}).`); }
      else {
        const shared = registered.samePhone(data.phone) ?? inFile.samePhone(data.phone);
        if (shared) warnings.push(`Mesmo telefone de outra pessoa (${shared}).`);
      }
    }
    const entering = problems.length === 0;
    if (entering) inFile.add(data, `linha ${line}`);

    if (entering && data.registrationCode) {
      if (codes.has(data.registrationCode)) {
        warnings.push(`Código ${data.registrationCode} já usado por outro aluno: entra sem código.`);
        data.registrationCode = null;
      } else codes.add(data.registrationCode);
    }

    // O que a academia exige no cadastro
    for (const field of ctx.rules.requiredMemberFields) {
      if (field !== 'fullName' && !data[field]) missing.push(`Falta ${REQUIRED_LABELS[field] ?? field}.`);
    }
    if (ctx.rules.requireGuardianForMinors && birthDate && ageOn(birthDate, ctx.today) < ctx.rules.minorAgeYears && !data.legalGuardianName) {
      missing.push(`Menor de ${ctx.rules.minorAgeYears} anos sem responsável.`);
    }

    // Plano: precisa existir aqui e ter vencimento
    const planText = (cells.planName ?? '').trim();
    const key = foldText(planText);
    let plan: ImportPlan | null = null;
    let planResult: MemberImportRowResult['plan'] = null;
    const situation = (cells.situation ?? '').trim();
    if (planText && isGone(situation)) {
      warnings.push(`Situação "${situation.slice(0, 40)}": entra sem plano.`);
    } else if (planText) {
      const choice = ctx.planChoices.get(key);
      const target = choice === undefined ? planByName.get(key) ?? null : choice === null ? null : planById.get(choice) ?? null;
      const due = parseDueDate(cells.dueDate ?? '', ctx.today);
      const late = due ? diffDays(due.date, ctx.today) : 0;
      if (!target) {
        if (choice === undefined) warnings.push(`O plano "${planText.slice(0, 60)}" não existe aqui: entra sem plano.`);
      } else if (!due) {
        warnings.push((cells.dueDate ?? '').trim() ? `Vencimento inválido (${cells.dueDate!.trim().slice(0, 40)}): entra sem plano.` : 'Sem vencimento: entra sem plano.');
      } else if (late > MEMBER_IMPORT_MAX_OVERDUE_DAYS) {
        warnings.push(`Vencido desde ${brDate(due.date)}, há mais de ${MEMBER_IMPORT_MAX_OVERDUE_DAYS} dias: entra sem plano.`);
      } else if (late > 0 && !target.autoRenew) {
        warnings.push(`O plano ${target.name} não renova e terminou em ${brDate(due.date)}: entra sem plano.`);
      } else if (late < -400) {
        warnings.push(`Vencimento muito distante (${brDate(due.date)}): entra sem plano.`);
      } else {
        const price = (cells.price ?? '').trim() ? parseMoney(cells.price!) : target.priceCents;
        if (price === null) warnings.push(`Valor inválido (${cells.price!.trim().slice(0, 40)}): usa o preço do plano.`);
        plan = target;
        planResult = { planId: target.id, name: target.name, dueDate: due.date, priceCents: price ?? target.priceCents, overdue: late > 0 };
      }
    }

    const status = duplicate ? 'DUPLICATE' : problems.length > 0 ? 'ERROR' : missing.length > 0 ? 'INCOMPLETE' : 'READY';
    return {
      data, plan,
      result: { line, name: data.fullName, status, problems: [...problems, ...(entering ? missing : [])], warnings: entering ? warnings : [], plan: entering ? planResult : null },
    };
  });
}
