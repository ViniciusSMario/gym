#!/usr/bin/env node
/**
 * Ponte da catraca do Supineiro. Roda no computador da recepção, na mesma rede da catraca.
 * Precisa só do Node 20 ou mais novo: não instala mais nada.
 *
 *   node supineiro-catraca.mjs           abre http://localhost:4380
 *
 * O que fica neste computador: o código de ligação, a senha da catraca e a última lista de quem pode
 * entrar (para funcionar sem internet). Rosto e digital ficam só dentro da catraca.
 */
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { homedir, networkInterfaces } from 'node:os';
import { join } from 'node:path';
import { createSocket } from 'node:dgram';

const VERSION = '1.0.0';
const PORT = Number(process.env.CATRACA_PORTA || 4380);
/** Quem já usava a ponte com o nome antigo continua com a mesma pasta: catracas ligadas, lista e passagens guardadas. */
const OLD_DIR = join(homedir(), '.shapeiro-catraca');
const DIR = process.env.CATRACA_PASTA || (existsSync(OLD_DIR) ? OLD_DIR : join(homedir(), '.supineiro-catraca'));
const SLOW = 3500; // a catraca desiste de esperar em 5 s; antes disso a ponte decide com a lista guardada
const MAX_QUEUE = 5000;

mkdirSync(DIR, { recursive: true, mode: 0o700 });
const readJson = (name, fallback) => { try { return JSON.parse(readFileSync(join(DIR, name), 'utf8')); } catch { return fallback; } };
/** Grava num arquivo ao lado e troca: queda de energia no meio não deixa arquivo pela metade. */
function writeJson(name, value) {
  const file = join(DIR, name);
  writeFileSync(`${file}.novo`, JSON.stringify(value), { mode: 0o600 });
  renameSync(`${file}.novo`, file);
}
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const log = (...a) => console.log(new Date().toLocaleTimeString('pt-BR'), ...a);
const newId = () => `${Date.now().toString(36)}-${randomBytes(6).toString('hex')}`;
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const cleanCard = (v) => String(v ?? '').replace(/\D/g, '').replace(/^0+(?=\d)/, '');

const config = readJson('config.json', { devices: [] });
const devices = new Map();

// ------------------------------------------------------------------ Conversa com o Supineiro

