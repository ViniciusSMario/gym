import { randomBytes } from 'node:crypto';
import { HttpStatus, Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  WA_UPLOAD_MAX_BYTES, isOptOutMessage, normalizePhone, phoneKey,
  type SaveQuickReplyInput, type UpdateWaConversationInput, type WaContext, type WaConversation, type WaConversationList,
  type WaConversationQuery, type WaMessage, type WaQuickReply, type WaStatus, type WaThread, type WaThreadQuery,
} from '@shapeiro/contracts';
import { ApiException } from '../../common/exceptions/api.exception';
import { dateColumnToBusinessDate } from '../../common/utils/business-time';
import { PrismaService } from '../../prisma/prisma.service';
import { AccessService } from '../access/access.service';
import { AuditService } from '../audit/audit.service';
import { LocalStorageService } from '../storage/local-storage.service';
import { sniffMediaType } from '../storage/media-signature';
import { MediaUrlService } from '../storage/media-url.service';
import { LEAD_INCLUDE, LeadsService, serializeLead } from './leads.service';
import { WaSendError, WaTransport, type DeliveryStatus, type IncomingMedia, type IncomingMessage, type OutgoingMedia } from './whatsapp-transport';

const CONVERSATION_INCLUDE = {
  member: { select: { id: true, fullName: true, socialName: true, avatarUrl: true } },
  lead: { select: { id: true, name: true, stage: true } },
  assignedUser: { select: { id: true, fullName: true, displayName: true } },
} satisfies Prisma.WaConversationInclude;
type ConversationRow = Prisma.WaConversationGetPayload<{ include: typeof CONVERSATION_INCLUDE }>;
const MESSAGE_INCLUDE = { author: { select: { fullName: true, displayName: true } } } satisfies Prisma.WaMessageInclude;
type MessageRow = Prisma.WaMessageGetPayload<{ include: typeof MESSAGE_INCLUDE }>;

const MEDIA_LABEL: Record<string, string> = { image: 'Foto', audio: 'Áudio', video: 'Vídeo', document: 'Documento' };
/** O que guardamos e mostramos; qualquer outro tipo vira só o aviso de que chegou um arquivo. */
const EXT: Record<string, string> = {
  'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'audio/ogg': 'ogg', 'audio/mpeg': 'mp3', 'audio/mp4': 'm4a',
  'video/mp4': 'mp4', 'application/pdf': 'pdf',
};
const MEDIA_MAX = 16 * 1024 * 1024;
const preview = (t: string) => t.replace(/\s+/g, ' ').trim().slice(0, 140);
const STATUS_ORDER = { PENDING: 0, FAILED: 0, SENT: 1, DELIVERED: 2, READ: 3 } as const;

export function formatPhone(phone: string): string {
  const m = /^55(\d{2})(\d{4,5})(\d{4})$/.exec(phone);
  return m ? `(${m[1]}) ${m[2]}-${m[3]}` : phone ? `+${phone}` : 'Número oculto';
}

@Injectable()
export class WhatsappService implements OnModuleInit {
  private readonly logger = new Logger('WhatsApp');
  /** Uma mensagem por vez em cada conversa: duas chegando juntas não criam duas conversas. */
  private readonly queues = new Map<string, Promise<unknown>>();

  constructor(
    private readonly prisma: PrismaService, private readonly audit: AuditService, private readonly access: AccessService, private readonly leads: LeadsService,
    private readonly transport: WaTransport, private readonly storage: LocalStorageService, private readonly urls: MediaUrlService,
  ) {}

