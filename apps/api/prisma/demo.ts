/**
 * Academia de demonstração: pessoas, telefones e valores inventados, com datas sempre em volta de hoje.
 * Só roda num banco vazio (quem chama é o deploy/demo.sh, que sobe um sistema separado).
 *
 * Os telefones usam o DDD 39, que não existe no Brasil: nenhum botão de WhatsApp cai em alguém de verdade.
 */
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { PrismaClient, type PaymentMethod, type Prisma } from '@prisma/client';
import { CERTIFICATE_CONSENT_VERSION, DEFAULT_CONTRACT_BODY, DEFAULT_CONTRACT_TITLE, MODULE_CATALOG, automationDefinition, benchmarkKey, isValidCpf, weekdayOf, type AutomationKey } from '@shapeiro/contracts';
import { addDays, addMonths, businessDateOf, businessDateToDateColumn, diffDays, expiryInstant, zonedInstant } from '../src/common/utils/business-time';
import { PasswordService } from '../src/modules/auth/password.service';
import { ContractsService } from '../src/modules/contracts/contracts.service';
import { OnboardingService } from '../src/modules/onboarding/onboarding.service';
import { periodEndDate } from '../src/modules/subscriptions/subscription-rules';

const prisma = new PrismaClient();
const TZ = 'America/Sao_Paulo';
const SUNDAY = 0;
const now = new Date();
const today = businessDateOf(now, TZ);
const col = businessDateToDateColumn;
const at = (date: string, hour: number, minute = 0) => zonedInstant(date, (hour * 60 + minute) * 60, TZ);
const past = (d: Date) => d.getTime() <= now.getTime();

/** Sorteio com semente fixa: a mesma academia em toda instalação. */
let seed = 20261222;
const rnd = () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
};
const int = (min: number, max: number) => min + Math.floor(rnd() * (max - min + 1));
const pick = <T>(list: readonly T[]): T => list[Math.floor(rnd() * list.length)]!;
const chance = (p: number) => rnd() < p;

const WOMEN = ['Camila', 'Fernanda', 'Beatriz', 'Larissa', 'Patrícia', 'Aline', 'Vanessa', 'Renata', 'Tatiane', 'Gabriela', 'Letícia', 'Mônica', 'Priscila', 'Sabrina', 'Bruna', 'Débora', 'Elaine', 'Isabela', 'Luana', 'Natália', 'Simone', 'Yasmin', 'Carolina', 'Helena', 'Rosana', 'Viviane', 'Alice', 'Lívia', 'Cecília', 'Daniela'];
const MEN = ['Rodrigo', 'Thiago', 'Felipe', 'Gustavo', 'Marcelo', 'Diego', 'André', 'Leandro', 'Vitor', 'Eduardo', 'Fábio', 'Henrique', 'Igor', 'Jonas', 'Leonardo', 'Maurício', 'Otávio', 'Paulo', 'Renan', 'Sérgio', 'Wesley', 'Caio', 'Danilo', 'Everton', 'Bruno', 'Alan', 'César', 'Murilo', 'Samuel', 'Tiago'];
const LAST = ['Almeida', 'Barros', 'Cardoso', 'Dias', 'Esteves', 'Freitas', 'Gomes', 'Holanda', 'Inácio', 'Junqueira', 'Lacerda', 'Macedo', 'Nogueira', 'Oliveira', 'Pacheco', 'Queiroz', 'Ramos', 'Siqueira', 'Teixeira', 'Uchoa', 'Vasconcelos', 'Xavier', 'Moura', 'Peixoto', 'Rezende', 'Bittencourt', 'Farias', 'Lopes', 'Monteiro', 'Tavares'];
let phoneCount = 0;
const phone = () => { phoneCount += 1; return `399${String(8_800_000 + phoneCount * 137).padStart(8, '0')}`; };

