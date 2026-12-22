import { randomUUID } from 'node:crypto';
import { mkdir, access, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { normalizePhone, PRODUCT_NAME } from '@shapeiro/contracts';
import type { WAMessage, WASocket } from '@whiskeysockets/baileys';
import { LocalStorageService } from '../storage/local-storage.service';

export type WaState = 'off' | 'connecting' | 'qr' | 'connected';
export interface WaSnapshot { state: WaState; qr: string | null; number: string | null; simulated: boolean }
export type WaMediaKind = 'image' | 'audio' | 'video' | 'document';
export interface IncomingMedia { kind: WaMediaKind; mime: string; name: string | null; size: number; download: () => Promise<Buffer> }
export interface IncomingMessage {
  organizationId: string; waId: string; jid: string;
  /** Só dígitos. Nulo quando o WhatsApp esconde o número. */
  phone: string | null;
  /** Mandada pelo próprio celular da academia, fora do sistema. */
  fromMe: boolean; name: string | null; text: string; media: IncomingMedia | null; at: Date;
}
export interface OutgoingMedia { data: Buffer; mime: string; name: string }
export type DeliveryStatus = 'SENT' | 'DELIVERED' | 'READ' | 'FAILED';
export interface WaEvents {
  onMessage(message: IncomingMessage): Promise<void>;
  onDelivery(organizationId: string, waId: string, status: DeliveryStatus): Promise<void>;
  onConnected(organizationId: string, number: string | null): Promise<void>;
  onLoggedOut(organizationId: string): Promise<void>;
}
export class WaSendError extends Error {
  constructor(readonly code: 'disconnected' | 'no_whatsapp' | 'failed', message: string) { super(message); }
}

/** Como as mensagens entram e saem. Hoje: número ligado por QR Code, ou simulado para testar. */
export abstract class WaTransport {
  protected events: WaEvents | null = null;
  bind(events: WaEvents): void { this.events = events; }
  abstract snapshot(organizationId: string): WaSnapshot;
  abstract connect(organizationId: string): Promise<void>;
  abstract disconnect(organizationId: string): Promise<void>;
  abstract hasSavedSession(organizationId: string): Promise<boolean>;
  abstract send(organizationId: string, to: { phone: string; jid: string | null }, text: string, options?: { media?: OutgoingMedia; human?: boolean }): Promise<{ waId: string; jid: string }>;
}

const digits = (v: string) => v.replace(/\D/g, '');
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** O mesmo celular com e sem o nono dígito: o WhatsApp de contas antigas usa o número sem ele. */
export function phoneVariants(phone: string): string[] {
  const d = normalizePhone(phone);
  if (!d) return [];
  const with9 = /^55(\d{2})9(\d{8})$/.exec(d);
  if (with9) return [d, `55${with9[1]}${with9[2]}`];
  const without9 = /^55(\d{2})([6-9]\d{7})$/.exec(d);
  if (without9) return [d, `55${without9[1]}9${without9[2]}`];
  return [d];
}

// Biblioteca só em ESM e a API é CommonJS: o import precisa continuar dinâmico depois de compilado.
type Baileys = typeof import('@whiskeysockets/baileys');
const loadBaileys = (): Promise<Baileys> => (new Function('return import("@whiskeysockets/baileys")') as () => Promise<Baileys>)();
const silent = { level: 'silent', child: () => silent, trace() {}, debug() {}, info() {}, warn() {}, error() {}, fatal() {} } as never;

interface Session { socket: WASocket | null; state: WaState; qr: string | null; number: string | null; starting: boolean; attempts: number; retry: NodeJS.Timeout | null }

/**
 * Número da academia ligado por QR Code, como no WhatsApp Web. A sessão fica numa pasta própria, fora
 * dos arquivos enviados e do backup: quem copiasse essa pasta entraria no WhatsApp da academia.
 */
@Injectable()
export class QrCodeTransport extends WaTransport implements OnModuleDestroy {
  private readonly logger = new Logger('WhatsApp');
  private readonly sessions = new Map<string, Session>();
  private readonly sentIds = new Set<string>();
  private readonly root: string;
  private closing = false;

  constructor(config: ConfigService, storage: LocalStorageService) {
    super();
    this.root = resolve(config.get<string>('WHATSAPP_SESSION_DIR') || join(storage.root, '..', 'whatsapp-sessoes'));
  }

  onModuleDestroy(): void {
    this.closing = true;
    for (const s of this.sessions.values()) { if (s.retry) clearTimeout(s.retry); s.socket?.end(undefined); }
  }

  private dir(organizationId: string): string {
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(organizationId)) throw new Error('Academia inválida.');
    return join(this.root, organizationId);
  }

  snapshot(organizationId: string): WaSnapshot {
    const s = this.sessions.get(organizationId);
    return { state: s?.state ?? 'off', qr: s?.qr ?? null, number: s?.number ?? null, simulated: false };
  }

  async hasSavedSession(organizationId: string): Promise<boolean> {
    try { await access(join(this.dir(organizationId), 'creds.json')); return true; } catch { return false; }
  }

  async connect(organizationId: string): Promise<void> {
    const session: Session = this.sessions.get(organizationId)
      ?? { socket: null, state: 'off', qr: null, number: null, starting: false, attempts: 0, retry: null };
    this.sessions.set(organizationId, session);
    if (session.starting || session.socket) return;
    session.starting = true;
    if (session.state === 'off') session.state = 'connecting';
    try {
      const b = await loadBaileys();
      const dir = this.dir(organizationId);
      await mkdir(dir, { recursive: true, mode: 0o700 });
      const { state, saveCreds } = await b.useMultiFileAuthState(dir);
      // Com a versão que vem no pacote o WhatsApp recusa e o QR nunca aparece: usa a do WhatsApp Web de hoje.
      const web = await b.fetchLatestWaWebVersion({}).catch(() => null);
      const version = web?.isLatest ? web.version : (await b.fetchLatestBaileysVersion().catch(() => null))?.version;
      const socket = b.makeWASocket({
        ...(version ? { version } : {}), auth: state, logger: silent, browser: b.Browsers.macOS(PRODUCT_NAME),
        markOnlineOnConnect: false, syncFullHistory: false,
      });
      session.socket = socket;

      socket.ev.on('creds.update', () => { void saveCreds(); });
      socket.ev.on('connection.update', (u) => { void this.onConnection(organizationId, session, socket, b, u); });
      socket.ev.on('messages.upsert', ({ messages, type }) => {
        if (type !== 'notify' && type !== 'append') return;
        for (const m of messages) void this.onMessage(organizationId, socket, b, m).catch((e: unknown) => this.logger.error(`mensagem não registrada: ${e instanceof Error ? e.message : e}`));
      });
      socket.ev.on('messages.update', (updates) => {
        for (const u of updates) {
          const status = { 0: 'FAILED', 2: 'SENT', 3: 'DELIVERED', 4: 'READ', 5: 'READ' }[Number(u.update.status)] as DeliveryStatus | undefined;
          if (u.key.id && u.key.fromMe && status) void this.events?.onDelivery(organizationId, u.key.id, status).catch(() => undefined);
        }
      });
    } catch (error) {
      session.state = 'off'; session.socket = null;
      this.logger.error(`não consegui iniciar: ${error instanceof Error ? error.message : error}`);
      throw new WaSendError('failed', 'Não consegui falar com o WhatsApp. Confira a internet do servidor e tente de novo.');
    } finally { session.starting = false; }
  }

  private async onConnection(organizationId: string, session: Session, socket: WASocket, b: Baileys,
    u: { connection?: string; qr?: string; lastDisconnect?: { error?: Error } }): Promise<void> {
    if (session.socket !== socket) return;
    if (u.qr) { session.state = 'qr'; session.qr = u.qr; }
    if (u.connection === 'open') {
      session.state = 'connected'; session.qr = null; session.attempts = 0;
      session.number = socket.user?.id ? digits(socket.user.id.split(':')[0]!.split('@')[0]!) : null;
      await this.events?.onConnected(organizationId, session.number).catch(() => undefined);
    }
    if (u.connection !== 'close') return;
    const code = (u.lastDisconnect?.error as { output?: { statusCode?: number } } | undefined)?.output?.statusCode;
    const wasWaitingQr = session.state === 'qr';
    session.socket = null; session.qr = null;
    if (code === b.DisconnectReason.loggedOut || code === b.DisconnectReason.badSession) {
      // Desligaram em "Aparelhos conectados" no celular
      session.state = 'off'; session.number = null;
      await rm(this.dir(organizationId), { recursive: true, force: true });
      await this.events?.onLoggedOut(organizationId).catch(() => undefined);
      return;
    }
    if (this.closing) return;
    if (wasWaitingQr && code === b.DisconnectReason.timedOut) { session.state = 'off'; return; }
    session.state = 'connecting'; session.attempts += 1;
    const wait = code === b.DisconnectReason.restartRequired ? 500 : Math.min(60_000, 2_000 * 2 ** Math.min(session.attempts, 5));
    session.retry = setTimeout(() => { void this.connect(organizationId).catch(() => undefined); }, wait);
  }

  async disconnect(organizationId: string): Promise<void> {
    const s = this.sessions.get(organizationId);
    this.sessions.delete(organizationId);
    if (s?.retry) clearTimeout(s.retry);
    if (s?.socket) { const socket = s.socket; s.socket = null; await socket.logout().catch(() => socket.end(undefined)); }
    await rm(this.dir(organizationId), { recursive: true, force: true });
  }

  private async phoneOf(socket: WASocket, m: WAMessage): Promise<string | null> {
    const jid = m.key.remoteJid ?? '';
    if (jid.endsWith('@s.whatsapp.net')) return digits(jid.split('@')[0]!.split(':')[0]!);
    const alt = (m.key as { remoteJidAlt?: string }).remoteJidAlt;
    if (alt?.endsWith('@s.whatsapp.net')) return digits(alt.split('@')[0]!.split(':')[0]!);
    const pn = await socket.signalRepository.lidMapping.getPNForLID(jid).catch(() => null);
    return pn ? digits(pn.split('@')[0]!.split(':')[0]!) : null;
  }

  private async onMessage(organizationId: string, socket: WASocket, b: Baileys, m: WAMessage): Promise<void> {
    const jid = m.key.remoteJid;
    const id = m.key.id;
    if (!jid || !id || b.isJidGroup(jid) || b.isJidBroadcast(jid) || b.isJidStatusBroadcast(jid) || b.isJidNewsletter(jid)) return;
    if (m.key.fromMe && this.sentIds.has(id)) return;
    const content = this.contentOf(b, m);
    if (!content) return;
    const ts = Number(m.messageTimestamp ?? 0);
    await this.events?.onMessage({
      organizationId, waId: id, jid: b.jidNormalizedUser(jid), phone: await this.phoneOf(socket, m), fromMe: Boolean(m.key.fromMe),
      name: m.pushName ?? null, text: content.text.slice(0, 4000), media: content.media, at: ts > 0 ? new Date(ts * 1000) : new Date(),
    });
  }

  private contentOf(b: Baileys, m: WAMessage): { text: string; media: IncomingMedia | null } | null {
    const c = b.normalizeMessageContent(m.message);
    if (!c) return null;
    const media = (kind: WaMediaKind, part: { mimetype?: string | null; fileLength?: unknown }, name: string | null = null): IncomingMedia => ({
      kind, name, mime: (part.mimetype ?? '').split(';')[0]!.trim().toLowerCase(), size: Number(part.fileLength ?? 0),
      download: async () => (await b.downloadMediaMessage(m, 'buffer', {})) as Buffer,
    });
    if (c.conversation) return { text: c.conversation, media: null };
    if (c.extendedTextMessage?.text) return { text: c.extendedTextMessage.text, media: null };
    if (c.imageMessage) return { text: c.imageMessage.caption || '', media: media('image', c.imageMessage) };
    if (c.videoMessage) return { text: c.videoMessage.caption || '', media: media('video', c.videoMessage) };
    if (c.audioMessage) return { text: '', media: media('audio', c.audioMessage) };
    if (c.documentMessage) return { text: c.documentMessage.caption || '', media: media('document', c.documentMessage, c.documentMessage.fileName ?? null) };
    if (c.stickerMessage) return { text: '[figurinha]', media: null };
    if (c.contactMessage) return { text: `[contato: ${c.contactMessage.displayName ?? ''}]`, media: null };
    if (c.locationMessage) return { text: '[localização]', media: null };
    return null;
  }

  async send(organizationId: string, to: { phone: string; jid: string | null }, text: string,
    options: { media?: OutgoingMedia; human?: boolean } = {}): Promise<{ waId: string; jid: string }> {
    const s = this.sessions.get(organizationId);
    if (!s?.socket || s.state !== 'connected') throw new WaSendError('disconnected', 'O WhatsApp da academia está desconectado.');
    const socket = s.socket;
    let jid = to.jid;
    if (!jid) {
      for (const v of phoneVariants(to.phone)) {
        const found = (await socket.onWhatsApp(v).catch(() => undefined))?.find((r) => r.exists);
        if (found) { jid = found.jid; break; }
      }
      if (!jid) throw new WaSendError('no_whatsapp', 'Este número não tem WhatsApp.');
    }
    if (options.human) {
      // Aviso automático: aparece "digitando…" por um tempo, como uma pessoa
      await socket.sendPresenceUpdate('composing', jid).catch(() => undefined);
      await sleep(Math.min(8_000, 2_000 + text.length * 40));
      await socket.sendPresenceUpdate('paused', jid).catch(() => undefined);
    }
    const media = options.media;
    const content = !media ? { text }
      : media.mime.startsWith('image/') ? { image: media.data, mimetype: media.mime, ...(text ? { caption: text } : {}) }
        : { document: media.data, mimetype: media.mime, fileName: media.name, ...(text ? { caption: text } : {}) };
    const r = await socket.sendMessage(jid, content).catch((e: unknown) => { throw new WaSendError('failed', `O WhatsApp recusou a mensagem${e instanceof Error ? ` (${e.message.slice(0, 120)})` : ''}.`); });
    if (!r?.key.id) throw new WaSendError('failed', 'O WhatsApp não confirmou o envio.');
    this.sentIds.add(r.key.id);
    if (this.sentIds.size > 5_000) this.sentIds.delete(this.sentIds.values().next().value!);
    return { waId: r.key.id, jid };
  }
}