  async onModuleInit(): Promise<void> {
    this.transport.bind({
      onMessage: (m) => this.receive(m),
      onDelivery: (org, waId, status) => this.delivery(org, waId, status),
      onConnected: async (organizationId, number) => {
        await this.prisma.waConnection.upsert({
          where: { organizationId }, update: { number, connectedAt: new Date(), wanted: true }, create: { organizationId, number, connectedAt: new Date(), wanted: true },
        });
      },
      onLoggedOut: async (organizationId) => {
        await this.prisma.waConnection.updateMany({ where: { organizationId }, data: { wanted: false, number: null, connectedAt: null } });
      },
    });
    // Reiniciou o servidor: religa sozinho quem já estava conectado
    const rows = await this.prisma.waConnection.findMany({ where: { wanted: true } }).catch(() => []);
    for (const r of rows) {
      if (await this.transport.hasSavedSession(r.organizationId)) void this.transport.connect(r.organizationId).catch((e: unknown) => this.logger.error(String(e)));
    }
  }

  // --- Conexão -----------------------------------------------------------------------------------

  async status(organizationId: string): Promise<WaStatus> {
    const s = this.transport.snapshot(organizationId);
    const row = s.state === 'connected' ? await this.prisma.waConnection.findUnique({ where: { organizationId } }) : null;
    return { ...s, connectedAt: row?.connectedAt?.toISOString() ?? null };
  }
  async connect(organizationId: string, userId: string): Promise<WaStatus> {
    try { await this.transport.connect(organizationId); } catch (e) {
      throw new ApiException(HttpStatus.SERVICE_UNAVAILABLE, 'SERVICE_UNAVAILABLE', e instanceof Error ? e.message : 'Não consegui falar com o WhatsApp.');
    }
    await this.audit.record({ organizationId, actorUserId: userId, action: 'whatsapp.connected', resourceType: 'whatsapp' });
    return this.status(organizationId);
  }
  async disconnect(organizationId: string, userId: string): Promise<WaStatus> {
    await this.transport.disconnect(organizationId);
    await this.prisma.waConnection.updateMany({ where: { organizationId }, data: { wanted: false, number: null, connectedAt: null } });
    await this.audit.record({ organizationId, actorUserId: userId, action: 'whatsapp.disconnected', resourceType: 'whatsapp' });
    return this.status(organizationId);
  }
  isConnected(organizationId: string): boolean { return this.transport.snapshot(organizationId).state === 'connected'; }

  // --- Chegada -----------------------------------------------------------------------------------

  private async inOrder<T>(key: string, job: () => Promise<T>): Promise<T> {
    const run = (this.queues.get(key) ?? Promise.resolve()).catch(() => undefined).then(job);
    this.queues.set(key, run);
    try { return await run; } finally { if (this.queues.get(key) === run) this.queues.delete(key); }
  }

  async receive(m: IncomingMessage): Promise<void> {
    const on = await this.prisma.organizationModule.count({ where: { organizationId: m.organizationId, moduleKey: 'crm', enabled: true } });
    if (!on) return;
    const phone = normalizePhone(m.phone) ?? '';
    const key = phoneKey(phone) ?? `L${m.jid.replace(/\D/g, '').slice(-11)}`;
    await this.inOrder(`${m.organizationId}:${key}`, () => this.store(m, phone, key));
  }

