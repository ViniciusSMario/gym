import { DEFAULT_ROLE_PERMISSIONS, LeadBoardSchema, WaAutomationListSchema, WaAutomationPreviewSchema, WaContextSchema, WaConversationListSchema, WaThreadSchema, type PermissionKey } from '@shapeiro/contracts';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDays, businessDateOf } from '../src/common/utils/business-time';
import { AutomationsService } from '../src/modules/whatsapp/automations.service';
import { SimulatedTransport, WaTransport, phoneVariants } from '../src/modules/whatsapp/whatsapp-transport';
import {
  createPhase0TestContext, loginAs, PHASE0_TEST_ALLOWED_ORIGIN, PHASE0_TEST_PASSWORD, type Phase0TestContext, removeOperationalData, teardownPhase0TestContext,
} from './helpers/phase0-test-harness';

const DAY = 86_400_000;
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const col = (date: string) => new Date(`${date}T00:00:00.000Z`);

/** Próxima quarta às 10h de Brasília: dentro do horário de aviso, seja qual for a hora em que o teste roda. */
function openHour(): Date {
  const d = new Date();
  do d.setUTCDate(d.getUTCDate() + 1); while (d.getUTCDay() !== 3);
  d.setUTCHours(13, 0, 0, 0);
  return d;
}