class ApiError extends Error { constructor(status, message) { super(message); this.status = status; } }
async function api(d, method, path, body, timeout = 8000) {
  const res = await fetch(`${d.cfg.url}/turnstile-bridge${path}`, {
    method, signal: AbortSignal.timeout(timeout), redirect: 'error',
    headers: { 'x-catraca-token': d.cfg.token, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 204) return null;
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(res.status, data?.error?.message || `O Supineiro respondeu ${res.status}.`);
  return data;
}

// ------------------------------------------------------------------ Control iD (API oficial de acesso)

const ENTERED = 30_000;
class ControlId {
  constructor(d) { this.d = d; this.session = null; this.ready = false; }
  get base() { return `http://${this.d.cfg.host}`; }

  async raw(path, body, timeout) {
    const res = await fetch(`${this.base}/${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body ?? {}), signal: AbortSignal.timeout(timeout ?? 6000) });
    const text = await res.text();
    let data = {}; try { data = text ? JSON.parse(text) : {}; } catch { /* alguns comandos respondem vazio */ }
    return { status: res.status, data };
  }
  async login() {
    const r = await this.raw('login.fcgi', { login: this.d.cfg.login || 'admin', password: this.d.cfg.password || 'admin' });
    if (r.status !== 200 || !r.data.session) throw new Error('A catraca recusou o usuário e a senha.');
    this.session = r.data.session;
  }
  async call(command, body, timeout) {
    if (!this.session) await this.login();
    let r = await this.raw(`${command}.fcgi?session=${encodeURIComponent(this.session)}`, body, timeout);
    if (r.status === 401 || r.status === 403) { await this.login(); r = await this.raw(`${command}.fcgi?session=${encodeURIComponent(this.session)}`, body, timeout); }
    if (r.status !== 200) throw new Error(r.data.error ? `A catraca respondeu: ${String(r.data.error).slice(0, 160)}` : `A catraca respondeu ${r.status}.`);
    return r.data;
  }

  /** Endereço deste computador na rede da catraca. */
  async myAddress() {
    if (this.d.cfg.bridgeHost) return this.d.cfg.bridgeHost;
    const [host, port] = this.d.cfg.host.split(':');
    return new Promise((done, fail) => {
      const s = createSocket('udp4');
      s.once('error', (e) => { s.close(); fail(e); });
      s.connect(Number(port) || 80, host, () => { const { address } = s.address(); s.close(); done(address); });
    });
  }

  /** Deixa a catraca perguntando para esta ponte (modo Pro: ela reconhece, a ponte decide). */
  async setup() {
    const ip = await this.myAddress();
    const address = `${ip}:${PORT}/cid/${this.d.cfg.secret}`;
    if (this.ready && this.address === address) return;
    const found = await this.call('load_objects', { object: 'devices' }).catch(() => ({ devices: [] }));
    const mine = (found.devices ?? []).find((x) => x.name === 'Supineiro' || x.name === 'Shapeiro');
    let id = mine?.id;
    if (mine && mine.ip !== address) await this.call('modify_objects', { object: 'devices', values: { ip: address }, where: { devices: { id } } });
    if (!mine) id = (await this.call('create_objects', { object: 'devices', values: [{ name: 'Supineiro', ip: address, public_key: '' }] })).ids?.[0];
    if (!id) throw new Error('Não consegui cadastrar esta ponte na catraca.');
    await this.call('set_configuration', { online_client: { server_id: String(id) } });
    const online = { extract_template: '0', max_request_attempts: '3' };
    await this.call('set_configuration', { general: { online: '1', local_identification: '1', ihm_enterprise_mode: '0' }, online_client: online })
      .catch(() => this.call('set_configuration', { general: { online: '1', local_identification: '1' }, online_client: online }));
    await this.call('set_configuration', { monitor: { request_timeout: '5000', hostname: ip, port: String(PORT), path: `cid/${this.d.cfg.secret}` } }).catch(() => undefined);
    // QR com letras (o do app) em vez de só números; o nome do módulo muda com o modelo
    for (const part of ['face_id', 'barras']) await this.call('set_configuration', { [part]: { qrcode_legacy_mode_enabled: '0' } }).catch(() => undefined);
    this.address = address; this.ready = true;
    log(`${this.d.info?.name ?? 'Catraca'}: configurada para perguntar em ${ip}:${PORT}`);
  }

  async check() {
    const info = await this.call('system_information', {}, 4000);
    await this.setup();
    const product = info.product?.name || info.product || 'Control iD';
    return `${typeof product === 'string' ? product : 'Control iD'}${info.serial ? ` · série ${info.serial}` : ''}`.slice(0, 160);
  }

  action() {
    const mode = this.d.cfg.action || 'catra';
    if (mode === 'door') return { action: 'door', parameters: 'door=1' };
    if (mode === 'sec_box') return { action: 'sec_box', parameters: 'id=65793, reason=1' };
    return { action: 'catra', parameters: `allow=${this.d.info?.entrySide === 'anticlockwise' ? 'anticlockwise' : 'clockwise'}` };
  }
  async release() { await this.call('execute_actions', { actions: [this.action()] }); }

  async upsertPerson(number, name) {
    await this.call('create_or_modify_objects', { object: 'users', values: [{ id: number, registration: String(number), name: name.slice(0, 60), password: '' }] });
    await this.call('create_or_modify_objects', { object: 'user_groups', values: [{ user_id: number, group_id: 1 }] }).catch(() => undefined);
  }
  async enroll(kind, number, name) {
    await this.upsertPerson(number, name);
    const r = await this.call('remote_enroll', { type: kind, user_id: number, save: true, sync: true, message: kind === 'face' ? 'Olhe para a câmera' : 'Encoste o cartão', ...(kind === 'face' ? { auto: true, countdown: 3 } : {}) }, 70_000);
    if (r.success === false || r.error) {
      const error = String(r.error ?? '');
      if (/FACE_EXISTS/i.test(error) || r.info?.match_user_id) throw new Error('Este rosto já está cadastrado para outra pessoa.');
      throw new Error(kind === 'face' ? 'A catraca não conseguiu registrar o rosto. Tente de novo com mais luz.' : 'Nenhum cartão foi encostado.');
    }
    return kind === 'card' ? { cardNumber: cleanCard(r.card_value) } : {};
  }
  async forget(number) { await this.call('destroy_objects', { object: 'users', where: { users: { id: number } } }); }

  // --- O que a catraca pergunta para nós

  async handle(path, params) {
    if (path === 'device_is_alive.fcgi') return {};
    if (path === 'session_is_valid.fcgi') return { session_is_valid: true };
    if (path === 'catra_event') { this.turned(params); return {}; }
    if (['new_user_identified.fcgi', 'new_card.fcgi', 'new_qrcode.fcgi'].includes(path)) return this.identified(params);
    return {};
  }

  async identified(p) {
    const portal = Number(p.portal_id) || 1;
    const number = Number(p.user_id) || 0;
    const input = p.qrcode_value ? { method: 'QR', qr: String(p.qrcode_value).slice(0, 200) }
      : number > 0 ? { method: methodOf(p), number }
        : cleanCard(p.card_value) && cleanCard(p.card_value) !== '0' ? { method: 'CARD', card: cleanCard(p.card_value) } : null;
    if (!input) return answer(false, portal, 0, '', 'Cadastro não encontrado');
    // A catraca repete a pergunta quando a rede falha: o mesmo uuid é a mesma passagem
    const uuid = String(p.uuid ?? '').replace(/[^A-Za-z0-9]/g, '').slice(0, 48);
    const r = await this.d.decide({ ...input, externalId: uuid ? `cid-${uuid}` : newId() });
    return answer(r.allowed, portal, r.number ?? number, r.name, r.message, this.action());
  }

  turned(p) {
    const name = String(p.event?.name ?? '').toUpperCase().replace(/_/g, ' ');
    const passed = /TURN/.test(name) ? true : /GIVE/.test(name) ? false : null;
    if (passed !== null) this.d.turn(passed);
  }
}
function methodOf(p) {
  const text = `${p.identifier_id ?? ''}`;
  // Os bytes do identificador são as iniciais do leitor (ex.: "face", "bio", "card")
  const n = Number(text); let tag = text;
  if (n > 255) { tag = ''; for (let v = n; v > 0; v = Math.floor(v / 256)) tag = String.fromCharCode(v % 256) + tag; }
  if (/face|fac/i.test(tag)) return 'FACE';
  if (/bio|fing/i.test(tag)) return 'FINGER';
  if (cleanCard(p.card_value) && cleanCard(p.card_value) !== '0') return 'CARD';
  return p.face_mask !== undefined || p.confidence !== undefined ? 'FACE' : 'OTHER';
}
const answer = (allowed, portal, userId, name, message, action) => ({
  result: { event: allowed ? 7 : 6, user_id: userId || 0, user_name: name || '', user_image: false, portal_id: portal, message: String(message ?? '').slice(0, 60), ...(allowed ? { actions: [action] } : {}) },
});

// ------------------------------------------------------------------ Relé de rede: qualquer catraca com entrada de botoeira

const RELAY_URLS = {
  shelly1: (host) => `http://${host}/relay/0?turn=on&timer=1`,
  shelly2: (host) => `http://${host}/rpc/Switch.Set?id=0&on=true&toggle_after=1`,
};
class Relay {
  constructor(d) { this.d = d; }
  url() { const { relay, host, relayUrl } = this.d.cfg; return relay === 'other' ? relayUrl : RELAY_URLS[relay || 'shelly2'](host); }
  async release() {
    const res = await fetch(this.url(), { signal: AbortSignal.timeout(4000) });
    if (!res.ok) throw new Error(`O relé respondeu ${res.status}.`);
  }
  async check() {
    // Só vê se responde; nunca aciona para testar
    await fetch(new URL('/', this.url()), { signal: AbortSignal.timeout(3000) });
    return 'Relé de rede';
  }
  async enroll() { throw new Error('Esta catraca não cadastra rosto nem cartão por aqui.'); }
  async forget() {}
}

class Simulator {
  constructor(d) { this.d = d; }
  async release() { log('Simulador: catraca aberta'); setTimeout(() => this.d.turn(true), 1500); }
  async check() { return 'Simulador'; }
  async enroll(kind) { await sleep(2500); return kind === 'card' ? { cardNumber: String(1e9 + Math.floor(Math.random() * 1e9)) } : {}; }
  async forget() {}
}

// ------------------------------------------------------------------ Cada catraca ligada

class Device {
  constructor(cfg) {
    this.cfg = cfg; this.info = null; this.online = false; this.deviceOnline = null; this.deviceInfo = null; this.error = null;
    this.file = `lista-${cfg.id}.json`; this.queueFile = `fila-${cfg.id}.json`;
    const saved = readJson(this.file, { version: '', people: [], info: null });
    this.people = saved.people; this.peopleVersion = saved.version; this.info = saved.info;
    this.queue = readJson(this.queueFile, []); this.last = null; this.screen = null; this.stopped = false;
    this.setDriver();
  }
  setDriver() { this.driver = this.info?.kind === 'CONTROL_ID' ? new ControlId(this) : this.info?.kind === 'RELAY' ? new Relay(this) : this.info?.kind === 'SIMULATOR' ? new Simulator(this) : null; }
  get configured() { return this.info?.kind === 'SIMULATOR' || Boolean(this.info?.kind === 'RELAY' && this.cfg.relay === 'other' ? this.cfg.relayUrl : this.cfg.host); }

  start() { void this.loopHello(); void this.loopCommands(); void this.loopPeople(); void this.loopQueue(); }
  stop() { this.stopped = true; }

  async hello() {
    if (this.driver && this.configured) {
      try { this.deviceInfo = await this.driver.check(); this.deviceOnline = true; this.deviceError = null; } catch (e) { this.deviceOnline = false; this.deviceError = friendly(e); if (this.driver.ready) this.driver.ready = false; }
    }
    const before = this.info?.kind;
    this.info = await api(this, 'POST', '/hello', { version: VERSION, deviceOnline: this.deviceOnline, deviceInfo: this.deviceInfo });
    if (before !== this.info.kind || !this.driver) this.setDriver();
    this.online = true; this.error = null;
  }
  async loopHello() {
    while (!this.stopped) {
      try { await this.hello(); } catch (e) { this.online = false; this.error = e.status === 401 ? e.message : 'Sem conexão com o Supineiro. A catraca segue com a última lista.'; }
      await sleep(this.online ? 20_000 : 5_000);
    }
  }
  async loopCommands() {
    while (!this.stopped) {
      if (!this.online || !this.driver) { await sleep(1000); continue; }
      let command = null;
      try { command = await api(this, 'GET', '/next?wait=25', null, 35_000); } catch { await sleep(2000); continue; }
      if (command) await this.run(command);
    }
  }
  async run(c) {
    let result;
    try {
      if (!this.configured) throw new Error('Falta informar o endereço da catraca na ponte.');
      if (c.type === 'RELEASE') { await this.driver.release(); this.show({ allowed: true, name: c.payload.name ?? '', message: c.payload.message ?? 'Pode passar' }); result = { ok: true }; }
      if (c.type === 'ENROLL_FACE' || c.type === 'ENROLL_CARD') result = { ok: true, ...(await this.driver.enroll(c.type === 'ENROLL_FACE' ? 'face' : 'card', c.payload.number, c.payload.name ?? 'Aluno')) };
      if (c.type === 'FORGET') { await this.driver.forget(c.payload.number); result = { ok: true }; }
    } catch (e) { result = { ok: false, error: friendly(e) }; }
    for (let i = 0; i < 5; i += 1) { try { await api(this, 'POST', `/commands/${c.id}`, result); break; } catch { await sleep(1500 * (i + 1)); } }
    if (c.type !== 'RELEASE') void this.refreshPeople();
  }
  async refreshPeople() {
    try {
      const r = await api(this, 'GET', '/people', null, 20_000);
      if (r.version !== this.peopleVersion || !this.savedInfo) {
        this.people = r.people; this.peopleVersion = r.version; this.savedInfo = true;
        writeJson(this.file, { version: r.version, people: r.people, info: this.info });
      }
    } catch { /* fica com a lista que já tem */ }
  }
  async loopPeople() { while (!this.stopped) { if (this.online) await this.refreshPeople(); await sleep(this.online ? 60_000 : 5_000); } }

  saveQueue() { writeJson(this.queueFile, this.queue); }
  async loopQueue() {
    while (!this.stopped) {
      while (this.online && this.queue.length > 0) {
        try { await api(this, 'POST', '/entry', this.queue[0]); } catch (e) { if (!e.status || e.status === 401 || e.status === 429 || e.status >= 500) break; /* recusada de vez: não trava a fila */ }
        this.queue.shift(); this.saveQueue();
      }
      await sleep(3000);
    }
  }

  // --- Decisão

  async decide(input) {
    let r;
    try { r = await api(this, 'POST', '/entry', input, SLOW); this.last = { id: input.externalId, at: Date.now(), offline: false, sent: false }; }
    catch (e) {
      if (e.status && e.status < 500 && e.status !== 429) r = { allowed: false, number: null, name: '', message: 'Fale com a recepção', attention: false };
      else {
        r = this.decideOffline(input);
        // QR e cadastro desconhecido não têm a quem atribuir; os outros entram na fila com a hora de agora
        if (!input.qr && r.known) {
          this.queue.push({ ...input, offline: { at: new Date().toISOString(), allowed: r.allowed, passed: null } });
          if (this.queue.length > MAX_QUEUE) this.queue.shift();
          this.saveQueue();
          this.last = { id: input.externalId, at: Date.now(), offline: true, sent: false };
        } else if (input.qr) this.sendTurn(input.externalId, false); // o servidor pode ter liberado tarde demais: não passou ninguém
      }
    }
    this.show(r);
    return r;
  }
  decideOffline(input) {
    const no = (message) => ({ allowed: false, number: null, name: '', message, attention: false, known: false });
    if (input.qr) return no('Sem internet: use rosto ou cartão');
    const p = this.people.find((x) => (input.number ? x.number === input.number : x.card === input.card));
    if (!p) return no('Cadastro não encontrado');
    const ok = p.allowed && (p.until === null || p.until >= today());
    return { allowed: ok, number: p.number, name: p.name, message: ok ? p.message : 'Fale com a recepção', attention: false, known: true };
  }

  /** A catraca avisou que girou (ou que a pessoa desistiu): vale para a última liberada. */
  turn(passed) {
    const last = this.last;
    if (!last || last.sent || Date.now() - last.at > ENTERED) return;
    last.sent = true;
    if (last.offline) {
      const item = this.queue.find((q) => q.externalId === last.id);
      if (item) { item.offline.passed = passed; this.saveQueue(); return; }
    }
    this.sendTurn(last.id, passed);
  }
  sendTurn(externalId, passed) {
    void (async () => { for (let i = 0; i < 4; i += 1) { try { await api(this, 'POST', '/turn', { externalId, passed }); return; } catch { await sleep(2000 * (i + 1)); } } })();
  }

  show(r) { this.screen = { id: newId(), at: Date.now(), allowed: r.allowed, attention: Boolean(r.attention), name: r.name, message: r.message }; }

  /** QR ou cartão lido por leitor USB ou câmera deste computador: quem abre a catraca é a ponte. */
  async read(text) {
    const value = text.trim().slice(0, 200);
    const card = /^\d{4,20}$/.test(value) ? cleanCard(value) : null;
    const r = await this.decide({ externalId: newId(), ...(card ? { method: 'CARD', card } : { method: 'QR', qr: value }) });
    if (r.allowed) {
      try { await this.driver.release(); } catch (e) { this.show({ ...r, allowed: false, message: 'A catraca não abriu. Chame a recepção.' }); this.turn(false); return { ...r, opened: false, error: friendly(e) }; }
    }
    return { ...r, opened: r.allowed };
  }

  view() {
    const { host, login, action, relay, relayUrl } = this.cfg;
    return {
      id: this.cfg.id, name: this.info?.name ?? 'Catraca', kind: this.info?.kind ?? null, academy: this.info?.academy ?? null, online: this.online, deviceOnline: this.deviceOnline,
      deviceInfo: this.deviceInfo, deviceError: this.deviceError ?? null, error: this.error, configured: Boolean(this.configured), queue: this.queue.length, people: this.people.length,
      screen: this.screen && Date.now() - this.screen.at < 6000 ? this.screen : null, settings: { host: host ?? '', login: login ?? 'admin', hasPassword: Boolean(this.cfg.password), action: action ?? 'catra', relay: relay ?? 'shelly2', relayUrl: relayUrl ?? '' },
    };
  }
}
function friendly(e) {
  const code = e?.cause?.code ?? e?.code;
  if (e?.name === 'TimeoutError') return 'Demorou para responder.';
  if (['ECONNREFUSED', 'EHOSTUNREACH', 'ENOTFOUND', 'ETIMEDOUT', 'EHOSTDOWN', 'ENETUNREACH'].includes(code) || e?.message === 'fetch failed') return 'Não encontrei nesse endereço. Confira o IP e se está na mesma rede.';
  return String(e?.message ?? 'Falhou').slice(0, 280);
}

// ------------------------------------------------------------------ Página local

const saveConfig = () => writeJson('config.json', config);
function parsePairing(code) {
  try {
    const { u, t } = JSON.parse(Buffer.from(String(code).trim().replace(/^SHP1\./, ''), 'base64url').toString('utf8'));
    const url = new URL(u);
    if (!/^https?:$/.test(url.protocol) || !/^[A-Za-z0-9_-]{43}$/.test(t)) return null;
    return { url: u.replace(/\/+$/, ''), token: t };
  } catch { return null; }
}
const HOST = /^[A-Za-z0-9.-]{1,120}(:\d{1,5})?$/;

const localRoutes = {
  'GET /api/estado': async () => ({ version: VERSION, devices: [...devices.values()].map((d) => d.view()) }),
  'POST /api/ligar': async (b) => {
    const p = parsePairing(b.code);
    if (!p) throw new Error('Código inválido. Copie de novo em Check-in → Catracas.');
    if (config.devices.some((c) => c.token === p.token)) throw new Error('Esta catraca já está ligada aqui.');
    const cfg = { id: randomBytes(6).toString('hex'), secret: randomBytes(12).toString('hex'), ...p };
    const d = new Device(cfg);
    try { await d.hello(); } catch (e) { throw new Error(e.status ? e.message : `Não consegui falar com ${new URL(p.url).host}. Confira a internet.`); }
    // Mesma catraca com código novo: troca o código e mantém o endereço e a senha dela
    const same = [...devices.values()].find((x) => x.info?.id === d.info.id);
    if (same) { same.cfg.url = p.url; same.cfg.token = p.token; same.online = true; same.error = null; saveConfig(); return same.view(); }
    config.devices.push(cfg); devices.set(cfg.id, d); saveConfig(); d.start();
    return d.view();
  },
  'POST /api/ajustar': async (b) => {
    const d = devices.get(b.id); if (!d) throw new Error('Catraca não encontrada.');
    if (b.host && !HOST.test(b.host)) throw new Error('Endereço inválido. Exemplo: 192.168.0.129');
    if (b.relayUrl && !/^http:\/\/[^\s]+$/.test(b.relayUrl)) throw new Error('Comece o endereço do relé com http://');
    Object.assign(d.cfg, { host: b.host ?? d.cfg.host, login: b.login || d.cfg.login, ...(b.password ? { password: b.password } : {}),
      action: ['catra', 'door', 'sec_box'].includes(b.action) ? b.action : d.cfg.action, relay: ['shelly1', 'shelly2', 'other'].includes(b.relay) ? b.relay : d.cfg.relay, relayUrl: b.relayUrl ?? d.cfg.relayUrl });
    saveConfig(); d.setDriver();
    if (!d.configured) throw new Error('Falta o endereço.');
    try { d.deviceInfo = await d.driver.check(); d.deviceOnline = true; d.deviceError = null; } catch (e) { d.deviceOnline = false; d.deviceError = friendly(e); throw new Error(d.deviceError); }
    void d.hello().catch(() => undefined);
    return d.view();
  },
  'POST /api/testar': async (b) => {
    const d = devices.get(b.id); if (!d?.driver || !d.configured) throw new Error('Falta o endereço da catraca.');
    try { await d.driver.release(); } catch (e) { throw new Error(friendly(e)); }
    return { ok: true };
  },
  'POST /api/ler': async (b) => {
    const d = devices.get(b.id); if (!d?.driver) throw new Error('Catraca não encontrada.');
    return d.read(String(b.text ?? ''));
  },
  'POST /api/remover': async (b) => {
    const d = devices.get(b.id); if (!d) throw new Error('Catraca não encontrada.');
    d.stop(); devices.delete(b.id); config.devices = config.devices.filter((c) => c.id !== b.id); saveConfig();
    writeJson(d.file, { version: '', people: [], info: null }); writeJson(d.queueFile, []);
    return { ok: true };
  },
};

async function readBody(req, limit = 2_000_000) {
  const parts = []; let size = 0;
  for await (const part of req) { size += part.length; if (size > limit) throw new Error('Pedido grande demais.'); parts.push(part); }
  return Buffer.concat(parts);
}
const isLocal = (req) => ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress ?? '');

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://localhost');
  const json = (status, data) => { res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }); res.end(JSON.stringify(data)); };
  try {
    // Pedidos da catraca: só com o caminho secreto dela
    const cid = /^\/cid\/([0-9a-f]{24})\/(?:api\/notifications\/)?([a-z_]+(?:\.fcgi)?)$/.exec(url.pathname);
    if (cid) {
      const d = [...devices.values()].find((x) => x.cfg.secret === cid[1]);
      if (!d || !(d.driver instanceof ControlId)) return json(404, {});
      const raw = await readBody(req);
      let params = Object.fromEntries(url.searchParams);
      const type = req.headers['content-type'] ?? '';
      if (type.includes('json')) { try { params = { ...params, ...JSON.parse(raw.toString('utf8')) }; } catch { /* vazio */ } }
      else if (raw.length) { params = { ...params, ...Object.fromEntries(new URLSearchParams(raw.toString('utf8'))) }; }
      delete params.user_image; // a foto nunca sai daqui
      const out = await d.driver.handle(cid[2], params);
      return json(200, out);
    }
    // A página e os ajustes só abrem neste computador; o cabeçalho Host barra site de fora apontando para cá
    const hostOk = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(req.headers.host ?? '');
    if (!isLocal(req) || !hostOk) return json(403, { error: 'Abra esta página no computador da recepção.' });
    if (req.method === 'GET' && url.pathname === '/') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-frame-options': 'DENY',
        'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; media-src blob:; frame-ancestors 'none'" });
      return res.end(PAGE);
    }
    const route = localRoutes[`${req.method} ${url.pathname}`];
    if (!route) return json(404, { error: 'Não existe.' });
    if (req.method === 'POST' && !(req.headers['content-type'] ?? '').startsWith('application/json')) return json(415, { error: 'Pedido inválido.' });
    const body = req.method === 'POST' ? JSON.parse((await readBody(req, 20_000)).toString('utf8') || '{}') : {};
    return json(200, await route(body));
  } catch (e) { return json(400, { error: e instanceof Error ? e.message : 'Falhou.' }); }
});