  private async store(m: IncomingMessage, phone: string, key: string): Promise<void> {
    const { organizationId } = m;
    if (await this.prisma.waMessage.findUnique({ where: { organizationId_waId: { organizationId, waId: m.waId } }, select: { id: true } })) return;
    let conversation = await this.prisma.waConversation.findUnique({ where: { organizationId_phoneKey: { organizationId, phoneKey: key } }, include: { lead: { select: { stage: true } } } });
    if (!conversation) {
      const memberId = phone ? await this.leads.memberByPhone(organizationId, key) : null;
      let leadId = memberId ? null : (await this.leads.openLeadByPhone(organizationId, phone ? key : null))?.id ?? null;
      // Número novo que chamou a academia é venda possível; quem a academia chamou pelo celular, não
      if (!memberId && !leadId && !m.fromMe) {
        leadId = (await this.prisma.lead.create({ data: { organizationId, name: (m.name || formatPhone(phone)).slice(0, 160), phone: phone || null, source: 'WHATSAPP' }, select: { id: true } })).id;
      }
      conversation = await this.prisma.waConversation.create({
        data: { organizationId, phone, phoneKey: key, jid: m.jid, name: m.fromMe ? null : m.name?.slice(0, 160) ?? null, memberId, leadId }, include: { lead: { select: { stage: true } } },
      });
    }
    const media = m.media ? await this.keepMedia(organizationId, m.media) : null;
    const body = m.text.trim();
    await this.prisma.waMessage.create({
      data: {
        organizationId, conversationId: conversation.id, waId: m.waId, direction: m.fromMe ? 'OUT' : 'IN', body, status: 'SENT', createdAt: m.at,
        mediaKind: m.media?.kind ?? null, mediaKey: media?.key ?? null, mediaMime: media?.mime ?? null, mediaName: m.media?.name?.slice(0, 160) ?? null,
      },
    });
    const optOut = !m.fromMe && isOptOutMessage(body);
    await this.prisma.waConversation.update({
      where: { id: conversation.id },
      data: {
        jid: m.jid, ...(!conversation.name && !m.fromMe && m.name ? { name: m.name.slice(0, 160) } : {}), ...(phone && !conversation.phone ? { phone } : {}),
        lastMessageAt: m.at > conversation.lastMessageAt ? m.at : conversation.lastMessageAt, lastPreview: preview(body || MEDIA_LABEL[m.media?.kind ?? ''] || ''), lastFromMe: m.fromMe,
        // Aluno escreveu de novo: a conversa encerrada volta para a fila
        ...(m.fromMe ? { unread: 0 } : { unread: { increment: 1 }, doneAt: null }), ...(optOut ? { optedOutAt: new Date() } : {}),
      },
    });
    if (m.fromMe) await this.answered(organizationId, conversation.leadId);
  }

  /** Alguém respondeu: o interessado sai de "Chegou agora". */
  private async answered(organizationId: string, leadId: string | null): Promise<void> {
    if (leadId) await this.prisma.lead.updateMany({ where: { id: leadId, organizationId, stage: 'NEW' }, data: { stage: 'TALKING', stageChangedAt: new Date() } });
  }

  private async keepMedia(organizationId: string, media: IncomingMedia): Promise<{ key: string; mime: string } | null> {
    const ext = EXT[media.mime];
    if (!ext || media.size > MEDIA_MAX) return null;
    try {
      const data = await media.download();
      if (data.length === 0 || data.length > MEDIA_MAX) return null;
      const key = `whatsapp/${organizationId}/${randomBytes(16).toString('hex')}.${ext}`;
      await this.storage.put(key, data);
      return { key, mime: media.mime };
    } catch (e) {
      this.logger.warn(`arquivo não baixado: ${e instanceof Error ? e.message : e}`);
      return null;
    }
  }

  private async delivery(organizationId: string, waId: string, status: DeliveryStatus): Promise<void> {
    const row = await this.prisma.waMessage.findUnique({ where: { organizationId_waId: { organizationId, waId } }, select: { id: true, status: true } });
    if (row && (status === 'FAILED' ? row.status === 'SENT' : STATUS_ORDER[status] > STATUS_ORDER[row.status])) {
      await this.prisma.waMessage.update({ where: { id: row.id }, data: { status, ...(status === 'FAILED' ? { error: 'O WhatsApp não entregou esta mensagem.' } : {}) } });
    }
  }

  // --- Leitura -----------------------------------------------------------------------------------

  private async views(organizationId: string, rows: ConversationRow[]): Promise<WaConversation[]> {
    const ids = [...new Set(rows.map((r) => r.memberId).filter((v): v is string => Boolean(v)))];
    const access = ids.length ? await this.access.summarize(organizationId, ids) : new Map<string, { status: string }>();
    return rows.map((r) => ({
      id: r.id, name: r.member ? r.member.socialName || r.member.fullName : r.lead?.name || r.name || formatPhone(r.phone), phone: r.phone,
      avatarUrl: r.member?.avatarUrl ?? null, memberId: r.memberId, leadId: r.leadId, leadStage: r.lead?.stage ?? null,
      accessStatus: r.memberId ? access.get(r.memberId)?.status ?? null : null,
      assigned: r.assignedUser ? { id: r.assignedUser.id, name: r.assignedUser.displayName || r.assignedUser.fullName } : null,
      done: r.doneAt !== null, unread: r.unread, lastMessageAt: r.lastMessageAt.toISOString(), lastPreview: r.lastPreview, lastFromMe: r.lastFromMe, optedOut: r.optedOutAt !== null,
    }));
  }