async function main() {
  const password = process.env.DEMO_SENHA ?? '';
  if (password.length < 8) throw new Error('Defina DEMO_SENHA com pelo menos 8 caracteres.');
  if (await prisma.organization.count() > 0) throw new Error('Este banco já tem uma academia. A demonstração só é criada num banco vazio.');

  // --- Academia e equipe ------------------------------------------------------------------------
  const passwords = new PasswordService();
  const onboarding = new OnboardingService(prisma as never, passwords, { record: async () => undefined } as never);
  const base = await onboarding.onboard({
    organization: { name: 'Academia Modelo', slug: 'academia-modelo', timezone: TZ },
    owner: { fullName: 'Marina Prado', email: 'dono@demo.test', password },
  });
  const organizationId = base.organizationId;
  const unitId = base.unitId;
  await prisma.organization.update({ where: { id: organizationId }, data: {
    // CNPJ com dígito verificador errado de propósito: não é de nenhuma empresa
    brandName: 'Academia Modelo', document: '00000000000100', primaryColor: '#f2701d', portalTagline: 'Seu treino, do seu jeito', supportPhone: '3932210000', pixKeyType: 'EMAIL', pixKey: 'pix@academiamodelo.demo.test', pixReceiverName: 'Academia Modelo', pixCity: 'Cidade Modelo', createdAt: at(addMonths(today, -16), 9),
  } });
  await prisma.unit.update({ where: { id: unitId }, data: { phone: '3932210000', instagram: 'academiamodelo.demo', openingHours: 'Seg a sex, 6h às 22h. Sáb, 8h às 14h.',
    addressLine1: 'Rua das Palmeiras, 100', neighborhood: 'Centro', city: 'Cidade Modelo', state: 'MG' } });
  await prisma.organizationModule.updateMany({
    where: { organizationId, moduleKey: { in: MODULE_CATALOG.filter((m) => !m.hidden).map((m) => m.key) as never[] } }, data: { enabled: true, enabledAt: now },
  });
  const passwordHash = await passwords.hash(password);
  const staff = async (role: 'RECEPTIONIST' | 'INSTRUCTOR', fullName: string, email: string, crefNumber: string | null = null) => {
    const user = await prisma.user.create({ data: { organizationId, roleId: base.roleIds[role], fullName, email, passwordHash, status: 'ACTIVE', allUnitsAccess: true, crefNumber, phone: phone() } });
    await prisma.userUnitAccess.create({ data: { organizationId, userId: user.id, unitId, isDefault: true } });
    return user.id;
  };
  const owner = base.ownerUserId;
  const desk = await staff('RECEPTIONIST', 'Lucas Teles', 'recepcao@demo.test');
  const coach = await staff('INSTRUCTOR', 'Rafael Nunes', 'professor@demo.test');
  const coach2 = await staff('INSTRUCTOR', 'Júlia Castro', 'julia@demo.test');

  // --- Modalidades e planos -----------------------------------------------------------------------
  const modality = async (name: string, slug: string, category: 'STRENGTH' | 'FUNCTIONAL' | 'CROSSFIT' | 'PILATES' | 'WELLNESS', colorHex: string, minutes: number, booking: boolean) =>
    (await prisma.modality.create({ data: { organizationId, name, slug, category, colorHex, defaultDurationMinutes: minutes, requiresBooking: booking } })).id;
  const strength = await modality('Musculação', 'musculacao', 'STRENGTH', '#3b3b3b', 60, false);
  const functional = await modality('Funcional', 'funcional', 'FUNCTIONAL', '#f2701d', 50, true);
  const crossfit = await modality('CrossFit', 'crossfit', 'CROSSFIT', '#c0392b', 60, true);
  const pilates = await modality('Pilates', 'pilates', 'PILATES', '#7d6bb3', 50, true);
  const yoga = await modality('Yoga', 'yoga', 'WELLNESS', '#2f8f7b', 60, true);
  const plan = async (sortOrder: number, name: string, slug: string, billingCycle: 'MONTHLY' | 'QUARTERLY' | 'ANNUAL' | 'DAILY', priceCents: number, modalityIds: string[], extra: Partial<Prisma.PlanUncheckedCreateInput> = {}) => {
    const row = await prisma.plan.create({ data: { organizationId, name, slug, billingCycle, priceCents, sortOrder, autoRenew: true, ...extra } });
    await prisma.planModality.createMany({ data: modalityIds.map((modalityId) => ({ organizationId, planId: row.id, modalityId })) });
    return row;
  };
  const monthly = await plan(1, 'Musculação mensal', 'musculacao-mensal', 'MONTHLY', 11_990, [strength], { enrollmentFeeCents: 4_000 });
  const complete = await plan(2, 'Completo mensal', 'completo-mensal', 'MONTHLY', 16_990, [strength, functional, pilates, yoga], { enrollmentFeeCents: 4_000 });
  const quarterly = await plan(3, 'Completo trimestral', 'completo-trimestral', 'QUARTERLY', 44_970, [strength, functional, pilates, yoga], { freezeMaxDays: 15 });
  const annual = await plan(4, 'Musculação anual', 'musculacao-anual', 'ANNUAL', 107_880, [strength], { freezeMaxDays: 30 });
  const cross = await plan(5, 'CrossFit mensal', 'crossfit-mensal', 'MONTHLY', 21_990, [crossfit, strength], { enrollmentFeeCents: 4_000 });
  await plan(6, 'Diária', 'diaria', 'DAILY', 3_500, [strength], { autoRenew: false });

  // --- Alunos, planos e mensalidades ---------------------------------------------------------------
  type Person = { id: string; name: string; female: boolean; start: string; plan: typeof monthly | null; live: boolean; fate: string; freq: number; hour: number; left: string };
  const people: Person[] = [];
  const members: Prisma.MemberCreateManyInput[] = [];
  const subs: Prisma.SubscriptionCreateManyInput[] = [];
  const charges: Prisma.ChargeCreateManyInput[] = [];
  const receipts: Array<{ chargeId: string; memberId: string; date: string; cents: number; method: PaymentMethod }> = [];
  const REASONS = ['PRICE', 'PRICE', 'TIME', 'TIME', 'MOVED', 'HEALTH', 'COMPETITOR'];
  const names = new Set<string>();
  const rules = { clampBillingDayToMonthEnd: true };

  const TOTAL = 146;
  for (let i = 0; i < TOTAL; i += 1) {
    const female = i === 0 ? true : chance(0.52);
    let name = i === 0 ? 'Camila Duarte' : '';
    while (!name || (names.has(name) && i > 0)) name = `${pick(female ? WOMEN : MEN)} ${pick(LAST)}`;
    names.add(name);
    // Quem é quem: a maioria em dia, alguns casos de cada situação para mostrar
    const fate = i === 0 ? 'star' : i <= 9 ? 'overdue' : i <= 12 ? 'grace' : i <= 17 ? 'no_plan' : i <= 40 ? 'left' : i <= 42 ? 'frozen' : i === 43 ? 'blocked' : i <= 64 ? 'new' : 'ok';
    const chosen = i === 0 ? complete : fate === 'overdue' || fate === 'grace' ? pick([monthly, complete, cross])
      : pick([monthly, monthly, monthly, complete, complete, cross, cross, quarterly, annual]);
    // Vencimento há poucos dias para os atrasados; o resto espalhado, com mais gente nos meses recentes
    const lateDays = fate === 'overdue' ? int(6, 24) : fate === 'grace' ? int(1, 3) : 0;
    const monthsAgo = i === 0 ? 11 : Math.floor((rnd() ** 1.35) * 14);
    let start = lateDays > 0 ? addMonths(addDays(today, -lateDays), -int(2, 9)) : addDays(addMonths(today, -monthsAgo), -int(0, 27));
    if (fate === 'left' && diffDays(start, today) < 95) start = addDays(today, -int(100, 380));
    if (fate === 'no_plan') start = addDays(today, -int(0, 6));
    // Academia crescendo: gente nova no último mês, para os números do dono subirem
    if (fate === 'new') start = addDays(today, -int(0, 27));
    if (start > today) start = today;
    const birth = `${int(1968, 2007)}-${String(int(1, 12)).padStart(2, '0')}-${String(int(1, 28)).padStart(2, '0')}`;
    const id = randomUUID();
    const person: Person = { id, name, female, start, plan: fate === 'no_plan' ? null : chosen, live: !['no_plan', 'left', 'blocked'].includes(fate), fate,
      freq: i === 0 ? 0.62 : fate === 'ok' && chance(0.12) ? 0.03 : 0.18 + rnd() * 0.42, hour: pick([6, 6, 7, 7, 8, 9, 12, 16, 17, 18, 18, 18, 19, 19, 20]), left: today };
    people.push(person);
    members.push({
      id, organizationId, primaryUnitId: unitId, fullName: name, phone: phone(), email: `${name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/ /g, '.')}@demo.test`,
      birthDate: col(i === 1 ? `1991-${today.slice(5) === '02-29' ? '02-28' : today.slice(5)}` : birth), gender: female ? 'FEMALE' : 'MALE', registrationCode: String(1001 + i),
      status: fate === 'blocked' ? 'BLOCKED' : person.live ? 'ACTIVE' : 'INACTIVE', blockedReason: fate === 'blocked' ? 'Cheque devolvido, aguardando acerto.' : null,
      createdAt: at(start, int(8, 20), int(0, 59)),
    });
    if (!person.plan) continue;

    const subscriptionId = randomUUID();
    const billingDay = Number(start.slice(8, 10));
    const quit = fate === 'left' ? addDays(start, int(60, Math.max(61, diffDays(start, today) - (i <= 20 ? 2 : 34)))) : null;
    let from = start; let periodStart = start; let paidUntil = start; let first = true;
    for (;;) {
      const end = periodEndDate(person.plan, from, billingDay, rules);
      const unpaid = lateDays > 0 && end > today;
      const chargeId = randomUUID();
      const paidOn = first ? from : addDays(from, pick([-2, -1, 0, 0, 0, 0, 1, 2]));
      const payDate = paidOn > today ? today : paidOn;
      charges.push({ id: chargeId, organizationId, unitId, memberId: id, subscriptionId, kind: 'MEMBERSHIP',
        description: `Mensalidade ${person.plan.name} (${from.split('-').reverse().join('/')} a ${end.split('-').reverse().join('/')})`, amountCents: person.plan.priceCents,
        dueDate: col(from), periodStart: col(from), periodEnd: col(end), status: unpaid ? 'OPEN' : 'PAID', paidAt: unpaid ? null : at(payDate, 12), createdAt: at(first ? from : addDays(from, -7), 6) });
      if (!unpaid) {
        receipts.push({ chargeId, memberId: id, date: payDate, cents: person.plan.priceCents, method: pick(['PIX', 'PIX', 'PIX', 'PIX', 'CARD', 'CARD', 'CARD', 'CASH'] as const) });
        periodStart = from; paidUntil = end;
      }
      if (first && person.plan.enrollmentFeeCents > 0) {
        const feeId = randomUUID();
        charges.push({ id: feeId, organizationId, unitId, memberId: id, subscriptionId, kind: 'ENROLLMENT_FEE', description: `Taxa de matrícula — ${person.plan.name}`, amountCents: person.plan.enrollmentFeeCents,
          dueDate: col(from), status: 'PAID', paidAt: at(payDate, 12), createdAt: at(from, 6) });
        receipts.push({ chargeId: feeId, memberId: id, date: payDate, cents: person.plan.enrollmentFeeCents, method: pick(['PIX', 'CARD', 'CASH'] as const) });
      }
      first = false;
      from = end;
      if (from > today || (quit && from > quit)) break;
    }
    if (quit) person.left = quit;
    const canceled = quit ? at(quit, int(9, 19)) : null;
    const accessEnd = expiryInstant(paidUntil, TZ);
    const reason = pick(REASONS);
    subs.push({ id: subscriptionId, organizationId, unitId, memberId: id, planId: person.plan.id, status: canceled ? 'CANCELED' : fate === 'frozen' ? 'FROZEN' : 'ACTIVE',
      priceCents: person.plan.priceCents, finalPriceCents: person.plan.priceCents, enrollmentFeeCents: person.plan.enrollmentFeeCents, billingDay, startsAt: at(start, 8), createdAt: at(start, 8),
      currentPeriodStart: at(periodStart, 0), currentPeriodEnd: accessEnd, autoRenew: !canceled, endsAt: canceled ? accessEnd : null, canceledAt: canceled, cancelReason: canceled ? reason : null,
      ...(fate === 'frozen' ? { frozenAt: at(addDays(today, -5), 0), frozenUntil: expiryInstant(addDays(today, 9), TZ) } : {}) });
  }
  // Plano já encerrado há tempo não deixa o aluno "cancelado mas ainda entrando"
  await prisma.member.createMany({ data: members });
  await prisma.subscription.createMany({ data: subs });
  for (const s of subs.filter((x) => x.status === 'FROZEN')) {
    await prisma.subscriptionFreeze.create({ data: { organizationId, subscriptionId: s.id!, startsAt: col(addDays(today, -5)), endsAt: col(addDays(today, 9)), days: 15, reason: 'Viagem a trabalho', registeredByUserId: desk } });
  }

  // --- Caixa: um dia por data, fechado; o de hoje fica aberto ------------------------------------------
  const byDay = new Map<string, typeof receipts>();
  for (const r of receipts) {
    // Domingo a recepção não abre: recebe na segunda (ou hoje, se hoje for domingo)
    const date = weekdayOf(r.date) === SUNDAY && addDays(r.date, 1) <= today ? addDays(r.date, 1) : r.date;
    byDay.set(date, [...(byDay.get(date) ?? []), { ...r, date }]);
  }
  if (!byDay.has(today)) byDay.set(today, []);
  const sessions: Prisma.CashSessionCreateManyInput[] = [];
  const movements: Prisma.CashMovementCreateManyInput[] = [];
  const payments: Prisma.PaymentCreateManyInput[] = [];
  const paidAt = new Map<string, Date>();
  for (const [date, list] of [...byDay].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const id = randomUUID(); const open = date === today;
    let cash = 10_000;
    for (const r of list) {
      let when = at(date, int(8, 19), int(0, 59));
      if (!past(when)) when = new Date(now.getTime() - int(2, 40) * 60_000);
      if (r.method === 'CASH') cash += r.cents;
      paidAt.set(r.chargeId, when);
      payments.push({ organizationId, chargeId: r.chargeId, memberId: r.memberId, method: r.method, amountCents: r.cents, receivedAt: when, receivedByUserId: desk, cashSessionId: id });
    }
    if (!open && chance(0.12) && cash > 14_000) {
      movements.push({ organizationId, cashSessionId: id, type: 'WITHDRAWAL', amountCents: 3_000, reason: pick(['Material de limpeza', 'Galão de água', 'Lâmpada da recepção']), createdByUserId: desk, createdAt: at(date, 15) });
      cash -= 3_000;
    }
    const difference = !open && chance(0.05) ? pick([-200, -500, 100]) : 0;
    const opened = at(date, 6, 2);
    sessions.push({ id, organizationId, unitId, userId: desk, status: open ? 'OPEN' : 'CLOSED', openedAt: past(opened) ? opened : new Date(now.getTime() - 60_000), openingCents: 10_000,
      ...(open ? {} : { closedAt: at(date, 21, int(0, 25)), closedByUserId: desk, expectedCents: cash, countedCents: cash + difference, differenceCents: difference, closeNote: difference ? 'Conferido duas vezes, diferença de troco.' : null }) });
  }
  await prisma.cashSession.createMany({ data: sessions });
  await prisma.cashMovement.createMany({ data: movements });
  await prisma.charge.createMany({ data: charges.map((c) => (paidAt.has(c.id!) ? { ...c, paidAt: paidAt.get(c.id!)! } : c)) });
  await prisma.payment.createMany({ data: payments });

  // --- Entradas dos últimos 60 dias ---------------------------------------------------------------------
  const entries: Prisma.AuditLogCreateManyInput[] = [];
  const enter = (p: Person, when: Date) => entries.push({ organizationId, unitId, actorUserId: desk, action: 'access.check_in', resourceType: 'member', resourceId: p.id, metadata: { status: 'ACTIVE', reasonCode: 'ACTIVE' }, createdAt: when });
  const days = Array.from({ length: 60 }, (_, i) => addDays(today, i - 59));
  for (const p of people) {
    if (!p.plan) continue;
    for (const date of days) {
      if (date < p.start || date > p.left || weekdayOf(date) === SUNDAY) continue;
      if (p.fate === 'overdue' && diffDays(date, today) < 8) continue;
      if (p.fate === 'frozen' && diffDays(date, today) < 6) continue;
      if (p.fate === 'blocked' && diffDays(date, today) < 20) continue;
      const when = at(date, Math.max(6, p.hour + pick([-1, 0, 0, 0, 1])), int(0, 59));
      if (chance(p.freq) && past(when)) enter(p, when);
    }
  }
  for (let i = 0; i < entries.length; i += 1000) await prisma.auditLog.createMany({ data: entries.slice(i, i + 1000) });

  // --- Treinos ---------------------------------------------------------------------------------------------
  type Line = [name: string, sets: number, reps: string, kg: number | null, rest: number];
  const SHEETS: Array<{ name: string; goal: 'HYPERTROPHY' | 'WEIGHT_LOSS' | 'STRENGTH'; level: 'BEGINNER' | 'INTERMEDIATE'; days: Array<{ name: string; items: Line[] }> }> = [
    { name: 'Hipertrofia ABC', goal: 'HYPERTROPHY', level: 'INTERMEDIATE', days: [
      { name: 'Peito, ombro e tríceps', items: [['Supino reto com barra', 4, '8-10', 30, 90], ['Supino inclinado com halteres', 3, '10', 12, 75], ['Voador (peck deck)', 3, '12', 25, 60], ['Desenvolvimento com halteres', 3, '10', 10, 75], ['Elevação lateral com halteres', 3, '12', 6, 45], ['Tríceps corda', 3, '12', 15, 45]] },
      { name: 'Costas e bíceps', items: [['Puxada alta (pulldown)', 4, '10', 35, 75], ['Remada baixa na polia', 3, '10', 35, 75], ['Remada unilateral com halter (serrote)', 3, '10', 14, 60], ['Face pull na polia', 3, '15', 12, 45], ['Rosca direta com barra', 3, '10', 15, 60], ['Rosca martelo com halteres', 3, '12', 8, 45]] },
      { name: 'Pernas e abdômen', items: [['Agachamento livre com barra', 4, '8-10', 40, 120], ['Leg press 45°', 4, '12', 100, 90], ['Cadeira extensora', 3, '12', 30, 60], ['Mesa flexora', 3, '12', 25, 60], ['Panturrilha em pé', 4, '15', 40, 45], ['Prancha', 3, '40 s', null, 45]] }] },
    { name: 'Emagrecimento AB', goal: 'WEIGHT_LOSS', level: 'BEGINNER', days: [
      { name: 'Corpo todo 1', items: [['Agachamento goblet com halter', 3, '15', 10, 45], ['Supino na máquina', 3, '15', 15, 45], ['Remada sentada na máquina', 3, '15', 25, 45], ['Cadeira abdutora', 3, '15', 30, 45], ['Abdominal reto', 3, '20', null, 30], ['Bicicleta ergométrica', 1, '20 min', null, 0]] },
      { name: 'Corpo todo 2', items: [['Leg press 45°', 3, '15', 70, 60], ['Puxada alta (pulldown)', 3, '15', 25, 45], ['Desenvolvimento na máquina', 3, '15', 10, 45], ['Cadeira flexora', 3, '15', 25, 45], ['Prancha', 3, '30 s', null, 30], ['Esteira', 1, '25 min', null, 0]] }] },
    { name: 'Força básica AB', goal: 'STRENGTH', level: 'INTERMEDIATE', days: [
      { name: 'Agachar e empurrar', items: [['Agachamento livre com barra', 5, '5', 60, 150], ['Supino reto com barra', 5, '5', 45, 150], ['Desenvolvimento militar', 3, '6', 25, 120], ['Tríceps na polia', 3, '10', 20, 60]] },
      { name: 'Puxar', items: [['Levantamento terra', 4, '5', 70, 180], ['Remada curvada com barra', 4, '6', 40, 120], ['Barra fixa pronada', 3, '6', null, 120], ['Rosca direta com barra', 3, '10', 20, 60]] }] },
  ];
  const wanted = [...new Set(SHEETS.flatMap((s) => s.days.flatMap((d) => d.items.map((x) => x[0]))))];
  const found = new Map((await prisma.exercise.findMany({ where: { organizationId: null, name: { in: wanted } }, select: { id: true, name: true } })).map((e) => [e.name, e.id]));
  const absent = wanted.filter((n) => !found.has(n));
  if (absent.length > 0) throw new Error(`Exercícios fora do catálogo: ${absent.join(', ')}`);

  type Day = { id: string; label: string; name: string; items: Array<{ id: string; line: Line }> };
  const sheet = async (index: number, memberId: string | null, startsOn: string | null, sourcePlanId: string | null) => {
    const s = SHEETS[index]!;
    const row = await prisma.workoutPlan.create({ data: { organizationId, memberId, sourcePlanId, name: s.name, goal: s.goal, level: s.level, startsOn: startsOn ? col(startsOn) : null,
      endsOn: startsOn ? col(addDays(startsOn, 90)) : null, createdByUserId: chance(0.6) ? coach : coach2, ...(startsOn ? { createdAt: at(startsOn, 10) } : {}) } });
    const dayRows: Day[] = s.days.map((d, position) => ({ id: randomUUID(), label: 'ABC'[position]!, name: d.name, items: d.items.map((line) => ({ id: randomUUID(), line })) }));
    await prisma.workoutDay.createMany({ data: dayRows.map((d, position) => ({ id: d.id, organizationId, planId: row.id, label: d.label, name: d.name, position })) });
    await prisma.workoutItem.createMany({ data: dayRows.flatMap((d) => d.items.map(({ id, line: [name, sets, reps, kg, rest] }, position) => ({ id, organizationId, dayId: d.id, exerciseId: found.get(name)!, position, sets, reps,
      loadGrams: kg === null ? null : kg * 1000, restSeconds: rest || null }))) });
    return { id: row.id, name: s.name, days: dayRows };
  };
  const templates: string[] = [];
  for (let i = 0; i < SHEETS.length; i += 1) templates.push((await sheet(i, null, null, null)).id);

  const lifters = people.filter((p) => p.live && p.plan && p.plan.id !== cross.id);
  const workoutSessions: Prisma.WorkoutSessionCreateManyInput[] = [];
  const setLogs: Prisma.WorkoutSetLogCreateManyInput[] = [];
  for (const [n, p] of lifters.entries()) {
    if (n > 0 && chance(0.09)) continue; // alguns sem ficha: aparecem na lista do professor
    const index = n === 0 ? 0 : pick([0, 0, 1, 1, 2]);
    // Uns com a ficha quase vencendo, outros com ela já vencida
    const age = Math.min(n === 0 ? 70 : chance(0.15) ? int(62, 105) : int(3, 54), diffDays(p.start, today));
    const startsOn = addDays(today, -age);
    const w = await sheet(index, p.id, startsOn, templates[index]!);
    await prisma.memberTrainingProfile.create({ data: { organizationId, memberId: p.id, goal: SHEETS[index]!.goal, weeklyTarget: n === 0 ? 4 : int(2, 5), updatedByUserId: coach } });
    if (n > 60) continue;
    // O treino registrado acompanha as entradas do aluno, com carga subindo devagar
    const visits = entries.filter((e) => e.resourceId === p.id && businessDateOf(e.createdAt as Date, TZ) >= startsOn).map((e) => e.createdAt as Date).sort((a, b) => a.getTime() - b.getTime());
    visits.forEach((visit, v) => {
      if (n > 0 && chance(0.25)) return;
      const done = new Date(visit.getTime() + int(50, 75) * 60_000);
      if (!past(done)) return;
      const day = w.days[v % w.days.length]!; const id = randomUUID();
      workoutSessions.push({ id, organizationId, memberId: p.id, planId: w.id, dayId: day.id, planName: w.name, dayLabel: day.label, dayName: day.name, performedAt: done, perceivedEffort: int(6, 9), selfRecorded: true, createdAt: done });
      for (const { id: itemId, line: [name, sets, reps, kg] } of day.items) {
        if (/min| s$/.test(reps)) continue;
        const target = Number(/\d+$/.exec(reps)![0]);
        const load = kg === null ? null : Math.round((kg * (p.female ? 0.8 : 1.1) * (1 + v * 0.012)) / 2) * 2;
        for (let s = 1; s <= sets; s += 1) setLogs.push({ organizationId, sessionId: id, itemId, exerciseId: found.get(name)!, exerciseName: name, setNumber: s, reps: Math.max(3, target - (s === sets ? int(0, 2) : 0)), loadGrams: load === null ? null : load * 1000 });
      }
    });
  }
  await prisma.workoutSession.createMany({ data: workoutSessions });
  for (let i = 0; i < setLogs.length; i += 2000) await prisma.workoutSetLog.createMany({ data: setLogs.slice(i, i + 2000) });

  // --- Avaliação física --------------------------------------------------------------------------------------
  const mm = (cm: number) => Math.round(cm * 10);
  const assess = (p: Person, date: string, height: number, kg: number, fat: number) => {
    const k = kg / (p.female ? 65 : 80); const g = (fat - (p.female ? 27 : 18)) / 10;
    const f = p.female;
    const arm = (f ? 28 : 34) * k; const thigh = (f ? 56 : 57) * k; const calf = (f ? 36 : 38) * k;
    return { organizationId, memberId: p.id, assessedOn: col(date), sex: f ? 'FEMALE' as const : 'MALE' as const, weightGrams: Math.round(kg * 10) * 100, heightMm: height * 10, restingHeartRate: int(60, 78), systolic: int(112, 128), diastolic: int(70, 82),
      protocol: 'BIOIMPEDANCE' as const, bodyFatTenths: Math.round(fat * 10),
      measurements: { NECK: mm((f ? 32 : 39) * k), SHOULDERS: mm((f ? 102 : 118) * k), CHEST: mm((f ? 90 : 101) * k), WAIST: mm(((f ? 72 : 85) + g * 5) * k), ABDOMEN: mm(((f ? 80 : 88) + g * 6) * k), HIPS: mm(((f ? 100 : 98) + g * 3) * k),
        ARM_RELAXED_RIGHT: mm(arm), ARM_RELAXED_LEFT: mm(arm - 0.4), ARM_FLEXED_RIGHT: mm(arm + 2.2), ARM_FLEXED_LEFT: mm(arm + 1.7), FOREARM_RIGHT: mm(arm * 0.84), FOREARM_LEFT: mm(arm * 0.83), THIGH_RIGHT: mm(thigh), THIGH_LEFT: mm(thigh - 0.6), CALF_RIGHT: mm(calf), CALF_LEFT: mm(calf - 0.3) },
      anamnesis: { parq: [false, false, false, false, false, false, false], goals: f ? 'Emagrecer e ganhar disposição' : 'Ganhar massa muscular', injuries: null, diseases: null, medications: null, surgeries: null, activityLevel: 'MODERATE', smoker: false, notes: null },
      assessedByUserId: coach, createdAt: at(date, 15) };
  };
  const star = people[0]!;
  const assessments = [[-300, 74.2, 34.1], [-210, 71.5, 31.8], [-120, 68.9, 29.0], [-32, 66.4, 26.7]].map(([d, kg, fat]) => assess(star, addDays(today, d!), 165, kg!, fat!));
  for (const p of people.filter((x) => x.live && x.plan && x !== star)) {
    if (chance(0.22)) continue;
    const height = p.female ? int(155, 174) : int(167, 188);
    let kg = (p.female ? 22 + rnd() * 6 : 23 + rnd() * 6) * (height / 100) ** 2; let fat = p.female ? int(23, 36) : int(14, 28);
    const span = diffDays(p.start, today); const times = Math.min(3, 1 + Math.floor(span / 95));
    for (let t = times; t >= 1; t -= 1) {
      assessments.push(assess(p, addDays(today, -Math.min(span, t * 88 - (chance(0.08) ? -8 : int(4, 80)))), height, kg, fat));
      kg -= 0.4 + rnd() * 1.6; fat -= 0.4 + rnd() * 1.4;
    }
  }
  await prisma.physicalAssessment.createMany({ data: assessments });
  await prisma.memberGoal.createMany({ data: [
    { organizationId, memberId: star.id, type: 'WEIGHT', direction: 'DOWN', startValue: 74_200, targetValue: 64_000, deadline: col(addDays(today, 60)), createdByUserId: coach, createdAt: at(addDays(today, -300), 15) },
    { organizationId, memberId: star.id, type: 'LIFT', exerciseId: found.get('Agachamento livre com barra')!, direction: 'UP', startValue: 32_000, targetValue: 50_000, deadline: col(addDays(today, 45)), createdByUserId: coach, createdAt: at(addDays(today, -70), 10) },
    { organizationId, memberId: star.id, type: 'CUSTOM', title: 'Correr 5 km sem parar', status: 'ACHIEVED', achievedAt: at(addDays(today, -40), 19), createdByUserId: coach, createdAt: at(addDays(today, -210), 15) },
  ] });
  await prisma.memberAppAccount.create({ data: { organizationId, memberId: star.id, email: 'aluna@demo.test', passwordHash } });

  // --- Grade de aulas e reservas -----------------------------------------------------------------------------
  const GRID: Array<[string, string, number[], number, number, number, string]> = [
    [functional, coach, [1, 3, 5], 7, 50, 16, 'Sala 1'], [functional, coach, [1, 2, 3, 4], 18, 50, 16, 'Sala 1'], [crossfit, coach2, [1, 2, 3, 4, 5], 6, 60, 14, 'Box'],
    [crossfit, coach2, [1, 2, 3, 4, 5], 19, 60, 14, 'Box'], [crossfit, coach2, [6], 9, 60, 18, 'Box'], [pilates, coach2, [2, 4], 8, 50, 8, 'Sala 2'], [pilates, coach2, [1, 3], 17, 50, 8, 'Sala 2'], [yoga, coach, [2, 4], 20, 60, 12, 'Sala 2'], [yoga, coach, [6], 10, 60, 12, 'Sala 2'],
  ];
  const schedules = GRID.flatMap(([modalityId, instructorUserId, weekdays, hour, durationMinutes, capacity, room]) => weekdays.map((weekday) => ({
    id: randomUUID(), organizationId, modalityId, instructorUserId, weekday, startMinute: hour * 60, durationMinutes, capacity, room, validFrom: col(addDays(today, -120)), createdByUserId: owner })));
  await prisma.classSchedule.createMany({ data: schedules });
  const canBook = (modalityId: string) => people.filter((p) => p.live && !['overdue', 'frozen'].includes(p.fate) && (modalityId === crossfit ? p.plan!.id === cross.id : p.plan!.id === complete.id || p.plan!.id === quarterly.id));
  const bookings: Prisma.ClassBookingCreateManyInput[] = [];
  for (let d = -21; d <= 6; d += 1) {
    const date = addDays(today, d);
    for (const s of schedules.filter((x) => x.weekday === weekdayOf(date))) {
      const over = past(at(date, (s.startMinute + s.durationMinutes) / 60));
      const group = canBook(s.modalityId).filter((p) => p.start <= date && chance(d > 3 ? 0.14 : d > 0 ? 0.24 : 0.36)).slice(0, s.capacity);
      if (d === 0 && s.modalityId === functional && !group.includes(star)) group.splice(0, 1, star);
      for (const p of group) bookings.push({ organizationId, scheduleId: s.id, memberId: p.id, classDate: col(date), status: over ? (chance(0.88) ? 'ATTENDED' : 'NO_SHOW') : 'BOOKED', attendanceByUserId: over ? s.instructorUserId : null, createdAt: new Date(Math.min(now.getTime(), at(addDays(date, -1), 14).getTime())) });
    }
  }
  await prisma.classBooking.createMany({ data: bookings, skipDuplicates: true });

  // --- WOD ------------------------------------------------------------------------------------------------------
  type W = Pick<Prisma.WodUncheckedCreateInput, 'title' | 'type' | 'scoreType' | 'timeCapSeconds' | 'durationSeconds' | 'description' | 'scaledDescription' | 'benchmarkName'>;
  const WODS: W[] = [
    { title: 'Fran', type: 'FOR_TIME', scoreType: 'TIME', timeCapSeconds: 600, description: '21-15-9\nThruster (43/30 kg)\nPull-up', scaledDescription: '21-15-9\nThruster (30/20 kg)\nPull-up com elástico', benchmarkName: 'Fran' },
    { title: 'AMRAP 15', type: 'AMRAP', scoreType: 'ROUNDS_REPS', durationSeconds: 900, description: '10 burpees\n15 kettlebell swings (24/16 kg)\n20 air squats', scaledDescription: '6 burpees\n12 kettlebell swings (16/12 kg)\n15 air squats' },
    { title: 'Back squat 5x5', type: 'FREE', scoreType: 'LOAD', description: 'Construa até a carga pesada do dia em 5 séries de 5.', scaledDescription: 'Mesmo formato, com goblet squat.' },
    { title: 'Cindy', type: 'AMRAP', scoreType: 'ROUNDS_REPS', durationSeconds: 1200, description: '5 pull-ups\n10 push-ups\n15 air squats', scaledDescription: '5 ring rows\n10 push-ups com joelhos\n15 air squats', benchmarkName: 'Cindy' },
    { title: 'Corrida e remo', type: 'FOR_TIME', scoreType: 'TIME', timeCapSeconds: 1500, description: '3 rounds:\n400 m corrida\n500 m remo\n15 box jumps (60/50 cm)', scaledDescription: '3 rounds:\n200 m corrida\n300 m remo\n12 step-ups' },
  ];
  const crossers = people.filter((p) => p.live && p.plan?.id === cross.id);
  let turn = 0;
  for (let d = -27; d <= 1; d += 1) {
    const date = addDays(today, d);
    if (weekdayOf(date) === SUNDAY) continue;
    const w = d === 0 ? WODS[0]! : WODS[1 + (turn += 1) % (WODS.length - 1)]!;
    const wod = await prisma.wod.create({ data: { organizationId, date: col(date), ...w, benchmarkKey: w.benchmarkName ? benchmarkKey(w.benchmarkName) : null, createdByUserId: coach2, createdAt: at(addDays(date, -1), 20) > now ? now : at(addDays(date, -1), 20) } });
    if (d > 0) continue;
    const results: Prisma.WodResultCreateManyInput[] = crossers.filter((p) => p.start <= date && chance(d === 0 ? 0.5 : 0.45)).map((p) => ({
      organizationId, wodId: wod.id, memberId: p.id, division: chance(0.55) ? 'RX' as const : 'SCALED' as const, recordedByUserId: coach2, createdAt: d === 0 ? now : at(date, 20),
      ...(w.scoreType === 'TIME' ? { timeSeconds: int(Math.round(w.timeCapSeconds! * 0.42), Math.round(w.timeCapSeconds! * 0.93)) } : w.scoreType === 'LOAD' ? { loadGrams: (p.female ? int(20, 38) : int(35, 65)) * 2000 } : { rounds: int(5, w.durationSeconds! > 1000 ? 19 : 9), reps: int(0, 24) }),
    }));
    await prisma.wodResult.createMany({ data: results });
  }

  // --- Interessados e WhatsApp --------------------------------------------------------------------------------------
  const hoursAgo = (h: number) => new Date(now.getTime() - h * 3_600_000);
  const nextTrial = at(addDays(today, weekdayOf(addDays(today, 1)) === SUNDAY ? 2 : 1), 18);
  const LEADS: Array<[string, 'NEW' | 'TALKING' | 'TRIAL' | 'VISITED' | 'LOST', 'WHATSAPP' | 'INSTAGRAM' | 'REFERRAL' | 'WALK_IN', string, number]> = [
    ['Joana Mendonça', 'NEW', 'WHATSAPP', 'Musculação', 1], ['Ricardo Paiva', 'NEW', 'INSTAGRAM', 'CrossFit', 5], ['Kelly Brandão', 'NEW', 'WHATSAPP', 'Pilates', 20], ['Anderson Leal', 'TALKING', 'WHATSAPP', 'Musculação', 26],
    ['Michele Rocha', 'TALKING', 'REFERRAL', 'Funcional', 49], ['Fabrício Neves', 'TALKING', 'INSTAGRAM', 'Plano anual', 72], ['Tainá Borges', 'TRIAL', 'WHATSAPP', 'Yoga', 30], ['Cláudio Serra', 'TRIAL', 'WALK_IN', 'CrossFit', 52],
    ['Regina Fontes', 'VISITED', 'REFERRAL', 'Pilates', 96], ['Josué Amaral', 'VISITED', 'WHATSAPP', 'Musculação', 120], ['Wagner Pinho', 'LOST', 'INSTAGRAM', 'CrossFit', 300],
  ];
  const leads = new Map<string, { id: string; phone: string }>();
  for (const [name, stage, source, interest, h] of LEADS) {
    const number = phone();
    const row = await prisma.lead.create({ data: { organizationId, name, phone: number, source, stage, interest, trialAt: stage === 'TRIAL' ? nextTrial : null, lostReason: stage === 'LOST' ? 'Achou longe de casa' : null,
      assignedUserId: stage === 'NEW' ? null : desk, createdByUserId: desk, createdAt: hoursAgo(h + 3), stageChangedAt: hoursAgo(h) } });
    leads.set(name, { id: row.id, phone: number });
  }
  // Quem chegou pelo funil e fechou plano neste mês
  const won = people.filter((p) => p.fate === 'new').sort((a, b) => (a.start < b.start ? 1 : -1)).slice(0, 4);
  await prisma.lead.createMany({ data: won.map((p, i) => ({ organizationId, name: p.name, phone: members.find((m) => m.id === p.id)!.phone!, source: (['WHATSAPP', 'INSTAGRAM', 'REFERRAL', 'WHATSAPP'] as const)[i]!, stage: 'WON' as const, interest: p.plan!.name,
    memberId: p.id, assignedUserId: desk, createdByUserId: desk, createdAt: at(addDays(p.start, -3), 11), stageChangedAt: at(p.start, 8) })) });
  const overdue = people.find((p) => p.fate === 'overdue')!;
  const chat = async (name: string, number: string, link: { memberId?: string; leadId?: string }, unread: number, messages: Array<['IN' | 'OUT' | 'NOTE', number, string, string?]>) => {
    const last = messages[messages.length - 1]!;
    const c = await prisma.waConversation.create({ data: { organizationId, phone: `55${number}`, phoneKey: number.slice(0, 2) + number.slice(3), name, ...link, unread, lastMessageAt: hoursAgo(last[1]), lastPreview: last[2].slice(0, 150), lastFromMe: last[0] !== 'IN',
      assignedUserId: unread ? null : desk, createdAt: hoursAgo(messages[0]![1]) } });
    await prisma.waMessage.createMany({ data: messages.map(([direction, h, body, automationKey]) => ({ organizationId, conversationId: c.id, direction, body, status: direction === 'OUT' ? 'READ' as const : 'SENT' as const,
      authorUserId: direction === 'IN' || automationKey ? null : desk, automationKey: automationKey ?? null, createdAt: hoursAgo(h) })) });
  };
  const phoneOf = (p: Person) => members.find((m) => m.id === p.id)!.phone!;
  const lead = (name: string) => leads.get(name)!;
  await chat('Joana Mendonça', lead('Joana Mendonça').phone, { leadId: lead('Joana Mendonça').id }, 2, [['IN', 1.1, 'Oi, boa tarde! Quanto custa a musculação?'], ['IN', 1, 'E tem aula experimental?']]);
  await chat(star.name, phoneOf(star), { memberId: star.id }, 0, [['IN', 27, 'Oi Lucas, consigo trocar minha aula de hoje para as 18h?'], ['OUT', 26.8, 'Consegue sim, Camila! Já reservei para você.'], ['IN', 26.7, 'Maravilha, obrigada! 💪']]);
  await chat(overdue.name, phoneOf(overdue), { memberId: overdue.id }, 1, [['OUT', 30, `Oi, ${overdue.name.split(' ')[0]}! Sua mensalidade da Academia Modelo venceu. Se já pagou, pode desconsiderar.`, 'OVERDUE'], ['IN', 3, 'Opa, tinha esquecido. Vou passar aí hoje à noite para acertar.']]);
  await chat('Anderson Leal', lead('Anderson Leal').phone, { leadId: lead('Anderson Leal').id }, 0, [['IN', 27, 'Vocês abrem que horas?'], ['OUT', 26.5, 'De segunda a sexta das 6h às 22h, e sábado das 8h às 14h. Quer conhecer?'], ['IN', 26, 'Quero sim, vou ver o melhor dia'], ['NOTE', 25.9, 'Trabalha perto, prefere treinar antes das 8h.']]);
  await chat('Tainá Borges', lead('Tainá Borges').phone, { leadId: lead('Tainá Borges').id }, 0, [['IN', 31, 'Queria experimentar a aula de yoga'], ['OUT', 30, 'Sua aula experimental está marcada! Venha com roupa leve, o tapete é por nossa conta.'], ['IN', 29.9, 'Perfeito 😊']]);
  await prisma.waQuickReply.createMany({ data: [
    { organizationId, title: 'Preços', body: 'Musculação mensal: R$ 119,90. Completo, com todas as aulas: R$ 169,90. Quer conhecer a academia?' },
    { organizationId, title: 'Horários', body: 'Segunda a sexta, das 6h às 22h. Sábado, das 8h às 14h.' },
    { organizationId, title: 'Aula experimental', body: 'A primeira aula é por nossa conta! Qual dia fica melhor para você?' },
  ] });

  // --- Pix no app: uma mensalidade com "já paguei" e uma cobrança para a aluna da demonstração ver ------------------
  const late = people.filter((p) => p.fate === 'overdue' && p.id !== overdue.id);
  await prisma.charge.updateMany({ where: { organizationId, memberId: late[0]!.id, status: 'OPEN' }, data: { pixNoticeAt: hoursAgo(2) } });
  await prisma.charge.create({ data: { organizationId, unitId, memberId: star.id, kind: 'OTHER', description: 'Camiseta da academia', amountCents: 5_990, dueDate: col(addDays(today, 4)), createdAt: hoursAgo(20) } });

  // --- Contrato: quase todos já aceitaram; a aluna da demonstração ainda não ----------------------------------------
  const contractBody = DEFAULT_CONTRACT_BODY
    .replace(/\[Descreva[^\]]*\]/, 'O pedido vale a partir do próximo vencimento.')
    .replace(/\[Acrescente[^\]]*\]/, 'Crianças só entram acompanhadas de um responsável.');
  await prisma.contractTemplate.create({ data: { organizationId, name: DEFAULT_CONTRACT_TITLE, slug: 'contrato-de-adesao', version: 1, bodyMarkdown: contractBody, isDefault: true, isActive: true, createdAt: at(addMonths(today, -14), 10) } });
  // CPF de exemplo, conhecido de documentação; os demais têm dígito verificador errado de propósito: não são de ninguém
  await prisma.member.update({ where: { id: star.id }, data: { documentNumber: '52998224725' } });
  const contracts = new ContractsService(prisma as never, { resolve: async () => ({ requireSignedContract: false, minorAgeYears: 18 }) } as never, { record: async () => undefined } as never);
  let cpfCount = 0;
  const fakeCpf = () => { let cpf: string; do cpf = `000${10_010_000 + (cpfCount += 37)}`; while (isValidCpf(cpf)); return cpf; };
  for (const p of people.filter((x) => x.live && x.plan && x !== star && chance(0.84))) {
    if (chance(0.15)) await contracts.registerPaper(organizationId, { userId: desk } as never, p.id, { signedByName: p.name }, {});
    else await contracts.sign(organizationId, p.id, { hash: (await contracts.forMember(organizationId, p.id)).pending!.hash, accepted: true, document: fakeCpf() }, {});
    const signedAt = at(p.start, 8, 20);
    await prisma.contract.updateMany({ where: { organizationId, memberId: p.id }, data: { signedAt: past(signedAt) ? signedAt : now } });
  }

  // --- Atestado: dois enviados pelo app esperando conferência -------------------------------------------------------
  const sample = await readFile(join(__dirname, 'demo-atestado.jpg'));
  const uploads = resolve(process.env.STORAGE_LOCAL_DIR || './uploads');
  for (const [i, p] of people.filter((x) => x.fate === 'new' && !won.includes(x)).slice(0, 2).entries()) {
    const storageKey = `org/${organizationId}/documents/${randomUUID()}.jpg`;
    await mkdir(dirname(join(uploads, storageKey)), { recursive: true });
    await writeFile(join(uploads, storageKey), sample);
    await prisma.memberDocument.create({ data: { organizationId, memberId: p.id, category: 'MEDICAL_CERTIFICATE', title: 'Atestado médico', fileName: 'atestado.jpg', mimeType: 'image/jpeg', sizeBytes: sample.length,
      checksumSha256: createHash('sha256').update(sample).digest('hex'), storageKey, status: 'PENDING_REVIEW', issuedAt: at(addDays(today, -4 - i), 0), consentAcceptedAt: hoursAgo(4 + i * 21), consentVersion: CERTIFICATE_CONSENT_VERSION, createdAt: hoursAgo(4 + i * 21) } });
  }

  // --- Avisos ligados e quem sumiu: parte voltou depois da mensagem --------------------------------------------------
  const automations: AutomationKey[] = ['WELCOME', 'OVERDUE', 'ABSENT', 'ABSENT_AGAIN'];
  await prisma.waAutomation.createMany({ data: automations.map((key) => ({ organizationId, key, enabled: true, template: automationDefinition(key).template, days: automationDefinition(key).days?.default ?? 0 })) });
  const lastEntry = new Map<string, string>();
  for (const e of entries) { const d = businessDateOf(e.createdAt as Date, TZ); if (d > (lastEntry.get(e.resourceId!) ?? '')) lastEntry.set(e.resourceId!, d); }
  const notice = (key: AutomationKey, p: Person, seen: string, ago: number): Prisma.WaAutomationSendCreateManyInput => {
    const number = phoneOf(p);
    return { organizationId, key, dedupeKey: `${p.id}:${seen}`, phoneKey: number.slice(0, 2) + number.slice(3), personName: p.name, ok: true, createdAt: at(addDays(today, -ago), int(9, 18), int(0, 59)) };
  };
  const steady = people.filter((p) => p.fate === 'ok');
  const gone = steady.filter((p) => { const seen = lastEntry.get(p.id); return seen !== undefined && diffDays(seen, today) >= 12; });
  const sends: Prisma.WaAutomationSendCreateManyInput[] = [];
  for (const p of gone) {
    const seen = lastEntry.get(p.id)!; const away = diffDays(seen, today);
    if (away - 10 <= 28) sends.push(notice('ABSENT', p, seen, away - 10));
    if (away >= 26 && away - 25 <= 28) sends.push(notice('ABSENT_AGAIN', p, seen, away - 25));
  }
  for (const p of steady.filter((x) => !gone.includes(x) && (lastEntry.get(x.id) ?? '') >= addDays(today, -4)).slice(0, 6)) { const ago = int(8, 24); sends.push(notice('ABSENT', p, addDays(today, -ago - 10), ago)); }
  await prisma.waAutomationSend.createMany({ data: sends, skipDuplicates: true });
  const back = steady.find((p) => sends.some((s) => s.personName === p.name && s.key === 'ABSENT') && !gone.includes(p))!;
  await chat(back.name, phoneOf(back), { memberId: back.id }, 0, [['OUT', 8 * 24, `Oi, ${back.name.split(' ')[0]}! Faz 10 dias que você não aparece na Academia Modelo. Está tudo bem? Se precisar ajustar o horário ou o treino, fala com a gente.`, 'ABSENT'],
    ['IN', 8 * 24 - 2, 'Oi! Estava viajando a trabalho. Volto na segunda.'], ['OUT', 8 * 24 - 2.2, 'Que bom! O Rafael já deixou seu treino ajustado para a volta.']]);

  await prisma.teamMessage.createMany({ data: [
    { organizationId, authorUserId: owner, body: 'Bom dia, time! Semana cheia de aluno novo, vamos caprichar na recepção.', createdAt: hoursAgo(28) },
    { organizationId, authorUserId: coach, body: 'Tem três fichas vencendo esta semana, já estou refazendo.', createdAt: hoursAgo(27) },
    { organizationId, authorUserId: desk, body: `${overdue.name.split(' ')[0]} vem acertar a mensalidade hoje à noite.`, createdAt: hoursAgo(2.8) },
  ] });

  console.log(`Demonstração criada: ${members.length} alunos, ${charges.length} cobranças, ${entries.length} entradas, ${workoutSessions.length} treinos, ${bookings.length} reservas.`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}).finally(() => prisma.$disconnect());