const PAGE = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Catraca · Supineiro</title>
<style>
*{box-sizing:border-box}body{margin:0;font:16px/1.45 system-ui,"Segoe UI",sans-serif;background:#f3f2ef;color:#1b1b1a}
main{max-width:760px;margin:0 auto;padding:40px 20px 80px}h1{font-size:30px;letter-spacing:-.02em;margin:0 0 24px}h2{font-size:20px;margin:0}
.c{background:#fff;border-radius:16px;padding:22px;margin-bottom:16px}.r{display:flex;gap:10px;align-items:center;flex-wrap:wrap}.sp{justify-content:space-between}
label{display:block;font-weight:600;font-size:14px;margin:14px 0 6px}input,select,textarea{width:100%;font:inherit;padding:11px 12px;border:1px solid #cfccc5;border-radius:10px;background:#fff;color:inherit}
textarea{min-height:84px;font-size:14px;word-break:break-all}button{font:inherit;font-weight:600;border:0;border-radius:10px;padding:11px 18px;background:#d95838;color:#fff;cursor:pointer}
button.s{background:#e9e7e1;color:#1b1b1a}button:disabled{opacity:.5}:focus-visible{outline:3px solid #1b1b1a;outline-offset:2px}
.p{font-size:14px;font-weight:600;padding:4px 10px;border-radius:99px;background:#e9e7e1}.ok{background:#d7eedd;color:#14532d}.no{background:#f8dcd5;color:#8a2611}.m{color:#5d5a54;font-size:15px;margin:8px 0 0}.e{color:#8a2611;font-weight:600;margin:12px 0 0}
.g{display:grid;grid-template-columns:1fr 1fr;gap:0 14px}@media(max-width:560px){.g{grid-template-columns:1fr}}
#t{position:fixed;inset:0;background:#1b1b1a;color:#fff;display:none;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:24px}
#t.v{display:flex}#t.y{background:#14713a}#t.w{background:#a65f00}#t.n{background:#b3331b}#t b{font-size:clamp(40px,9vw,120px);line-height:1.05;letter-spacing:-.03em}#t span{font-size:clamp(20px,3.4vw,40px);margin-top:18px}
#t button{position:absolute;top:18px;right:18px;background:rgba(255,255,255,.18)}#t video{width:min(420px,70vw);border-radius:18px;margin-top:28px}#t.y video,#t.w video,#t.n video{display:none}
</style></head><body><main><h1>Catraca</h1><div id="l"></div>
<section class="c"><h2>Ligar uma catraca</h2><label for="k">Código de ligação (Supineiro, em Check-in → Catracas)</label><textarea id="k" spellcheck="false"></textarea><div class="r" style="margin-top:12px"><button id="g">Ligar</button></div><p class="e" id="ge" role="alert"></p></section></main>
<div id="t" role="status" aria-live="assertive"><button id="x">Fechar</button><b id="tb"></b><span id="ts"></span><video id="v" muted playsinline hidden></video></div>
<script>
const $=(i)=>document.getElementById(i),esc=(s)=>String(s??'').replace(/[&<>"']/g,(c)=>'&#'+c.charCodeAt(0)+';');
const call=async(p,b)=>{const r=await fetch(p,b?{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(b)}:undefined);const d=await r.json();if(!r.ok)throw new Error(d.error||'Falhou.');return d};
let sig='',full=null,shown='',list=[],cam=null;
const opt=(v,t,s)=>'<option value="'+v+'"'+(v===s?' selected':'')+'>'+t+'</option>';
function card(d){const s=d.settings,c=d.kind==='CONTROL_ID',r=d.kind==='RELAY';
 const st=!d.online?['no','Sem conexão com o Supineiro']:d.kind==='SIMULATOR'||d.deviceOnline?['ok','Funcionando']:!d.configured?['no','Falta o endereço']:['no','Catraca não responde'];
 return '<section class="c" data-id="'+d.id+'"><div class="r sp"><h2>'+esc(d.name)+'</h2><span class="p '+st[0]+'">'+st[1]+'</span></div><p class="m">'+esc([d.academy,d.deviceInfo,d.people+(d.people===1?' pessoa na lista':' pessoas na lista'),d.queue?d.queue+' entradas para enviar':''].filter(Boolean).join(' · '))+'</p>'
 +(d.error||d.deviceError?'<p class="e">'+esc(d.error||d.deviceError)+'</p>':'')
 +(c?'<div class="g"><div><label>Endereço IP da catraca</label><input name="host" value="'+esc(s.host)+'" placeholder="192.168.0.129"></div><div><label>O que ela abre</label><select name="action">'+opt('catra','Catraca (iDBlock)',s.action)+opt('door','Porta ou relé do leitor',s.action)+opt('sec_box','Caixa de segurança (SecBox)',s.action)+'</select></div><div><label>Usuário dela</label><input name="login" value="'+esc(s.login)+'" autocomplete="off"></div><div><label>Senha dela</label><input name="password" type="password" autocomplete="new-password" placeholder="'+(s.hasPassword?'guardada':'')+'"></div></div>':'')
 +(r?'<div class="g"><div><label>Relé</label><select name="relay">'+opt('shelly2','Shelly Plus, Pro ou Gen3',s.relay)+opt('shelly1','Shelly 1 (antigo)',s.relay)+opt('other','Outro (endereço completo)',s.relay)+'</select></div><div><label>IP do relé</label><input name="host" value="'+esc(s.host)+'" placeholder="192.168.0.50"></div></div><label>Endereço completo, se for outro relé</label><input name="relayUrl" value="'+esc(s.relayUrl)+'" placeholder="http://192.168.0.50/abrir">':'')
 +'<div class="r" style="margin-top:16px">'+(c||r?'<button data-a="salvar">Salvar e conectar</button>':'')+'<button class="s" data-a="testar">Abrir uma vez para testar</button><button class="s" data-a="tela">Tela de entrada</button><button class="s" data-a="remover">Desligar daqui</button></div><p class="e" role="alert" data-e></p></section>'}
function paint(d){const s=d.screen,t=$('t');if(s){if(s.id!==shown){shown=s.id;t.className='v '+(s.allowed?(s.attention?'w':'y'):'n');$('tb').textContent=s.allowed?(s.name||'Pode passar').split(' ')[0]:'Espere';$('ts').textContent=s.message}}else{t.className='v';shown='';$('tb').textContent=d.academy||'Supineiro';$('ts').textContent='Aproxime o QR do app ou o cartão'}}
async function tick(){try{const e=await call('/api/estado');list=e.devices;if(full){const d=list.find((x)=>x.id===full);if(d)paint(d)}else{const n=JSON.stringify(list.map((d)=>({...d,screen:0})));const typing=document.activeElement&&$('l').contains(document.activeElement)&&/INPUT|SELECT/.test(document.activeElement.tagName);if(n!==sig&&!typing){sig=n;$('l').innerHTML=list.map(card).join('')}}}catch{}setTimeout(tick,full?250:1500)}
$('g').onclick=async()=>{$('ge').textContent='';$('g').disabled=true;try{await call('/api/ligar',{code:$('k').value});$('k').value=''}catch(e){$('ge').textContent=e.message}$('g').disabled=false};
$('l').onclick=async(ev)=>{const b=ev.target.closest('button');if(!b)return;const s=b.closest('section'),id=s.dataset.id,a=b.dataset.a,er=s.querySelector('[data-e]');er.textContent='';
 if(a==='tela'){full=id;shown='-';document.documentElement.requestFullscreen?.().catch(()=>{});startCam();return}
 if(a==='remover'&&b.dataset.ok!=='1'){b.dataset.ok='1';b.textContent='Clique de novo para desligar';setTimeout(()=>{b.dataset.ok='';b.textContent='Desligar daqui'},4000);return}
 b.disabled=true;try{const v={id};s.querySelectorAll('[name]').forEach((i)=>{v[i.name]=i.value.trim()});await call(a==='salvar'?'/api/ajustar':a==='testar'?'/api/testar':'/api/remover',v);sig=''}catch(e){er.textContent=e.message}b.disabled=false;document.activeElement?.blur()};
$('x').onclick=()=>{full=null;$('t').className='';document.exitFullscreen?.().catch(()=>{});stopCam();sig=''};
let buf='',at=0,busy=false,lastText='',lastAt=0;
async function readText(v){if(busy||!full||!v)return;if(v===lastText&&Date.now()-lastAt<4000)return;lastText=v;lastAt=Date.now();busy=true;try{await call('/api/ler',{id:full,text:v})}catch(e){$('ts').textContent=e.message}busy=false}
addEventListener('keydown',(e)=>{if(!full||e.ctrlKey||e.metaKey)return;if(e.key==='Enter'){e.preventDefault();const v=buf;buf='';readText(v);return}if(e.key.length===1){const n=Date.now();if(n-at>400)buf='';at=n;buf+=e.key;if(buf.length>200)buf=''}});
async function startCam(){if(!('BarcodeDetector'in window)||cam)return;try{const st=await navigator.mediaDevices.getUserMedia({video:{facingMode:'user'}});cam=st;const v=$('v');v.srcObject=st;v.hidden=false;await v.play();const d=new BarcodeDetector({formats:['qr_code']});const loop=async()=>{if(!cam)return;try{const c=await d.detect(v);if(c[0])await readText(c[0].rawValue)}catch{}setTimeout(loop,200)};loop()}catch{}}
function stopCam(){cam?.getTracks().forEach((t)=>t.stop());cam=null;$('v').hidden=true}
tick();
</script></body></html>`;

for (const cfg of config.devices) { const d = new Device(cfg); devices.set(cfg.id, d); d.start(); }
server.on('error', (e) => { log(e.code === 'EADDRINUSE' ? `A ponte já está aberta neste computador: http://localhost:${PORT}` : e.message); process.exit(1); });
server.listen(PORT, () => {
  log(`Ponte da catraca ${VERSION} no ar. Abra http://localhost:${PORT}`);
  if (Object.values(networkInterfaces()).flat().every((i) => i?.internal)) log('Atenção: este computador está sem rede.');
});