  async list(organizationId: string, userId: string, q: WaConversationQuery): Promise<WaConversationList> {
    const open = { organizationId, doneAt: null };
    const digits = (q.q ?? '').replace(/\D/g, '');
    const search: Prisma.WaConversationWhereInput = !q.q ? {} : { OR: [
      { name: { contains: q.q, mode: 'insensitive' } }, { member: { fullName: { contains: q.q, mode: 'insensitive' } } }, { member: { socialName: { contains: q.q, mode: 'insensitive' } } },
      { lead: { name: { contains: q.q, mode: 'insensitive' } } }, ...(digits.length >= 3 ? [{ phone: { contains: digits } }] : []),
    ] };
    const filter: Prisma.WaConversationWhereInput = q.filter === 'done' ? { organizationId, doneAt: { not: null } }
      : q.filter === 'unread' ? { ...open, unread: { gt: 0 } } : q.filter === 'mine' ? { ...open, assignedUserId: userId } : open;
    const [rows, openCount, unread, mine] = await Promise.all([
      // Buscando, procura em tudo: ninguém lembra se a conversa foi encerrada
      this.prisma.waConversation.findMany({ where: q.q ? { organizationId, ...search } : filter, orderBy: [{ lastMessageAt: 'desc' }, { id: 'desc' }], take: q.limit + 1, include: CONVERSATION_INCLUDE }),
      this.prisma.waConversation.count({ where: open }),
      this.prisma.waConversation.count({ where: { ...open, unread: { gt: 0 } } }),
      this.prisma.waConversation.count({ where: { ...open, assignedUserId: userId } }),
    ]);
    return { items: await this.views(organizationId, rows.slice(0, q.limit)), hasMore: rows.length > q.limit, counts: { open: openCount, unread, mine } };
  }

  private async row(organizationId: string, id: string): Promise<ConversationRow> {
    const row = await this.prisma.waConversation.findFirst({ where: { id, organizationId }, include: CONVERSATION_INCLUDE });
    if (!row) throw new ApiException(HttpStatus.NOT_FOUND, 'NOT_FOUND', 'Conversa não encontrada.');
    return row;
  }

  private message(r: MessageRow): WaMessage {
    return {
      id: r.id, direction: r.direction, body: r.body, status: r.status, error: r.error,
      media: r.mediaKind ? { kind: r.mediaKind as 'image', path: r.mediaKey ? this.urls.signedPath(r.id, undefined, 'wa-media') : null, name: r.mediaName } : null,
      author: r.author ? r.author.displayName || r.author.fullName : null, automatic: r.automationKey !== null, createdAt: r.createdAt.toISOString(),
    };
  }

  async thread(organizationId: string, id: string, q: WaThreadQuery): Promise<WaThread> {
    const conversation = await this.row(organizationId, id);
    const cursor = q.before ? await this.prisma.waMessage.findFirst({ where: { id: q.before, conversationId: id }, select: { createdAt: true, id: true } }) : null;
    const rows = await this.prisma.waMessage.findMany({
      where: { conversationId: id, ...(cursor ? { OR: [{ createdAt: { lt: cursor.createdAt } }, { createdAt: cursor.createdAt, id: { lt: cursor.id } }] } : {}) },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: q.limit + 1, include: MESSAGE_INCLUDE,
    });
    return {
      conversation: (await this.views(organizationId, [conversation]))[0]!, hasMore: rows.length > q.limit,
      messages: rows.slice(0, q.limit).reverse().map((r) => this.message(r)),
    };
  }

