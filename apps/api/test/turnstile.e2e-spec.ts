import { AccessDeviceListSchema, BridgeDecisionSchema, BridgePeopleSchema, DEFAULT_ROLE_PERMISSIONS, PAIRING_PREFIX, TurnstileEventListSchema, type PermissionKey } from '@shapeiro/contracts';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CheckinCodeService } from '../src/modules/member-app/checkin-code.service';
import { TurnstileBridgeService } from '../src/modules/turnstile/turnstile-bridge.service';
import {
  createPhase0TestContext, loginAs, PHASE0_TEST_ALLOWED_ORIGIN, PHASE0_TEST_PASSWORD, type Phase0TestContext, removeOperationalData, teardownPhase0TestContext,
} from './helpers/phase0-test-harness';

const DAY = 86_400_000;

/** Catraca (ADR-028): a ponte de verdade fala com estas rotas; aqui ela é imitada por HTTP. */
describe('Catraca no check-in (ADR-028)', () => {
  let ctx: Phase0TestContext;
  let owner: string; let reception: string; let trainer: string; let ownerB: string;
  let org: string; let unitId: string; let receptionUserId: string;
  let bridge: TurnstileBridgeService; let codes: CheckinCodeService;
  let deviceId: string; let token: string;
  const created = { userIds: [] as string[], roleIds: [] as string[] };
  const m: Record<string, string> = {};
  let n = 0;
  const ext = () => `teste-${(n += 1).toString().padStart(6, '0')}`;

  const api = (t: string) => {
    const go = (method: 'get' | 'post' | 'put' | 'patch' | 'delete') => (path: string, body?: object) => {
      const r = request(ctx.httpServer)[method](`/api/v1${path}`).set('Authorization', `Bearer ${t}`).set('Origin', PHASE0_TEST_ALLOWED_ORIGIN);
      return body ? r.send(body) : r;
    };
    return { get: go('get'), post: go('post'), put: go('put'), patch: go('patch'), delete: go('delete') };
  };
  const ponte = (t = token) => ({
    get: (path: string) => request(ctx.httpServer).get(`/api/v1/turnstile-bridge${path}`).set('x-catraca-token', t),
    post: (path: string, body: object = {}) => request(ctx.httpServer).post(`/api/v1/turnstile-bridge${path}`).set('x-catraca-token', t).send(body),
  });
  const tokenOf = (code: string) => (JSON.parse(Buffer.from(code.slice(PAIRING_PREFIX.length), 'base64url').toString()) as { u: string; t: string });

  async function userWithRole(organizationId: string, code: string, permissions: readonly PermissionKey[]) {
    const role = await ctx.prisma.role.create({ data: { organizationId, code: `${code}_${ctx.fixtures.runId}`.toUpperCase(), name: code, isSystem: false } });
    const perms = await ctx.prisma.permission.findMany({ where: { key: { in: [...permissions] } } });
    await ctx.prisma.rolePermission.createMany({ data: perms.map((p) => ({ organizationId, roleId: role.id, permissionId: p.id })) });
    const email = `${code.toLowerCase()}.${ctx.fixtures.runId}@catraca.test`;
    const user = await ctx.prisma.user.create({ data: { organizationId, roleId: role.id, email, passwordHash: await ctx.passwordService.hash(PHASE0_TEST_PASSWORD), fullName: `Pessoa ${code}`, status: 'ACTIVE', allUnitsAccess: true } });
    created.userIds.push(user.id); created.roleIds.push(role.id);
    return { id: user.id, token: (await loginAs(ctx.httpServer, { email, password: PHASE0_TEST_PASSWORD })).accessToken };
  }
  /** Aluno com plano que vence daqui a `days` dias (negativo = já venceu). Nulo = sem plano. */
  async function member(key: string, name: string, days: number | null, phone = `3899${String(1000000 + (n += 1)).slice(-7)}`) {
    const row = await ctx.prisma.member.create({ data: { organizationId: org, fullName: name, phone, primaryUnitId: unitId } });
    m[key] = row.id;
    if (days !== null) {
      await ctx.prisma.subscription.create({ data: {
        organizationId: org, unitId, memberId: row.id, planId: m.plan!, status: 'ACTIVE', priceCents: 10000, finalPriceCents: 10000,
        startsAt: new Date(Date.now() - 40 * DAY), currentPeriodStart: new Date(Date.now() - 30 * DAY), currentPeriodEnd: new Date(Date.now() + days * DAY),
      } });
    }
    return row.id;
  }
  const checkIns = (memberId: string) => ctx.prisma.auditLog.count({ where: { organizationId: org, resourceId: memberId, action: 'access.check_in' } });

  beforeAll(async () => {
    process.env.WHATSAPP_SIMULADOR = '1';
    ctx = await createPhase0TestContext();
    org = ctx.fixtures.orgA.id; unitId = ctx.fixtures.orgA.unitA1Id;
    bridge = ctx.app.get(TurnstileBridgeService); codes = ctx.app.get(CheckinCodeService, { strict: false });
    owner = (await userWithRole(org, 'Dono', DEFAULT_ROLE_PERMISSIONS.OWNER)).token;
    const r = await userWithRole(org, 'Recepcao', DEFAULT_ROLE_PERMISSIONS.RECEPTIONIST);
    reception = r.token; receptionUserId = r.id;
    trainer = (await userWithRole(org, 'Professor', DEFAULT_ROLE_PERMISSIONS.INSTRUCTOR)).token;
    ownerB = (await userWithRole(ctx.fixtures.orgB.id, 'DonoB', DEFAULT_ROLE_PERMISSIONS.OWNER)).token;
    m.plan = (await ctx.prisma.plan.create({ data: { organizationId: org, name: 'Mensal', slug: `m-${ctx.fixtures.runId}`, billingCycle: 'MONTHLY', priceCents: 10000 } })).id;
    await member('ana', 'Ana Souza', 20);
    await member('beto', 'Beto Lima', -60);
    await member('caio', 'Caio Dias', -2);
    await member('duda', 'Duda Reis', 10);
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

  it('CAT-01: só o dono cadastra; o código de ligação aparece uma vez e só o hash fica no banco', async () => {
    await api(reception).post('/turnstiles', { name: 'Entrada', kind: 'SIMULATOR' }).expect(403);
    const res = await api(owner).post('/turnstiles', { name: 'Entrada', kind: 'SIMULATOR' }).expect(201);
    deviceId = res.body.device.id;
    const pairing = tokenOf(res.body.pairingCode);
    token = pairing.t;
    expect(pairing.u).toMatch(/^http:\/\/.+\/api\/v1$/);
    const row = await ctx.prisma.accessDevice.findUniqueOrThrow({ where: { id: deviceId } });
    expect(JSON.stringify(row)).not.toContain(token);
    const list = AccessDeviceListSchema.parse((await api(reception).get('/turnstiles').expect(200)).body);
    expect(list.items).toHaveLength(1);
    expect(list.items[0]).toMatchObject({ neverConnected: true, bridgeOnline: false });
    expect(JSON.stringify(list)).not.toContain(row.tokenHash);
    await api(trainer).post('/turnstiles', { name: 'Outra', kind: 'SIMULATOR' }).expect(403);
  });

  it('CAT-02: a ponte só entra com o código certo e não alcança as rotas da equipe', async () => {
    await ponte('x'.repeat(43)).post('/hello', { version: '1' }).expect(401);
    await request(ctx.httpServer).post('/api/v1/turnstile-bridge/hello').send({ version: '1' }).expect(401);
    await api(token).get('/members').expect(401);
    const hi = await ponte().post('/hello', { version: '1.0.0', deviceOnline: true, deviceInfo: 'Simulador' }).expect(200);
    expect(hi.body).toMatchObject({ id: deviceId, academy: 'Shapeiro A', enabled: true });
    expect((await api(reception).get('/turnstiles').expect(200)).body.items[0]).toMatchObject({ bridgeOnline: true, deviceOnline: true });
  });

  it('CAT-03: QR do app — em dia entra uma vez, o mesmo QR não passa de novo e o check-in só conta quando gira', async () => {
    const qr = codes.issue(org, m.ana!).code;
    const id = ext();
    const ok = BridgeDecisionSchema.parse((await ponte().post('/entry', { externalId: id, method: 'QR', qr }).expect(200)).body);
    expect(ok).toMatchObject({ allowed: true, message: 'Bom treino, Ana!' });
    expect(await checkIns(m.ana!)).toBe(0);
    // A ponte reenviou por falha de rede: mesma resposta, sem outra linha
    expect((await ponte().post('/entry', { externalId: id, method: 'QR', qr }).expect(200)).body.allowed).toBe(true);
    expect((await ponte().post('/entry', { externalId: ext(), method: 'QR', qr }).expect(200)).body).toMatchObject({ allowed: false, message: 'Este QR já foi usado.' });
    await ponte().post('/turn', { externalId: id, passed: true }).expect(204);
    await ponte().post('/turn', { externalId: id, passed: true }).expect(204);
    expect(await checkIns(m.ana!)).toBe(1);
    // QR de outra academia não vale aqui
    expect((await ponte().post('/entry', { externalId: ext(), method: 'QR', qr: codes.issue(ctx.fixtures.orgB.id, m.ana!).code }).expect(200)).body.allowed).toBe(false);
  });

  it('CAT-04: vencido é barrado sem expor dívida; na tolerância entra com aviso; desistiu não conta', async () => {
    const no = await ponte().post('/entry', { externalId: ext(), method: 'QR', qr: codes.issue(org, m.beto!).code }).expect(200);
    expect(no.body).toMatchObject({ allowed: false, message: 'Fale com a recepção' });
    const id = ext();
    const grace = await ponte().post('/entry', { externalId: id, method: 'QR', qr: codes.issue(org, m.caio!).code }).expect(200);
    expect(grace.body).toMatchObject({ allowed: true, attention: true, message: 'Caio, passe na recepção' });
    await ponte().post('/turn', { externalId: id, passed: false }).expect(204);
    await bridge.settle(new Date(Date.now() + 60_000));
    expect(await checkIns(m.caio!)).toBe(0);
    const feed = TurnstileEventListSchema.parse((await api(reception).get('/turnstiles/events').expect(200)).body);
    expect(feed.items.find((e) => e.memberId === m.beto)).toMatchObject({ allowed: false, name: 'Beto Lima' });
    expect(feed.items.find((e) => e.memberId === m.caio)).toMatchObject({ passed: false });
  });

  it('CAT-05: cartão — cadastro sem zero à esquerda, sem repetir dono; sem aviso de giro conta após 30 s; volta rápida não conta 2x', async () => {
    const set = await api(reception).put(`/turnstiles/people/member/${m.duda}/card`, { cardNumber: '0004455667' }).expect(200);
    expect(set.body).toMatchObject({ cardNumber: '4455667', number: 100001 });
    await api(reception).put(`/turnstiles/people/member/${m.ana}/card`, { cardNumber: '4455667' }).expect(409);
    await api(reception).put(`/turnstiles/people/member/${m.duda}/card`, { cardNumber: 'abc' }).expect(400);
    expect((await ponte().post('/entry', { externalId: ext(), method: 'CARD', card: '0004455667' }).expect(200)).body).toMatchObject({ allowed: true, number: 100001 });
    await bridge.settle();
    expect(await checkIns(m.duda!)).toBe(0);
    await bridge.settle(new Date(Date.now() + 31_000));
    expect(await checkIns(m.duda!)).toBe(1);
    const again = ext();
    expect((await ponte().post('/entry', { externalId: again, method: 'CARD', card: '4455667' }).expect(200)).body.allowed).toBe(true);
    await ponte().post('/turn', { externalId: again, passed: true }).expect(204);
    expect(await checkIns(m.duda!)).toBe(1);
    expect((await ponte().post('/entry', { externalId: ext(), method: 'CARD', card: '999888777' }).expect(200)).body).toMatchObject({ allowed: false, message: 'Cadastro não encontrado' });
  });

  it('CAT-06: equipe entra sem plano e não vira check-in; só o dono cadastra; desativou, barrou', async () => {
    await api(reception).put(`/turnstiles/people/user/${receptionUserId}/card`, { cardNumber: '777111' }).expect(403);
    await api(owner).put(`/turnstiles/people/user/${receptionUserId}/card`, { cardNumber: '777111' }).expect(200);
    expect((await ponte().post('/entry', { externalId: ext(), method: 'CARD', card: '777111' }).expect(200)).body).toMatchObject({ allowed: true, message: 'Olá, Pessoa!' });
    expect(await checkIns(receptionUserId)).toBe(0);
    await ctx.prisma.user.update({ where: { id: receptionUserId }, data: { status: 'INACTIVE' } });
    expect((await ponte().post('/entry', { externalId: ext(), method: 'CARD', card: '777111' }).expect(200)).body.allowed).toBe(false);
    await ctx.prisma.user.update({ where: { id: receptionUserId }, data: { status: 'ACTIVE' } });
  });

  it('CAT-07: cadastro do rosto — exige autorização, um por vez, e o rosto nunca chega ao servidor', async () => {
    await api(reception).post(`/turnstiles/people/member/${m.ana}/enroll`, { deviceId, type: 'face' }).expect(400);
    const cmd = await api(reception).post(`/turnstiles/people/member/${m.ana}/enroll`, { deviceId, type: 'face', consent: true }).expect(201);
    await api(reception).post(`/turnstiles/people/member/${m.duda}/enroll`, { deviceId, type: 'face', consent: true }).expect(409);
    const next = await ponte().get('/next?wait=0').expect(200);
    expect(next.body).toMatchObject({ id: cmd.body.id, type: 'ENROLL_FACE', payload: { number: 100003, name: 'Ana Souza' } });
    await ponte().get('/next?wait=0').expect(204);
    await ponte().post(`/commands/${cmd.body.id}`, { ok: true }).expect(204);
    expect((await api(reception).get(`/turnstiles/commands/${cmd.body.id}`).expect(200)).body.status).toBe('DONE');
    expect((await api(reception).get(`/turnstiles/people/member/${m.ana}`).expect(200)).body.faceAt).not.toBeNull();
    const fail = await api(reception).post(`/turnstiles/people/member/${m.duda}/enroll`, { deviceId, type: 'card' }).expect(201);
    await ponte().get('/next?wait=0').expect(200);
    await ponte().post(`/commands/${fail.body.id}`, { ok: false, error: 'A pessoa não encostou o cartão.' }).expect(204);
    expect((await api(reception).get(`/turnstiles/commands/${fail.body.id}`).expect(200)).body).toMatchObject({ status: 'FAILED', error: 'A pessoa não encostou o cartão.' });
  });

  it('CAT-08: liberar visitante acorda a ponte na hora, vai para o funil e a ordem velha não abre a catraca', async () => {
    const waiting = ponte().get('/next?wait=10').then((r) => r);
    await new Promise((d) => setTimeout(d, 300));
    const start = Date.now();
    const rel = await api(reception).post(`/turnstiles/${deviceId}/release`, { reason: 'VISITOR', name: 'Visita Silva', phone: '(38) 98888-1234' }).expect(201);
    const got = await waiting;
    expect(got.body).toMatchObject({ id: rel.body.id, type: 'RELEASE', payload: { name: 'Visita Silva' } });
    expect(Date.now() - start).toBeLessThan(2_000);
    await ponte().post(`/commands/${rel.body.id}`, { ok: true }).expect(204);
    expect(await ctx.prisma.lead.findFirst({ where: { organizationId: org, name: 'Visita Silva' } })).toMatchObject({ stage: 'VISITED', source: 'WALK_IN', phone: '5538988881234' });
    // Voltou outro dia: mesmo interessado, não duplica
    await api(reception).post(`/turnstiles/${deviceId}/release`, { reason: 'VISITOR', name: 'Visita Silva', phone: '38 8888-1234' }).expect(201);
    expect(await ctx.prisma.lead.count({ where: { organizationId: org } })).toBe(1);
    await ctx.prisma.accessCommand.updateMany({ where: { deviceId, status: 'PENDING' }, data: { expiresAt: new Date(Date.now() - 1000) } });
    await ponte().get('/next?wait=0').expect(204);
    // Professor faz check-in, mas não mexe no cadastro de ninguém
    await api(trainer).put(`/turnstiles/people/member/${m.duda}/card`, { cardNumber: '55555' }).expect(403);
  });

  it('CAT-09: check-in no balcão abre a catraca; com a ponte fora do ar o check-in vale e a tela avisa', async () => {
    const ok = await api(reception).post('/access/check-in', { memberId: m.duda }).set('x-unit-id', unitId).expect(200);
    expect(ok.body.turnstile).toEqual({ name: 'Entrada', released: true });
    expect((await ponte().get('/next?wait=0').expect(200)).body.type).toBe('RELEASE');
    await ctx.prisma.accessDevice.update({ where: { id: deviceId }, data: { lastSeenAt: new Date(Date.now() - 120_000) } });
    const off = await api(reception).post('/access/check-in', { memberId: m.duda }).set('x-unit-id', unitId).expect(200);
    expect(off.body).toMatchObject({ checkedIn: true, turnstile: { released: false } });
    await api(reception).post(`/turnstiles/${deviceId}/release`, { reason: 'HELP', name: 'Fulano' }).expect(409);
    await ponte().post('/hello', { version: '1.0.0', deviceOnline: true }).expect(200);
  });

  it('CAT-10: lista para funcionar sem internet e a entrada que chega depois guarda a hora real', async () => {
    await api(reception).put(`/turnstiles/people/member/${m.beto}/card`, { cardNumber: '123123' }).expect(200);
    const { people } = BridgePeopleSchema.parse((await ponte().get('/people').expect(200)).body);
    const by = new Map(people.map((p) => [p.name, p]));
    expect(by.get('Duda Reis')).toMatchObject({ allowed: true, card: '4455667' });
    expect(by.get('Beto Lima')).toMatchObject({ allowed: false, message: 'Fale com a recepção' });
    expect(by.get('Pessoa Recepcao')).toMatchObject({ allowed: true, until: null });
    expect(JSON.stringify(people)).not.toMatch(/38\d{8,}|cpf/i);
    const at = new Date(Date.now() - 3 * 3_600_000);
    const before = await checkIns(m.ana!);
    await ponte().post('/entry', { externalId: ext(), method: 'FACE', number: 100003, offline: { at: at.toISOString(), allowed: true, passed: true } }).expect(200);
    expect(await checkIns(m.ana!)).toBe(before + 1);
    expect(await ctx.prisma.auditLog.findFirst({ where: { resourceId: m.ana, action: 'access.check_in' }, orderBy: { createdAt: 'asc' } })).toMatchObject({ createdAt: at });
  });

  it('CAT-11: LGPD — apagar a pedido, quem saiu da equipe e quem está há muito sem plano; a catraca também apaga', async () => {
    await api(reception).delete(`/turnstiles/people/member/${m.ana}`).expect(200).expect((r) => expect(r.body).toMatchObject({ faceAt: null, cardNumber: null }));
    expect((await ponte().get('/next?wait=0').expect(200)).body).toMatchObject({ type: 'FORGET', payload: { number: 100003 }, expiresAt: null });
    await ctx.prisma.user.update({ where: { id: receptionUserId }, data: { status: 'INACTIVE' } });
    expect(await bridge.forgetOldPeople()).toBe(1);
    expect(await ctx.prisma.accessIdentity.findFirst({ where: { userId: receptionUserId } })).toMatchObject({ cardNumber: null });
    await ctx.prisma.user.update({ where: { id: receptionUserId }, data: { status: 'ACTIVE' } });
    expect(await bridge.forgetOldPeople(new Date(Date.now() + 80 * DAY))).toBe(0);
    expect(await bridge.forgetOldPeople(new Date(Date.now() + 150 * DAY))).toBeGreaterThanOrEqual(2);
  });

  it('CAT-12: outra academia não enxerga nem manda; código novo derruba o antigo; apagada para de valer', async () => {
    expect((await api(ownerB).get('/turnstiles').expect(200)).body.items).toEqual([]);
    await api(ownerB).post(`/turnstiles/${deviceId}/release`, { reason: 'HELP', name: 'Invasor' }).expect(404);
    await api(ownerB).post(`/turnstiles/${deviceId}/pairing`).expect(404);
    const old = token;
    token = tokenOf((await api(owner).post(`/turnstiles/${deviceId}/pairing`).expect(201)).body.pairingCode).t;
    await ponte(old).post('/hello', { version: '1' }).expect(401);
    await ponte().post('/hello', { version: '1' }).expect(200);
    await api(owner).patch(`/turnstiles/${deviceId}`, { enabled: false }).expect(200);
    expect((await ponte().post('/entry', { externalId: ext(), method: 'CARD', card: '4455667' }).expect(200)).body.allowed).toBe(false);
    await api(owner).delete(`/turnstiles/${deviceId}`).expect(204);
    await ponte().post('/hello', { version: '1' }).expect(401);
    expect((await api(owner).get('/turnstiles').expect(200)).body.items).toEqual([]);
  });
});
