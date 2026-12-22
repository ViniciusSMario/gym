import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CheckinCodeService } from '../src/modules/member-app/checkin-code.service';
import { TurnstileService } from '../src/modules/turnstile/turnstile.service';
import { ControlIdSimulator } from './helpers/control-id-simulator';
import { createPhase0TestContext, type Phase0TestContext, removeOperationalData, teardownPhase0TestContext } from './helpers/phase0-test-harness';

const DAY = 86_400_000;
const BRIDGE = resolve(__dirname, '../../web/public/catraca/supineiro-catraca.mjs');
const until = async <T>(what: string, check: () => T | Promise<T>, ms = 15_000): Promise<NonNullable<T>> => {
  const end = Date.now() + ms;
  for (;;) { const v = await check(); if (v) return v as NonNullable<T>; if (Date.now() > end) throw new Error(`Não aconteceu: ${what}`); await new Promise((d) => setTimeout(d, 100)); }
};

/** O programa da recepção de verdade, entre a API de verdade e uma catraca Control iD simulada. */
describe('Ponte da catraca, de ponta a ponta (ADR-028)', () => {
  let ctx: Phase0TestContext; let cid: ControlIdSimulator; let proxy: Server; let bridge: ChildProcess; let turnstiles: TurnstileService; let codes: CheckinCodeService;
  let org: string; let unitId: string; let admin: string; let deviceId: string; let localId: string; let port = 0;
  let internet = true;
  const dir = mkdtempSync(join(tmpdir(), 'catraca-'));
  const m: Record<string, string> = {};
  const local = async (path: string, body?: object, headers: Record<string, string> = {}) => {
    const r = await fetch(`http://127.0.0.1:${port}${path}`, body ? { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) } : { headers });
    return { status: r.status, body: await r.json().catch(() => null) as any };
  };
  const checkIns = (id: string) => ctx.prisma.auditLog.count({ where: { organizationId: org, resourceId: id, action: 'access.check_in' } });
  const startBridge = () => {
    bridge = spawn(process.execPath, [BRIDGE], { env: { PATH: process.env.PATH, CATRACA_PASTA: dir, CATRACA_PORTA: String(port) }, stdio: 'pipe' });
    return until('ponte no ar', () => local('/api/estado').then((r) => r.status === 200).catch(() => false));
  };

  beforeAll(async () => {
    ctx = await createPhase0TestContext();
    org = ctx.fixtures.orgA.id; unitId = ctx.fixtures.orgA.unitA1Id; admin = ctx.fixtures.orgA.adminA.id;
    turnstiles = ctx.app.get(TurnstileService, { strict: false }); codes = ctx.app.get(CheckinCodeService, { strict: false });
    await ctx.app.listen(0, '127.0.0.1');
    const apiPort = (ctx.httpServer.address() as AddressInfo).port;
    // "Internet" que dá para desligar no meio do teste
    proxy = createServer(async (req, res) => {
      if (!internet) { req.socket.destroy(); return; }
      const chunks: Buffer[] = []; for await (const c of req) chunks.push(c as Buffer);
      const gone = new AbortController(); res.on('close', () => gone.abort());
      try {
        const r = await fetch(`http://127.0.0.1:${apiPort}${req.url}`, { method: req.method, signal: gone.signal, headers: { 'content-type': 'application/json', 'x-catraca-token': String(req.headers['x-catraca-token'] ?? '') }, body: req.method === 'GET' ? undefined : Buffer.concat(chunks) });
        if (!internet) { req.socket.destroy(); return; }
        res.writeHead(r.status, { 'content-type': 'application/json' }); res.end(Buffer.from(await r.arrayBuffer()));
      } catch { req.socket.destroy(); }
    });
    await new Promise<void>((d) => proxy.listen(0, '127.0.0.1', d));
    const probe = createServer(); await new Promise<void>((d) => probe.listen(0, d)); port = (probe.address() as AddressInfo).port; await new Promise((d) => probe.close(d));
    cid = new ControlIdSimulator(); await cid.start();
    const plan = await ctx.prisma.plan.create({ data: { organizationId: org, name: 'Mensal', slug: `p-${ctx.fixtures.runId}`, billingCycle: 'MONTHLY', priceCents: 10000 } });
    for (const [key, name, days] of [['ana', 'Ana Souza', 20], ['beto', 'Beto Lima', -60], ['duda', 'Duda Reis', 15]] as const) {
      m[key] = (await ctx.prisma.member.create({ data: { organizationId: org, fullName: name, phone: '38999990000', primaryUnitId: unitId } })).id;
      await ctx.prisma.subscription.create({ data: { organizationId: org, unitId, memberId: m[key]!, planId: plan.id, status: 'ACTIVE', priceCents: 10000, finalPriceCents: 10000, startsAt: new Date(Date.now() - 90 * DAY), currentPeriodStart: new Date(Date.now() - 30 * DAY), currentPeriodEnd: new Date(Date.now() + days * DAY) } });
    }
    await startBridge();
  }, 60_000);
  afterAll(async () => {
    bridge?.kill(); proxy?.closeAllConnections(); proxy?.close(); await cid?.stop(); rmSync(dir, { recursive: true, force: true });
    if (!ctx) return;
    (ctx.httpServer as Server).closeAllConnections();
    await removeOperationalData(ctx.prisma, [ctx.fixtures.orgA.id, ctx.fixtures.orgB.id]);
    await teardownPhase0TestContext(ctx);
  });

  it('PONTE-01: cola o código, informa o IP e a catraca passa a perguntar; senha errada explica', async () => {
    expect((await local('/api/ligar', { code: 'qualquer coisa' })).body.error).toContain('Código inválido');
    const made = await turnstiles.create(org, unitId, admin, { name: 'Entrada', kind: 'CONTROL_ID', entrySide: 'clockwise' }, `http://127.0.0.1:${(proxy.address() as AddressInfo).port}/api/v1`);
    deviceId = made.device.id;
    const on = await local('/api/ligar', { code: made.pairingCode });
    expect(on.body).toMatchObject({ name: 'Entrada', kind: 'CONTROL_ID', configured: false }); localId = on.body.id;
    expect((await local('/api/ajustar', { id: localId, host: `127.0.0.1:${cid.port}`, password: 'errada' })).body.error).toBe('A catraca recusou o usuário e a senha.');
    const ok = await local('/api/ajustar', { id: localId, host: `127.0.0.1:${cid.port}`, password: cid.password });
    expect(ok.body).toMatchObject({ deviceOnline: true, deviceInfo: 'iDBlock · série SIM0001' });
    expect(cid.devices).toHaveLength(1);
    expect(cid.config.general).toMatchObject({ online: '1', local_identification: '1' });
    const listed = (await turnstiles.list(org)).items[0]!;
    await until('painel mostra no ar', async () => (await turnstiles.list(org)).items[0]!.deviceOnline);
    expect(listed.name).toBe('Entrada');
    expect(JSON.stringify(ok.body)).not.toContain(cid.password);
  });

  it('PONTE-02: cadastra rosto e cartão na catraca, e a foto não sai de lá', async () => {
    const face = await turnstiles.enroll(org, admin, 'member', m.ana!, { deviceId, type: 'face', consent: true });
    await until('rosto cadastrado', async () => (await turnstiles.command(org, face.id)).status === 'DONE');
    expect([...cid.users.values()]).toEqual(['Ana Souza']);
    const card = await turnstiles.enroll(org, admin, 'member', m.duda!, { deviceId, type: 'card', consent: false });
    await until('cartão cadastrado', async () => (await turnstiles.command(org, card.id)).status === 'DONE');
    expect((await turnstiles.credentials(org, 'member', m.duda!)).cardNumber).toBe('987654321');
    cid.enrollError = 'FACE_EXISTS';
    const twin = await turnstiles.enroll(org, admin, 'member', m.beto!, { deviceId, type: 'face', consent: true });
    expect(await until('recusa', async () => { const c = await turnstiles.command(org, twin.id); return c.status === 'FAILED' && c.error; })).toBe('Este rosto já está cadastrado para outra pessoa.');
    cid.enrollError = null;
    expect(JSON.stringify(await ctx.prisma.accessCommand.findMany({ where: { deviceId } }))).not.toContain('ROSTO');
  });

  it('PONTE-03: rosto libera e conta ao girar; vencido, desistência, QR do app e pessoa desconhecida', async () => {
    const ana = await cid.identify({ user_id: 100001, event: 7 });
    expect(ana).toMatchObject({ event: 7, user_name: 'Ana Souza', message: 'Bom treino, Ana!', actions: [{ action: 'catra', parameters: 'allow=clockwise' }] });
    expect(await checkIns(m.ana!)).toBe(0);
    await cid.turn('TURN LEFT');
    await until('check-in contado', async () => (await checkIns(m.ana!)) === 1);
    const beto = await cid.identify({ user_id: 0, qrcode_value: codes.issue(org, m.beto!).code });
    expect(beto).toMatchObject({ event: 6, message: 'Fale com a recepção' }); expect(beto.actions).toBeUndefined();
    const duda = await cid.identify({ user_id: 0, qrcode_value: codes.issue(org, m.duda!).code });
    expect(duda.event).toBe(7);
    await cid.turn('GIVE UP');
    await until('desistência', async () => (await ctx.prisma.turnstileEvent.count({ where: { memberId: m.duda, passed: false } })) === 1);
    expect(await checkIns(m.duda!)).toBe(0);
    expect((await cid.identify({ user_id: 0, event: 3 })).event).toBe(6);
    expect((await cid.identify({ user_id: 55, event: 7 })).message).toBe('Cadastro não encontrado');
  });

  it('PONTE-04: a recepção libera de longe, mesmo depois de a catraca reiniciar', async () => {
    cid.reboot();
    const before = cid.opened.length;
    const rel = await turnstiles.release(org, admin, deviceId, { reason: 'DELIVERY', name: 'Entrega' });
    await until('catraca abriu', () => cid.opened.length === before + 1, 5_000);
    await until('ordem confirmada', async () => (await turnstiles.command(org, rel.id)).status === 'DONE');
  });

  it('PONTE-05: sem internet segue com a lista, QR é recusado, e as entradas chegam depois com a hora certa', async () => {
    await until('lista guardada', async () => (await local('/api/estado')).body.devices[0].people >= 2);
    const before = await checkIns(m.duda!);
    internet = false; proxy.closeAllConnections();
    const start = Date.now();
    const duda = await cid.identify({ user_id: 100002, card_value: 987654321, event: 7 });
    expect(duda).toMatchObject({ event: 7, user_name: 'Duda Reis' });
    expect(Date.now() - start).toBeLessThan(4_500);
    await cid.turn('TURN LEFT');
    expect((await cid.identify({ user_id: 0, qrcode_value: codes.issue(org, m.ana!).code })).message).toBe('Sem internet: use rosto ou cartão');
    const when = Date.now();
    await new Promise((d) => setTimeout(d, 3_500));
    expect((await local('/api/estado')).body.devices[0].queue).toBe(1);
    // Queda de luz com a fila cheia: reabre e não perde nada
    bridge.kill(); await new Promise((d) => bridge.once('exit', d)); await startBridge();
    internet = true;
    await until('entrada chegou', async () => (await checkIns(m.duda!)) === before + 1, 20_000);
    const ev = await ctx.prisma.turnstileEvent.findFirstOrThrow({ where: { memberId: m.duda, offline: true } });
    expect(Math.abs(ev.at.getTime() - when)).toBeLessThan(3_000);
    expect(ev.passed).toBe(true);
  }, 45_000);

  it('PONTE-06: apagar a pessoa apaga na catraca', async () => {
    const before = cid.users.size;
    await turnstiles.removeCredentials(org, admin, 'member', m.ana!);
    await until('apagou lá', () => cid.users.size === before - 1 && !cid.users.has(100001), 20_000);
  }, 30_000);

  it('PONTE-07: a página só abre neste computador, de origem local, e o caminho da catraca é secreto', async () => {
    const raw = (headers: Record<string, string>) => new Promise<number>((done) => {
      void import('node:http').then(({ get }) => get({ host: '127.0.0.1', port, path: '/api/estado', headers }, (r) => { r.resume(); done(r.statusCode ?? 0); }));
    });
    expect(await raw({ host: 'site-malvado.com' })).toBe(403);
    expect(await raw({ host: `localhost:${port}` })).toBe(200);
    const form = await fetch(`http://127.0.0.1:${port}/api/testar`, { method: 'POST', headers: { 'content-type': 'text/plain' }, body: JSON.stringify({ id: localId }) });
    expect(form.status).toBe(415);
    expect((await local('/cid/000000000000000000000000/new_user_identified.fcgi', { user_id: 100002 })).status).toBe(404);
    if (process.platform !== 'win32') for (const f of readdirSync(dir)) expect(statSync(join(dir, f)).mode & 0o077).toBe(0);
    expect(readFileSync(join(dir, 'config.json'), 'utf8')).toContain(cid.password); // fica só aqui, nunca vai para o servidor
    expect(JSON.stringify(await ctx.prisma.accessDevice.findMany({ where: { organizationId: org } }))).not.toContain(cid.password);
  });
});