  /** O que a recepção precisa saber sem sair da conversa. Valor só para quem cuida de cobrança. */
  async context(organizationId: string, id: string, canSeeMoney: boolean): Promise<WaContext> {
    let row = await this.row(organizationId, id);
    if (!row.memberId) {
      // Virou aluno depois que a conversa começou
      const memberId = await this.leads.memberByPhone(organizationId, row.phone ? row.phoneKey : null);
      if (memberId) { await this.prisma.waConversation.update({ where: { id }, data: { memberId } }); row = await this.row(organizationId, id); }
    }
    const lead = row.leadId ? await this.prisma.lead.findFirst({ where: { id: row.leadId, organizationId, deletedAt: null }, include: LEAD_INCLUDE }) : null;
    let member: WaContext['member'] = null;
    if (row.member) {
      const memberId = row.member.id;
      const [access, charges, visit] = await Promise.all([
        this.access.summarize(organizationId, [memberId]),
        canSeeMoney ? this.prisma.charge.findMany({ where: { organizationId, memberId, status: 'OPEN' }, orderBy: { dueDate: 'asc' }, take: 6 }) : [],
        this.prisma.auditLog.findFirst({ where: { organizationId, resourceType: 'member', resourceId: memberId, action: { in: ['access.check_in', 'access.manual_override'] } }, orderBy: { createdAt: 'desc' }, select: { createdAt: true } }),
      ]);
      const a = access.get(memberId);
      member = {
        id: memberId, name: row.member.socialName || row.member.fullName, status: a?.status ?? 'NO_PLAN', reason: a?.reason ?? '', allowed: a?.allowed ?? false,
        planName: a?.planName ?? null, dueDate: a?.dueDate ?? null, lastVisitAt: visit?.createdAt.toISOString() ?? null,
        openCharges: charges.map((c) => ({ id: c.id, description: c.description, amountCents: c.amountCents, dueDate: dateColumnToBusinessDate(c.dueDate) })),
      };
    }
    return { member, lead: lead ? serializeLead(lead) : null };
  }

  async unread(organizationId: string): Promise<{ unread: number }> {
    return { unread: await this.prisma.waConversation.count({ where: { organizationId, doneAt: null, unread: { gt: 0 } } }) };
  }
  async markRead(organizationId: string, id: string): Promise<void> {
    await this.prisma.waConversation.updateMany({ where: { id, organizationId }, data: { unread: 0 } });
  }
  async team(organizationId: string): Promise<{ items: { id: string; name: string }[] }> {
    const rows = await this.prisma.user.findMany({
      where: { organizationId, deletedAt: null, status: 'ACTIVE', role: { rolePermissions: { some: { permission: { key: 'crm.write' } } } } },
      select: { id: true, fullName: true, displayName: true }, orderBy: { fullName: 'asc' },
    });
    return { items: rows.map((r) => ({ id: r.id, name: r.displayName || r.fullName })) };
  }

  async update(organizationId: string, id: string, input: UpdateWaConversationInput): Promise<WaConversation> {
    await this.row(organizationId, id);
    await this.leads.assertStaff(organizationId, input.assignedUserId);
    if (input.memberId && !(await this.prisma.member.count({ where: { id: input.memberId, organizationId, deletedAt: null } }))) {
      throw new ApiException(HttpStatus.NOT_FOUND, 'NOT_FOUND', 'Aluno não encontrado.');
    }
    await this.prisma.waConversation.update({
      where: { id },
      data: {
        ...(input.done !== undefined ? { doneAt: input.done ? new Date() : null, ...(input.done ? { unread: 0 } : {}) } : {}),
        ...(input.assignedUserId !== undefined ? { assignedUserId: input.assignedUserId } : {}),
        ...(input.optedOut !== undefined ? { optedOutAt: input.optedOut ? new Date() : null } : {}), ...(input.memberId !== undefined ? { memberId: input.memberId } : {}),
      },
    });
    return (await this.views(organizationId, [await this.row(organizationId, id)]))[0]!;
  }