describe('WhatsApp e contatos (ADR-029)', () => {
  let ctx: Phase0TestContext; let wa: SimulatedTransport; let auto: AutomationsService;
  let owner: string; let reception: string; let trainer: string; let ownerB: string;
  let org: string; let unitId: string;
  const created = { userIds: [] as string[], roleIds: [] as string[] };
  const m: Record<string, string> = {};

  const api = (t: string) => {
    const go = (method: 'get' | 'post' | 'put' | 'patch' | 'delete') => (path: string, body?: object) => {
      const r = request(ctx.httpServer)[method](`/api/v1${path}`).set('Authorization', `Bearer ${t}`).set('Origin', PHASE0_TEST_ALLOWED_ORIGIN);
      return body ? r.send(body) : r;
    };
    return { get: go('get'), post: go('post'), put: go('put'), patch: go('patch'), delete: go('delete') };
  };
  async function userWithRole(organizationId: string, code: string, permissions: readonly PermissionKey[]) {
    const role = await ctx.prisma.role.create({ data: { organizationId, code: `${code}_${ctx.fixtures.runId}`.toUpperCase(), name: code, isSystem: false } });
    const perms = await ctx.prisma.permission.findMany({ where: { key: { in: [...permissions] } } });
    await ctx.prisma.rolePermission.createMany({ data: perms.map((p) => ({ organizationId, roleId: role.id, permissionId: p.id })) });
    const email = `${code.toLowerCase()}.${ctx.fixtures.runId}@wa.test`;
    const user = await ctx.prisma.user.create({ data: { organizationId, roleId: role.id, email, passwordHash: await ctx.passwordService.hash(PHASE0_TEST_PASSWORD), fullName: `Pessoa ${code}`, status: 'ACTIVE', allUnitsAccess: true } });
    created.userIds.push(user.id); created.roleIds.push(role.id);
    return (await loginAs(ctx.httpServer, { email, password: PHASE0_TEST_PASSWORD })).accessToken;
  }
  const member = async (key: string, name: string, phone: string | null, extra: object = {}) => {
    m[key] = (await ctx.prisma.member.create({ data: { organizationId: org, fullName: name, phone, primaryUnitId: unitId, ...extra } })).id; return m[key]!;
  };
  const plan = (memberId: string, at: Date, extra: object = {}) => ctx.prisma.subscription.create({ data: {
    organizationId: org, unitId, memberId, planId: m.plan!, status: 'ACTIVE', priceCents: 10000, finalPriceCents: 10000,
    startsAt: new Date(at.getTime() - 60 * DAY), currentPeriodStart: new Date(at.getTime() - 10 * DAY), currentPeriodEnd: new Date(at.getTime() + 20 * DAY), createdAt: new Date(at.getTime() - 60 * DAY), ...extra,
  } });
  const charge = (memberId: string, dueDate: string) => ctx.prisma.charge.create({ data: { organizationId: org, unitId, memberId, kind: 'ENROLLMENT_FEE', description: 'Matrícula', amountCents: 12990, dueDate: col(dueDate) } });
  const list = async (t = reception, q = '') => WaConversationListSchema.parse((await api(t).get(`/whatsapp/conversations${q}`).expect(200)).body);

  beforeAll(async () => {
    process.env.WHATSAPP_SIMULADOR = '1';
    ctx = await createPhase0TestContext();
    org = ctx.fixtures.orgA.id; unitId = ctx.fixtures.orgA.unitA1Id;
    wa = ctx.app.get(WaTransport, { strict: false }) as SimulatedTransport; auto = ctx.app.get(AutomationsService);
    expect(wa).toBeInstanceOf(SimulatedTransport);
    owner = await userWithRole(org, 'Dono', DEFAULT_ROLE_PERMISSIONS.OWNER);
    reception = await userWithRole(org, 'Recepcao', DEFAULT_ROLE_PERMISSIONS.RECEPTIONIST);
    trainer = await userWithRole(org, 'Professor', DEFAULT_ROLE_PERMISSIONS.INSTRUCTOR);
    ownerB = await userWithRole(ctx.fixtures.orgB.id, 'DonoB', DEFAULT_ROLE_PERMISSIONS.OWNER);
    m.plan = (await ctx.prisma.plan.create({ data: { organizationId: org, name: 'Mensal', slug: `w-${ctx.fixtures.runId}`, billingCycle: 'MONTHLY', priceCents: 10000 } })).id;
    await member('ana', 'Ana Souza', '(38) 99911-2233');
  });
  afterAll(async () => {
    if (!ctx) return;
    const orgIds = [ctx.fixtures.orgA.id, ctx.fixtures.orgB.id];
    await removeOperationalData(ctx.prisma, orgIds);
    await ctx.prisma.auditLog.deleteMany({ where: { organizationId: { in: orgIds } } });
    await ctx.prisma.refreshToken.deleteMany({ where: { userId: { in: created.userIds } } });
    await ctx.prisma.user.deleteMany({ where: { id: { in: created.userIds } } });
    await ctx.prisma.rolePermission.deleteMany({ where: { roleId: { in: created.roleIds } } });
    await ctx.prisma.role.deleteMany({ where: { id: { in: created.roleIds } } });
    await teardownPhase0TestContext(ctx);
  });

  it('ZAP-01: só o dono liga o número; professor não vê conversa; recepção vê', async () => {
    await api(reception).post('/whatsapp/connect').expect(403);
    expect((await api(owner).post('/whatsapp/connect').expect(200)).body).toMatchObject({ state: 'connected', simulated: true });
    await api(trainer).get('/whatsapp/conversations').expect(403);
    await api(trainer).get('/leads').expect(403);
    expect((await list()).items).toEqual([]);
    expect(phoneVariants('(38) 99911-2233')).toEqual(['5538999112233', '553899112233']);
    expect(phoneVariants('38 3221-4455')).toEqual(['553832214455']);
  });

  it('ZAP-02: mensagem de aluno acha a ficha mesmo sem o nono dígito; número novo vira interessado', async () => {
    await wa.receive(org, '553899112233', 'Oi, qual o horário de sábado?', 'Aninha');
    await Promise.all([1, 2, 3].map((i) => wa.receive(org, '5538988887777', `Quanto custa? ${i}`, 'Bia')));
    const { items, counts } = await list();
    expect(counts).toEqual({ open: 2, unread: 2, mine: 0 });
    expect(items.find((c) => c.memberId === m.ana)).toMatchObject({ name: 'Ana Souza', unread: 1, accessStatus: 'NO_PLAN', leadId: null });
    expect(items.find((c) => c.name === 'Bia')).toMatchObject({ unread: 3, leadStage: 'NEW', memberId: null });
    expect(await ctx.prisma.lead.count({ where: { organizationId: org } })).toBe(1);
    expect((await api(reception).get('/whatsapp/unread').expect(200)).body).toEqual({ unread: 2 });
  });

  it('ZAP-03: responder assume a conversa, move o funil e marca entregue; anotação não sai; falha fica visível', async () => {
    const bia = (await list()).items.find((c) => c.name === 'Bia')!;
    const sent = await api(reception).post(`/whatsapp/conversations/${bia.id}/messages`, { body: 'Oi, Bia! R$ 100 por mês.' }).expect(201);
    expect(sent.body).toMatchObject({ direction: 'OUT', status: 'SENT', author: 'Pessoa Recepcao' });
    await api(reception).post(`/whatsapp/conversations/${bia.id}/messages`, { body: 'Ela treina em outra academia', note: true }).expect(201);
    expect(wa.outbox.map((o) => o.text)).toEqual(['Oi, Bia! R$ 100 por mês.']);
    await new Promise((d) => setTimeout(d, 1_000));
    const t = WaThreadSchema.parse((await api(reception).get(`/whatsapp/conversations/${bia.id}`).expect(200)).body);
    expect(t.messages.map((x) => x.direction)).toEqual(['IN', 'IN', 'IN', 'OUT', 'NOTE']);
    expect(t.messages[3]!.status).toBe('DELIVERED');
    expect(t.conversation).toMatchObject({ unread: 0, leadStage: 'TALKING', assigned: { name: 'Pessoa Recepcao' } });
    expect((await list(reception, '?filter=mine')).items).toHaveLength(1);
    const noWa = await member('semzap', 'Sem Zap', '38 99999-0000');
    const c = await api(reception).post('/whatsapp/conversations', { memberId: noWa }).expect(200);
    expect((await api(reception).post(`/whatsapp/conversations/${c.body.id}/messages`, { body: 'Oi' }).expect(201)).body)
      .toMatchObject({ status: 'FAILED', error: 'Este número não tem WhatsApp.' });
    await api(reception).post(`/whatsapp/conversations/${bia.id}/messages`, { body: '   ' }).expect(400);
  });

  it('ZAP-04: comprovante recebido abre por link assinado; arquivo falso é recusado no envio', async () => {
    await wa.receive(org, '5538999112233', '', null, { kind: 'image', mime: 'image/png', name: null, size: PNG.length, download: async () => PNG });
    const ana = (await list()).items.find((c) => c.memberId === m.ana)!;
    expect(ana.lastPreview).toBe('Foto');
    const t = WaThreadSchema.parse((await api(reception).get(`/whatsapp/conversations/${ana.id}`).expect(200)).body);
    const path = t.messages.at(-1)!.media!.path!;
    const ok = await request(ctx.httpServer).get(path.startsWith('/api') ? path : `/api/v1${path}`).expect(200);
    expect(ok.headers['content-type']).toBe('image/png');
    await request(ctx.httpServer).get((path.startsWith('/api') ? path : `/api/v1${path}`).replace(/sig=.{6}/, 'sig=AAAAAA')).expect(404);
    const up = (type: string, data: Buffer) => request(ctx.httpServer).post(`/api/v1/whatsapp/conversations/${ana.id}/media?name=foto.png&caption=Oi`)
      .set('Authorization', `Bearer ${reception}`).set('Origin', PHASE0_TEST_ALLOWED_ORIGIN).set('Content-Type', type).send(data);
    await up('image/png', PNG).expect(201);
    expect(wa.outbox.at(-1)).toMatchObject({ text: 'Oi', media: 'foto.png' });
    await up('application/pdf', Buffer.from('<script>alert(1)</script>')).expect(400);
    await up('text/html', Buffer.from('<b>oi</b>')).expect(400);
  });

  it('ZAP-05: painel da conversa mostra plano e cobrança; encerrada volta quando o aluno escreve; busca acha encerrada', async () => {
    await plan(m.ana!, new Date());
    await charge(m.ana!, addDays(businessDateOf(new Date(), 'America/Sao_Paulo'), 4));
    const ana = (await list()).items.find((c) => c.memberId === m.ana)!;
    const c = WaContextSchema.parse((await api(reception).get(`/whatsapp/conversations/${ana.id}/context`).expect(200)).body);
    expect(c.member).toMatchObject({ planName: 'Mensal', status: 'ACTIVE', openCharges: [{ amountCents: 12990 }] });
    await api(reception).patch(`/whatsapp/conversations/${ana.id}`, { done: true }).expect(200);
    expect((await list()).items.some((x) => x.id === ana.id)).toBe(false);
    expect((await list(reception, '?q=souza')).items.map((x) => x.id)).toEqual([ana.id]);
    await wa.receive(org, '5538999112233', 'Obrigada!', null);
    expect((await list()).items.find((x) => x.id === ana.id)).toMatchObject({ done: false, unread: 1 });
  });

  it('ZAP-06: funil — aula move o cartão, perda pede motivo, plano vendido fecha sozinho e ninguém marca venda na mão', async () => {
    const lead = (await api(reception).post('/leads', { name: 'Caio Prado', phone: '38 97777-1111', source: 'INSTAGRAM' }).expect(201)).body as { id: string };
    await api(reception).post('/leads', { name: 'Caio de novo', phone: '(38) 7777-1111' }).expect(409);
    await api(reception).patch(`/leads/${lead.id}`, { stage: 'WON' }).expect(400);
    await api(reception).patch(`/leads/${lead.id}`, { stage: 'LOST' }).expect(400);
    expect((await api(reception).patch(`/leads/${lead.id}`, { trialAt: new Date(Date.now() + DAY).toISOString() }).expect(200)).body.stage).toBe('TRIAL');
    const caio = await member('caio', 'Caio Prado', '38977771111');
    await plan(caio, new Date(), { createdAt: new Date() });
    const board = LeadBoardSchema.parse((await api(reception).get('/leads').expect(200)).body);
    expect(board.items.find((l) => l.id === lead.id)).toMatchObject({ stage: 'WON', memberId: caio });
    expect(board.month.won).toBe(1);
    await api(reception).patch(`/leads/${lead.id}`, { stage: 'TALKING' }).expect(409);
  });

  it('ZAP-07: avisos nascem desligados; texto errado é recusado; a prévia não manda nada', async () => {
    const before = wa.outbox.length;
    const all = WaAutomationListSchema.parse((await api(reception).get('/whatsapp/automations').expect(200)).body);
    expect(all.items.every((a) => !a.enabled)).toBe(true);
    await api(reception).put('/whatsapp/automations/DUE_SOON', { enabled: true }).expect(403);
    await api(owner).put('/whatsapp/automations/DUE_SOON', { template: 'Oi {nome}, pague {valr}' }).expect(400);
    await api(owner).put('/whatsapp/automations/DUE_SOON', { days: 40 }).expect(400);
    const p = WaAutomationPreviewSchema.parse((await api(owner).post('/whatsapp/automations/DUE_SOON/preview', { days: 5 }).expect(200)).body);
    expect(p).toMatchObject({ total: 1, items: [{ name: 'Ana Souza' }] });
    expect(p.items[0]!.text).toContain('R$ 129,90');
    expect(wa.outbox.length).toBe(before);
    expect(await auto.sendNext(org, openHour())).toBe('idle');
  });

  it('ZAP-08: cobrança — manda uma vez, com PARAR no primeiro; quem pagou não recebe; fora do horário não sai; PARAR é respeitado', async () => {
    const now = openHour();
    const today = businessDateOf(now, 'America/Sao_Paulo');
    await ctx.prisma.charge.deleteMany({ where: { organizationId: org } });
    const due = await charge(m.ana!, addDays(today, -2));
    const paid = await member('pago', 'Paga Certo', '38966661111');
    await ctx.prisma.charge.update({ where: { id: (await charge(paid, addDays(today, -2))).id }, data: { status: 'PAID', paidAt: new Date() } });
    const old = await member('velho', 'Divida Velha', '38955551111');
    await charge(old, addDays(today, -40));
    await api(owner).put('/whatsapp/automations/OVERDUE', { enabled: true }).expect(200);
    const before = wa.outbox.length;
    expect(await auto.sendNext(org, new Date(now.getTime() + 11 * 3_600_000))).toBe('closed');
    const sunday = new Date(now.getTime() + 4 * DAY);
    expect(await auto.sendNext(org, sunday)).toBe('closed');
    expect(await auto.sendNext(org, now)).toBe('sent');
    expect(await auto.sendNext(org, now)).toBe('idle');
    expect(wa.outbox.slice(before)).toHaveLength(1);
    expect(wa.outbox.at(-1)!.text).toMatch(/^Oi, Ana! .*R\$ 129,90[\s\S]*responda PARAR\.$/);
    expect(await ctx.prisma.waAutomationSend.findFirst({ where: { dedupeKey: due.id } })).toMatchObject({ ok: true });
    await wa.receive(org, '5538999112233', 'Parar.', null);
    await ctx.prisma.waAutomationSend.deleteMany({ where: { organizationId: org } });
    expect(await auto.sendNext(org, now)).toBe('idle');
    expect((await list()).items.find((x) => x.memberId === m.ana)!.optedOut).toBe(true);
  });

  it('ZAP-09: menor vai para o responsável; irmãos no mesmo número recebem um por dia; caiu a conexão, tenta depois', async () => {
    const now = openHour();
    const today = businessDateOf(now, 'America/Sao_Paulo');
    const birthDate = col(`${Number(today.slice(0, 4)) - 10}${today.slice(4)}`);
    for (const [k, name] of [['kid1', 'Lia Moura'], ['kid2', 'Leo Moura']] as const) {
      await plan(await member(k, name, '38911110001', { birthDate, legalGuardianName: 'Mãe', legalGuardianPhone: '38944442222' }), now);
    }
    await api(owner).put('/whatsapp/automations/OVERDUE', { enabled: false }).expect(200);
    await api(owner).put('/whatsapp/automations/BIRTHDAY', { enabled: true }).expect(200);
    const before = wa.outbox.length;
    await wa.disconnect(org);
    expect(await auto.sendNext(org, now)).toBe('failed');
    expect(await ctx.prisma.waAutomationSend.count({ where: { organizationId: org, key: 'BIRTHDAY' } })).toBe(0);
    await wa.connect(org);
    expect(await auto.sendNext(org, now)).toBe('sent');
    expect(wa.outbox.slice(before)).toMatchObject([{ phone: '5538944442222' }]);
    expect(await auto.sendNext(org, now)).toBe('idle');
  });

  it('ZAP-10: sumido — só quem está em dia e parou de vir há N dias; quem treinou ontem não', async () => {
    const now = openHour();
    const gone = await member('sumiu', 'Sumida Alves', '38933331111'); await plan(gone, now);
    const here = await member('veio', 'Presente Neto', '38922221111'); await plan(here, now);
    const visit = (memberId: string, days: number) => ctx.prisma.auditLog.create({ data: { organizationId: org, action: 'access.check_in', resourceType: 'member', resourceId: memberId, createdAt: new Date(now.getTime() - days * DAY) } });
    await visit(gone, 11); await visit(here, 1);
    await api(owner).put('/whatsapp/automations/BIRTHDAY', { enabled: false }).expect(200);
    await api(owner).put('/whatsapp/automations/ABSENT', { enabled: true, template: 'Oi, {nome}! Faz {dias} dias.' }).expect(200);
    const before = wa.outbox.length;
    expect(await auto.sendNext(org, now)).toBe('sent');
    expect(wa.outbox.slice(before)[0]).toMatchObject({ phone: '5538933331111' });
    expect(wa.outbox.at(-1)!.text).toContain('Oi, Sumida! Faz 11 dias.');
    expect(await auto.sendNext(org, now)).toBe('idle');
  });

  it('ZAP-10b: quem já estava sumido entra na fila, do mais recente ao mais antigo; devedor e quem passou de 90 dias não', async () => {
    const now = openHour();
    const visit = (memberId: string, days: number) => ctx.prisma.auditLog.create({ data: { organizationId: org, action: 'access.check_in', resourceType: 'member', resourceId: memberId, createdAt: new Date(now.getTime() - days * DAY) } });
    const far = await member('sumiu40', 'Quarenta Dias', '38911112240'); await plan(far, now); await visit(far, 40);
    const near = await member('sumiu20', 'Vinte Dias', '38911112220'); await plan(near, now); await visit(near, 20);
    const lost = await member('sumiu120', 'Cento Vinte', '38911112120'); await plan(lost, now); await visit(lost, 120);
    const owes = await member('sumiudeve', 'Sumida Devendo', '38911112230'); const debt = await plan(owes, now); await visit(owes, 30);
    const dueOn = addDays(businessDateOf(now, 'America/Sao_Paulo'), -60);
    await ctx.prisma.charge.update({ where: { id: (await charge(owes, dueOn)).id }, data: { kind: 'MEMBERSHIP', subscriptionId: debt.id, periodStart: col(dueOn), periodEnd: col(addDays(dueOn, 30)) } });
    const p = WaAutomationPreviewSchema.parse((await api(owner).post('/whatsapp/automations/ABSENT/preview', {}).expect(200)).body);
    expect(p.items.map((x) => x.name)).toEqual(['Vinte Dias', 'Quarenta Dias']);
    const before = wa.outbox.length;
    expect(await auto.sendNext(org, now)).toBe('sent');
    expect(await auto.sendNext(org, now)).toBe('sent');
    expect(await auto.sendNext(org, now)).toBe('idle');
    expect(wa.outbox.slice(before).map((x) => x.phone)).toEqual(['5538911112220', '5538911112240']);
  });

  it('ZAP-10c: segunda tentativa só 7 dias depois da primeira e para quem não voltou; quem voltou entra na conta', async () => {
    const now = openHour();
    await api(owner).put('/whatsapp/automations/ABSENT_AGAIN', { enabled: true, days: 15, template: 'De novo, {nome}: {dias} dias.' }).expect(200);
    expect(await auto.sendNext(org, now)).toBe('idle');
    await ctx.prisma.waAutomationSend.updateMany({ where: { organizationId: org, key: 'ABSENT' }, data: { createdAt: new Date(now.getTime() - 8 * DAY) } });
    // Voltou depois do aviso: não recebe a segunda e conta como retorno
    await ctx.prisma.auditLog.create({ data: { organizationId: org, action: 'access.check_in', resourceType: 'member', resourceId: m.sumiu40!, createdAt: new Date(now.getTime() - 2 * DAY) } });
    const before = wa.outbox.length;
    expect(await auto.sendNext(org, now)).toBe('sent');
    expect(await auto.sendNext(org, now)).toBe('idle');
    expect(wa.outbox.slice(before)).toMatchObject([{ phone: '5538911112220' }]);
    expect(wa.outbox.at(-1)!.text).toContain('De novo, Vinte: 20 dias.');
    const saved = WaAutomationListSchema.parse((await api(owner).get('/whatsapp/automations').expect(200)).body).items;
    expect(saved.find((x) => x.key === 'ABSENT')!.returnedLast30Days).toBe(1);
    expect(saved.find((x) => x.key === 'ABSENT_AGAIN')!.returnedLast30Days).toBe(0);
    expect(saved.find((x) => x.key === 'BIRTHDAY')!.returnedLast30Days).toBeNull();
  });

  it('ZAP-10d: no máximo 15 por dia; sem presença registrada na academia, ninguém é dado como sumido', async () => {
    const now = openHour();
    const late = await member('sumiu50', 'Cinquenta Dias', '38911112250'); await plan(late, now);
    await ctx.prisma.auditLog.create({ data: { organizationId: org, action: 'access.check_in', resourceType: 'member', resourceId: late, createdAt: new Date(now.getTime() - 50 * DAY) } });
    await ctx.prisma.waAutomationSend.createMany({ data: Array.from({ length: 15 }, (_, i) => ({ organizationId: org, key: 'ABSENT', dedupeKey: `cheio-${i}`, phoneKey: `000000${i}`, personName: 'Outro', ok: true, createdAt: now })) });
    expect(await auto.sendNext(org, now)).toBe('idle');
    await ctx.prisma.waAutomationSend.deleteMany({ where: { organizationId: org, dedupeKey: { startsWith: 'cheio-' } } });
    const total = async () => WaAutomationPreviewSchema.parse((await api(owner).post('/whatsapp/automations/ABSENT/preview', {}).expect(200)).body).total;
    expect(await total()).toBe(1);
    await ctx.prisma.auditLog.updateMany({ where: { organizationId: org, action: 'access.check_in', createdAt: { gte: new Date(Date.now() - 5 * DAY) } }, data: { createdAt: new Date(Date.now() - 6 * DAY) } });
    expect(await total()).toBe(0);
  });

  it('ZAP-11: outra academia não vê nada e módulo desligado fecha tudo', async () => {
    const id = (await list()).items[0]!.id;
    expect((await list(ownerB)).items).toEqual([]);
    await api(ownerB).get(`/whatsapp/conversations/${id}`).expect(404);
    await api(ownerB).post(`/whatsapp/conversations/${id}/messages`, { body: 'oi' }).expect(404);
    await api(ownerB).post('/whatsapp/conversations', { memberId: m.ana }).expect(404);
    await ctx.prisma.organizationModule.updateMany({ where: { organizationId: org, moduleKey: 'crm' }, data: { enabled: false } });
    const before = await ctx.prisma.waMessage.count({ where: { organizationId: org } });
    await wa.receive(org, '5538900000001', 'oi', null);
    expect(await ctx.prisma.waMessage.count({ where: { organizationId: org } })).toBe(before);
    await api(reception).get('/whatsapp/conversations').expect(403);
  });
});