/** Testes e demonstração: conecta na hora, nada sai de verdade, e dá para fazer um aluno "mandar" mensagem. */
@Injectable()
export class SimulatedTransport extends WaTransport {
  private readonly on = new Set<string>();
  readonly outbox: { organizationId: string; phone: string; text: string; media: string | null }[] = [];

  snapshot(organizationId: string): WaSnapshot {
    const connected = this.on.has(organizationId);
    return { state: connected ? 'connected' : 'off', qr: null, number: connected ? '5500000000000' : null, simulated: true };
  }
  async hasSavedSession(): Promise<boolean> { return true; }
  async connect(organizationId: string): Promise<void> { this.on.add(organizationId); await this.events?.onConnected(organizationId, '5500000000000'); }
  async disconnect(organizationId: string): Promise<void> { this.on.delete(organizationId); }
  async send(organizationId: string, to: { phone: string; jid: string | null }, text: string, options: { media?: OutgoingMedia } = {}): Promise<{ waId: string; jid: string }> {
    if (!this.on.has(organizationId)) throw new WaSendError('disconnected', 'O WhatsApp da academia está desconectado.');
    // Final 0000: número sem WhatsApp, para testar a recusa
    if (to.phone.endsWith('0000')) throw new WaSendError('no_whatsapp', 'Este número não tem WhatsApp.');
    this.outbox.push({ organizationId, phone: to.phone, text, media: options.media?.name ?? null });
    const waId = `SIM-${randomUUID()}`;
    setTimeout(() => void this.events?.onDelivery(organizationId, waId, 'DELIVERED').catch(() => undefined), 800).unref();
    return { waId, jid: to.jid ?? `${to.phone}@s.whatsapp.net` };
  }
  async receive(organizationId: string, phone: string, text: string, name: string | null, media: IncomingMedia | null = null): Promise<void> {
    await this.events?.onMessage({ organizationId, waId: `SIM-${randomUUID()}`, jid: `${phone}@s.whatsapp.net`, phone, fromMe: false, name, text, media, at: new Date() });
  }
}