  /** Abre (ou acha) a conversa com um aluno ou interessado, sem mandar nada. */
  async start(organizationId: string, target: { memberId?: string; leadId?: string }): Promise<WaConversation> {
    const person = target.memberId
      ? await this.prisma.member.findFirst({ where: { id: target.memberId, organizationId, deletedAt: null }, select: { phone: true, fullName: true } }).then((m) => m && { phone: m.phone, name: m.fullName })
      : await this.prisma.lead.findFirst({ where: { id: target.leadId, organizationId, deletedAt: null }, select: { phone: true, name: true } });
    if (!person) throw new ApiException(HttpStatus.NOT_FOUND, 'NOT_FOUND', 'Cadastro não encontrado.');
    const phone = normalizePhone(person.phone);
    const key = phoneKey(person.phone);
    if (!phone || !key) throw new ApiException(HttpStatus.CONFLICT, 'CONFLICT', 'Este cadastro está sem telefone com DDD.');
    const row = await this.ensureConversation(organizationId, { phone, key, name: person.name, memberId: target.memberId ?? null, leadId: target.leadId ?? null });
    return (await this.views(organizationId, [row]))[0]!;
  }

  async ensureConversation(organizationId: string, p: { phone: string; key: string; name: string; memberId: string | null; leadId: string | null }): Promise<ConversationRow> {
    return this.inOrder(`${organizationId}:${p.key}`, async () => {
      const found = await this.prisma.waConversation.findUnique({ where: { organizationId_phoneKey: { organizationId, phoneKey: p.key } }, include: CONVERSATION_INCLUDE });
      if (!found) {
        return this.prisma.waConversation.create({
          data: { organizationId, phone: p.phone, phoneKey: p.key, name: p.name.slice(0, 160), memberId: p.memberId, leadId: p.leadId }, include: CONVERSATION_INCLUDE,
        });
      }
      if ((p.memberId && !found.memberId) || (p.leadId && !found.leadId)) {
        return this.prisma.waConversation.update({
          where: { id: found.id }, data: { memberId: found.memberId ?? p.memberId, leadId: found.leadId ?? p.leadId }, include: CONVERSATION_INCLUDE,
        });
      }
      return found;
    });
  }

  // --- Envio -------------------------------------------------------------------------------------

  async note(organizationId: string, userId: string, id: string, body: string): Promise<WaMessage> {
    await this.row(organizationId, id);
    return this.message(await this.prisma.waMessage.create({ data: { organizationId, conversationId: id, direction: 'NOTE', body, authorUserId: userId }, include: MESSAGE_INCLUDE }));
  }

  /** Grava antes de enviar: se não sair, a mensagem fica na conversa marcada como não enviada, com o motivo. */
  async send(organizationId: string, id: string, body: string,
    options: { userId?: string; automationKey?: string; media?: OutgoingMedia } = {}): Promise<WaMessage> {
    const conversation = await this.row(organizationId, id);
    let mediaKey: string | null = null;
    if (options.media) {
      mediaKey = `whatsapp/${organizationId}/${randomBytes(16).toString('hex')}.${EXT[options.media.mime]}`;
      await this.storage.put(mediaKey, options.media.data);
    }
    const kind = options.media ? (options.media.mime.startsWith('image/') ? 'image' : 'document') : null;
    const pending = await this.prisma.waMessage.create({
      data: {
        organizationId, conversationId: id, direction: 'OUT', body, status: 'PENDING', authorUserId: options.userId ?? null, automationKey: options.automationKey ?? null,
        mediaKind: kind, mediaKey, mediaMime: options.media?.mime ?? null, mediaName: options.media?.name.slice(0, 160) ?? null,
      },
    });
    let failure: WaSendError | null = null;
    let sent: { waId: string; jid: string } | null = null;
    try {
      if (!conversation.phone && !conversation.jid) throw new WaSendError('no_whatsapp', 'Não há número nesta conversa.');
      sent = await this.transport.send(organizationId, { phone: conversation.phone, jid: conversation.jid }, body, { media: options.media, human: Boolean(options.automationKey) });
    } catch (e) {
      failure = e instanceof WaSendError ? e : new WaSendError('failed', 'Não consegui enviar. Tente de novo.');
    }
    const row = await this.prisma.waMessage.update({
      where: { id: pending.id }, data: sent ? { status: 'SENT', waId: sent.waId } : { status: 'FAILED', error: failure!.message.slice(0, 300) }, include: MESSAGE_INCLUDE,
    });
    await this.prisma.waConversation.update({
      where: { id },
      data: {
        lastMessageAt: row.createdAt, lastPreview: preview(body || MEDIA_LABEL[kind ?? ''] || ''), lastFromMe: true, ...(sent ? { jid: sent.jid } : {}),
        // Quem responde assume a conversa; o aviso automático não mexe na fila de ninguém
        ...(options.userId ? { unread: 0, doneAt: null, ...(conversation.assignedUserId ? {} : { assignedUserId: options.userId }) } : {}),
      },
    });
    if (sent && options.userId) await this.answered(organizationId, conversation.leadId);
    if (failure && options.automationKey) throw failure;
    return this.message(row);
  }

  async sendUpload(organizationId: string, userId: string, id: string, data: Buffer, declared: string, name: string, caption: string): Promise<WaMessage> {
    const bad = (message: string) => new ApiException(HttpStatus.BAD_REQUEST, 'VALIDATION_ERROR', message, [{ field: 'file', code: 'invalid_file', message }]);
    if (!Buffer.isBuffer(data) || data.length === 0) throw bad('Escolha uma foto (JPG, PNG, WebP) ou um PDF.');
    if (data.length > WA_UPLOAD_MAX_BYTES) throw bad('O arquivo passa de 10 MB.');
    const isPdf = data.subarray(0, 5).toString('latin1') === '%PDF-';
    const mime = isPdf ? 'application/pdf' : sniffMediaType(data);
    if (!mime || mime !== declared || !EXT[mime]) throw bad('Esse arquivo não é uma foto nem um PDF de verdade.');
    const clean = name.replace(/[^\p{L}\p{N} ._()-]/gu, '').trim().slice(0, 120) || `arquivo.${EXT[mime]}`;
    return this.send(organizationId, id, caption.trim().slice(0, 1000), { userId, media: { data, mime, name: clean } });
  }

  async findMedia(messageId: string): Promise<{ path: string; mime: string; name: string | null } | null> {
    const row = await this.prisma.waMessage.findUnique({ where: { id: messageId }, select: { mediaKey: true, mediaMime: true, mediaName: true } });
    return row?.mediaKey && row.mediaMime ? { path: this.storage.pathOf(row.mediaKey), mime: row.mediaMime, name: row.mediaName } : null;
  }

  // --- Respostas prontas -------------------------------------------------------------------------

  async quickReplies(organizationId: string): Promise<{ items: WaQuickReply[] }> {
    return { items: await this.prisma.waQuickReply.findMany({ where: { organizationId }, orderBy: { title: 'asc' }, select: { id: true, title: true, body: true } }) };
  }
  async saveQuickReply(organizationId: string, id: string | null, input: SaveQuickReplyInput): Promise<WaQuickReply> {
    const select = { id: true, title: true, body: true } as const;
    if (!id) return this.prisma.waQuickReply.create({ data: { organizationId, ...input }, select });
    if (!(await this.prisma.waQuickReply.count({ where: { id, organizationId } }))) throw new ApiException(HttpStatus.NOT_FOUND, 'NOT_FOUND', 'Resposta não encontrada.');
    return this.prisma.waQuickReply.update({ where: { id }, data: input, select });
  }
  async removeQuickReply(organizationId: string, id: string): Promise<void> { await this.prisma.waQuickReply.deleteMany({ where: { id, organizationId } }); }
}
