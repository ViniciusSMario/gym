import { createHash, randomBytes } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma, type AccessCommandType, type AccessDevice as DeviceRow } from '@prisma/client';
import {
  BRIDGE_OFFLINE_AFTER_SECONDS, ENROLL_TTL_SECONDS, PAIRING_PREFIX, RELEASE_TTL_SECONDS, normalizePhone, phoneKey,
  type AccessCommandView, type AccessCredentials, type AccessDevice, type AccessPersonKind, type BridgeCommand, type BridgeCommandResult,
  type CreateAccessDeviceInput, type EnrollCredentialInput, type PairedAccessDevice, type ReleaseTurnstileInput,
  type TurnstileEvent, type UpdateAccessDeviceInput,
} from '@shapeiro/contracts';
import { ApiException } from '../../common/exceptions/api.exception';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';

/** Longe dos números que já existem no equipamento (o 1 costuma ser o administrador dele). */
const FIRST_NUMBER = 100_001;
export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');
const iso = (d: Date | null) => (d ? d.toISOString() : null);
const notFound = (message: string) => new ApiException(HttpStatus.NOT_FOUND, 'NOT_FOUND', message);
const conflict = (message: string) => new ApiException(HttpStatus.CONFLICT, 'CONFLICT', message);

export interface PersonRef { memberId?: string; userId?: string; name: string }

@Injectable()
export class TurnstileService {
  /** Acorda a ponte que está esperando ordem; sem ninguém esperando, a ordem fica no banco. */
  private readonly wake = new EventEmitter().setMaxListeners(0);

  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  // --- Aparelhos -------------------------------------------------------------------------------

  isOnline(row: Pick<DeviceRow, 'lastSeenAt'>, now = Date.now()): boolean {
    return row.lastSeenAt !== null && now - row.lastSeenAt.getTime() < BRIDGE_OFFLINE_AFTER_SECONDS * 1000;
  }

  private view(row: DeviceRow, peopleCount: number): AccessDevice {
    const bridgeOnline = this.isOnline(row);
    return {
      id: row.id, name: row.name, kind: row.kind, entrySide: row.entrySide === 'anticlockwise' ? 'anticlockwise' : 'clockwise',
      enabled: row.enabled, bridgeOnline, deviceOnline: bridgeOnline ? row.deviceOnline : null,
      neverConnected: row.lastSeenAt === null, lastSeenAt: iso(row.lastSeenAt), deviceInfo: row.deviceInfo, peopleCount,
    };
  }

  private peopleCount(organizationId: string): Promise<number> {
    return this.prisma.accessIdentity.count({ where: { organizationId, OR: [{ faceAt: { not: null } }, { cardNumber: { not: null } }] } });
  }

  async list(organizationId: string): Promise<{ items: AccessDevice[] }> {
    const [rows, people] = await Promise.all([
      this.prisma.accessDevice.findMany({ where: { organizationId, deletedAt: null }, orderBy: { createdAt: 'asc' } }),
      this.peopleCount(organizationId),
    ]);
    return { items: rows.map((r) => this.view(r, people)) };
  }

  private async device(organizationId: string, id: string): Promise<DeviceRow> {
    const row = await this.prisma.accessDevice.findFirst({ where: { id, organizationId, deletedAt: null } });
    if (!row) throw notFound('Catraca não encontrada.');
    return row;
  }

  private newToken(apiUrl: string): { token: string; pairingCode: string } {
    const token = randomBytes(32).toString('base64url');
    return { token, pairingCode: PAIRING_PREFIX + Buffer.from(JSON.stringify({ u: apiUrl, t: token }), 'utf8').toString('base64url') };
  }

  async create(organizationId: string, unitId: string | null, userId: string, input: CreateAccessDeviceInput, apiUrl: string): Promise<PairedAccessDevice> {
    const unit = await this.prisma.unit.findFirst({
      where: { organizationId, deletedAt: null, isActive: true, ...(unitId ? { id: unitId } : {}) }, orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }], select: { id: true },
    });
    if (!unit) throw notFound('Academia sem endereço ativo.');
    const { token, pairingCode } = this.newToken(apiUrl);
    const row = await this.prisma.accessDevice.create({
      data: { organizationId, unitId: unit.id, name: input.name, kind: input.kind, entrySide: input.entrySide, tokenHash: hashToken(token) },
    });
    await this.audit.record({ organizationId, unitId: unit.id, actorUserId: userId, action: 'turnstile.created', resourceType: 'access_device', resourceId: row.id, metadata: { name: row.name, kind: row.kind } });
    return { device: this.view(row, await this.peopleCount(organizationId)), pairingCode };
  }

  async renewPairing(organizationId: string, userId: string, id: string, apiUrl: string): Promise<PairedAccessDevice> {
    await this.device(organizationId, id);
    const { token, pairingCode } = this.newToken(apiUrl);
    const row = await this.prisma.accessDevice.update({ where: { id }, data: { tokenHash: hashToken(token), lastSeenAt: null, deviceOnline: null } });
    await this.audit.record({ organizationId, unitId: row.unitId, actorUserId: userId, action: 'turnstile.pairing_renewed', resourceType: 'access_device', resourceId: id });
    return { device: this.view(row, await this.peopleCount(organizationId)), pairingCode };
  }

  async update(organizationId: string, userId: string, id: string, input: UpdateAccessDeviceInput): Promise<AccessDevice> {
    await this.device(organizationId, id);
    const row = await this.prisma.accessDevice.update({ where: { id }, data: input });
    this.wake.emit(id);
    await this.audit.record({ organizationId, unitId: row.unitId, actorUserId: userId, action: 'turnstile.updated', resourceType: 'access_device', resourceId: id, metadata: { ...input } });
    return this.view(row, await this.peopleCount(organizationId));
  }

  async remove(organizationId: string, userId: string, id: string): Promise<void> {
    const row = await this.device(organizationId, id);
    await this.prisma.accessDevice.update({
      where: { id }, data: { deletedAt: new Date(), enabled: false, tokenHash: `removida:${randomBytes(16).toString('hex')}` },
    });
    this.wake.emit(id);
    await this.audit.record({ organizationId, unitId: row.unitId, actorUserId: userId, action: 'turnstile.removed', resourceType: 'access_device', resourceId: id, metadata: { name: row.name } });
  }

  // --- Ordens ----------------------------------------------------------------------------------

  private async push(device: Pick<DeviceRow, 'id' | 'organizationId'>, type: AccessCommandType, payload: BridgeCommand['payload'],
    userId: string | null, ttlSeconds: number | null): Promise<string> {
    const row = await this.prisma.accessCommand.create({
      data: {
        organizationId: device.organizationId, deviceId: device.id, type, payload: payload as Prisma.InputJsonValue, createdByUserId: userId,
        expiresAt: ttlSeconds === null ? null : new Date(Date.now() + ttlSeconds * 1000),
      },
      select: { id: true },
    });
    this.wake.emit(device.id);
    return row.id;
  }

  async command(organizationId: string, id: string): Promise<AccessCommandView> {
    const row = await this.prisma.accessCommand.findFirst({ where: { id, organizationId } });
    if (!row) throw notFound('Ordem não encontrada.');
    const late = row.expiresAt !== null && row.expiresAt.getTime() + 3000 < Date.now() && (row.status === 'PENDING' || row.status === 'SENT');
    return { id: row.id, status: late ? 'EXPIRED' : row.status, error: row.error };
  }

  /** Próxima ordem da ponte; espera até `waitMs` se não houver nenhuma. Ordem vencida nunca sai. */
  async nextCommand(deviceId: string, waitMs: number, aborted: AbortSignal): Promise<BridgeCommand | null> {
    const until = Date.now() + waitMs;
    for (;;) {
      const now = new Date();
      await this.prisma.accessCommand.updateMany({
        where: { deviceId, status: { in: ['PENDING', 'SENT'] }, expiresAt: { lt: now } }, data: { status: 'EXPIRED', finishedAt: now },
      });
      const next = await this.prisma.accessCommand.findFirst({ where: { deviceId, status: 'PENDING' }, orderBy: { createdAt: 'asc' } });
      if (next) {
        const taken = await this.prisma.accessCommand.updateMany({ where: { id: next.id, status: 'PENDING' }, data: { status: 'SENT' } });
        if (taken.count === 1) return { id: next.id, type: next.type, payload: next.payload as BridgeCommand['payload'], expiresAt: iso(next.expiresAt) };
        continue;
      }
      const left = until - Date.now();
      if (left <= 0 || aborted.aborted) return null;
      await new Promise<void>((done) => {
        const finish = () => { clearTimeout(timer); this.wake.off(deviceId, finish); aborted.removeEventListener('abort', finish); done(); };
        const timer = setTimeout(finish, left);
        this.wake.once(deviceId, finish);
        aborted.addEventListener('abort', finish, { once: true });
      });
    }
  }

  async finishCommand(device: DeviceRow, id: string, result: BridgeCommandResult): Promise<void> {
    const row = await this.prisma.accessCommand.findFirst({ where: { id, deviceId: device.id, status: { in: ['SENT', 'EXPIRED'] } } });
    if (!row) return;
    const payload = row.payload as BridgeCommand['payload'];
    let error = result.ok ? null : result.error ?? 'A catraca não executou.';
    const number = payload.number;
    if (result.ok && number !== undefined && (row.type === 'ENROLL_FACE' || row.type === 'ENROLL_CARD')) {
      const identity = await this.prisma.accessIdentity.findUnique({ where: { organizationId_number: { organizationId: device.organizationId, number } } });
      if (!identity) error = 'O cadastro desta pessoa foi apagado.';
      else if (row.type === 'ENROLL_FACE') await this.prisma.accessIdentity.update({ where: { id: identity.id }, data: { faceAt: new Date() } });
      else if (!result.cardNumber) error = 'A catraca não informou o número do cartão.';
      else {
        const other = await this.prisma.accessIdentity.findFirst({ where: { organizationId: device.organizationId, cardNumber: result.cardNumber, NOT: { id: identity.id } } });
        if (other) error = 'Este cartão já é de outra pessoa.';
        else await this.prisma.accessIdentity.update({ where: { id: identity.id }, data: { cardNumber: result.cardNumber, cardAt: new Date() } });
      }
      if (!error && identity) {
        await this.audit.record({
          organizationId: device.organizationId, unitId: device.unitId, actorUserId: row.createdByUserId, action: 'turnstile.credential_enrolled',
          resourceType: identity.memberId ? 'member' : 'user', resourceId: identity.memberId ?? identity.userId, metadata: { type: row.type === 'ENROLL_FACE' ? 'face' : 'card' },
        });
      }
    }
    await this.prisma.accessCommand.update({ where: { id }, data: { status: error ? 'FAILED' : 'DONE', error: error?.slice(0, 300) ?? null, finishedAt: new Date() } });
  }

  /** Liberação avulsa pela recepção: visitante, entrega, ajuda. Fica no histórico com o nome e quem liberou. */
  async release(organizationId: string, userId: string, id: string, input: ReleaseTurnstileInput): Promise<AccessCommandView> {
    const device = await this.device(organizationId, id);
    if (!device.enabled) throw conflict('Esta catraca está desligada no sistema.');
    if (!this.isOnline(device)) throw conflict('A catraca está fora do ar. Confira se o computador da ponte está ligado.');
    const commandId = await this.push(device, 'RELEASE', { name: input.name, message: 'Pode passar' }, userId, RELEASE_TTL_SECONDS);
    const now = new Date();
    await this.prisma.turnstileEvent.create({
      data: {
        organizationId, deviceId: id, externalId: `balcao-${commandId}`, person: 'VISITOR', personName: input.name, method: 'DESK',
        allowed: true, reason: input.reason, at: now, countedAt: now,
      },
    });
    await this.audit.record({ organizationId, unitId: device.unitId, actorUserId: userId, action: 'turnstile.released', resourceType: 'access_device', resourceId: id, metadata: { name: input.name, reason: input.reason } });
    if (input.reason === 'VISITOR') await this.visitorBecomesLead(organizationId, userId, input);
    return this.command(organizationId, commandId);
  }

  /** Visitante que entrou para conhecer é venda possível: cai no funil em "Veio conhecer". */
  private async visitorBecomesLead(organizationId: string, userId: string, input: ReleaseTurnstileInput): Promise<void> {
    const crm = await this.prisma.organizationModule.count({ where: { organizationId, moduleKey: 'crm', enabled: true } });
    if (!crm) return;
    const key = phoneKey(input.phone);
    const open = key ? (await this.prisma.lead.findMany({
      where: { organizationId, deletedAt: null, phone: { not: null }, stage: { notIn: ['WON', 'LOST'] } }, select: { id: true, phone: true },
    })).find((l) => phoneKey(l.phone) === key) : undefined;
    if (open) {
      await this.prisma.lead.update({ where: { id: open.id }, data: { stage: 'VISITED', stageChangedAt: new Date() } });
      return;
    }
    await this.prisma.lead.create({
      data: { organizationId, name: input.name, phone: normalizePhone(input.phone), source: 'WALK_IN', stage: 'VISITED', createdByUserId: userId },
    });
  }

  async releaseAfterDeskCheckIn(organizationId: string, memberId: string, userId: string): Promise<{ name: string; released: boolean } | null> {
    const devices = await this.prisma.accessDevice.findMany({ where: { organizationId, deletedAt: null, enabled: true }, orderBy: { createdAt: 'asc' } });
    const first = devices[0];
    if (!first) return null;
    const device = devices.find((d) => this.isOnline(d) && d.deviceOnline !== false);
    if (!device) return { name: first.name, released: false };
    const member = await this.prisma.member.findFirst({ where: { id: memberId, organizationId }, select: { fullName: true, socialName: true } });
    await this.push(device, 'RELEASE', { name: member?.socialName || member?.fullName || 'Aluno', message: 'Pode passar' }, userId, RELEASE_TTL_SECONDS);
    return { name: device.name, released: true };
  }

  // --- Quem passa: rosto e cartão ----------------------------------------------------------------

  async person(organizationId: string, kind: AccessPersonKind, id: string): Promise<PersonRef> {
    if (kind === 'member') {
      const m = await this.prisma.member.findFirst({ where: { id, organizationId, deletedAt: null }, select: { fullName: true, socialName: true } });
      if (!m) throw notFound('Aluno não encontrado.');
      return { memberId: id, name: m.socialName || m.fullName };
    }
    const u = await this.prisma.user.findFirst({ where: { id, organizationId, deletedAt: null }, select: { fullName: true, displayName: true } });
    if (!u) throw notFound('Pessoa da equipe não encontrada.');
    return { userId: id, name: u.displayName || u.fullName };
  }

  private findIdentity(organizationId: string, ref: PersonRef) {
    return this.prisma.accessIdentity.findFirst({ where: { organizationId, ...(ref.memberId ? { memberId: ref.memberId } : { userId: ref.userId }) } });
  }

  async credentials(organizationId: string, kind: AccessPersonKind, id: string): Promise<AccessCredentials> {
    const row = await this.findIdentity(organizationId, await this.person(organizationId, kind, id));
    return { number: row?.number ?? null, faceAt: iso(row?.faceAt ?? null), cardNumber: row?.cardNumber ?? null, cardAt: iso(row?.cardAt ?? null) };
  }

  private async ensureIdentity(organizationId: string, ref: PersonRef) {
    const existing = await this.findIdentity(organizationId, ref);
    if (existing) return existing;
    for (let attempt = 0; ; attempt += 1) {
      const top = await this.prisma.accessIdentity.aggregate({ where: { organizationId }, _max: { number: true } });
      try {
        return await this.prisma.accessIdentity.create({
          data: { organizationId, number: Math.max(FIRST_NUMBER - 1, top._max.number ?? 0) + 1 + attempt, memberId: ref.memberId ?? null, userId: ref.userId ?? null },
        });
      } catch (error) {
        // Duas recepções cadastrando ao mesmo tempo: pega o próximo número
        if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') || attempt >= 5) throw error;
        const raced = await this.findIdentity(organizationId, ref);
        if (raced) return raced;
      }
    }
  }

  async enroll(organizationId: string, userId: string, kind: AccessPersonKind, id: string, input: EnrollCredentialInput): Promise<AccessCommandView> {
    const ref = await this.person(organizationId, kind, id);
    const device = await this.device(organizationId, input.deviceId);
    if (device.kind === 'RELAY') throw conflict('Nesta catraca não dá para cadastrar por aqui. Use o QR do app ou um cartão lido no leitor da recepção.');
    if (!this.isOnline(device)) throw conflict('A catraca está fora do ar. Confira se o computador da ponte está ligado.');
    const busy = await this.prisma.accessCommand.count({
      where: { deviceId: device.id, type: { in: ['ENROLL_FACE', 'ENROLL_CARD'] }, status: { in: ['PENDING', 'SENT'] }, expiresAt: { gt: new Date() } },
    });
    if (busy > 0) throw conflict('A catraca já está cadastrando outra pessoa. Espere terminar.');
    const identity = await this.ensureIdentity(organizationId, ref);
    const commandId = await this.push(device, input.type === 'face' ? 'ENROLL_FACE' : 'ENROLL_CARD', { number: identity.number, name: ref.name }, userId, ENROLL_TTL_SECONDS);
    return this.command(organizationId, commandId);
  }

  async setCard(organizationId: string, userId: string, kind: AccessPersonKind, id: string, cardNumber: string): Promise<AccessCredentials> {
    const ref = await this.person(organizationId, kind, id);
    const clean = cardNumber.replace(/^0+(?=\d)/, '');
    const owner = await this.prisma.accessIdentity.findUnique({ where: { organizationId_cardNumber: { organizationId, cardNumber: clean } } });
    if (owner && (ref.memberId ? owner.memberId !== ref.memberId : owner.userId !== ref.userId)) throw conflict('Este cartão já é de outra pessoa.');
    const identity = await this.ensureIdentity(organizationId, ref);
    await this.prisma.accessIdentity.update({ where: { id: identity.id }, data: { cardNumber: clean, cardAt: new Date() } });
    await this.audit.record({ organizationId, actorUserId: userId, action: 'turnstile.credential_enrolled', resourceType: kind, resourceId: id, metadata: { type: 'card' } });
    return this.credentials(organizationId, kind, id);
  }

  /** Apaga rosto e cartão aqui e manda cada catraca apagar também (mesmo que ela só volte amanhã). */
  async forget(organizationId: string, userId: string | null, identity: { id: string; number: number; memberId: string | null; userId: string | null }, why: string): Promise<void> {
    const devices = await this.prisma.accessDevice.findMany({ where: { organizationId, deletedAt: null, kind: { not: 'RELAY' } }, select: { id: true, organizationId: true } });
    await this.prisma.accessIdentity.update({ where: { id: identity.id }, data: { faceAt: null, cardNumber: null, cardAt: null } });
    for (const d of devices) await this.push(d, 'FORGET', { number: identity.number }, userId, null);
    await this.audit.record({
      organizationId, actorUserId: userId, action: 'turnstile.credential_removed', resourceType: identity.memberId ? 'member' : 'user',
      resourceId: identity.memberId ?? identity.userId, metadata: { why },
    });
  }

  async removeCredentials(organizationId: string, userId: string, kind: AccessPersonKind, id: string): Promise<AccessCredentials> {
    const identity = await this.findIdentity(organizationId, await this.person(organizationId, kind, id));
    if (identity) await this.forget(organizationId, userId, identity, 'pedido na recepção');
    return this.credentials(organizationId, kind, id);
  }

  // --- Histórico ---------------------------------------------------------------------------------

  async events(organizationId: string, limit: number): Promise<{ items: TurnstileEvent[] }> {
    const rows = await this.prisma.turnstileEvent.findMany({
      where: { organizationId }, orderBy: [{ at: 'desc' }, { id: 'desc' }], take: limit, include: { device: { select: { name: true } } },
    });
    const ids = [...new Set(rows.map((r) => r.memberId).filter((v): v is string => Boolean(v)))];
    const members = ids.length ? await this.prisma.member.findMany({ where: { organizationId, id: { in: ids } }, select: { id: true, fullName: true, socialName: true, avatarUrl: true } }) : [];
    const byId = new Map(members.map((m) => [m.id, m]));
    return {
      items: rows.map((r) => {
        const m = r.memberId ? byId.get(r.memberId) : undefined;
        return {
          id: r.id, deviceName: r.device.name, person: r.person, memberId: r.memberId, name: m ? m.socialName || m.fullName : r.personName,
          avatarUrl: m?.avatarUrl ?? null, method: r.method, allowed: r.allowed, reason: r.reason, accessStatus: r.accessStatus, passed: r.passed,
          offline: r.offline, at: r.at.toISOString(),
        };
      }),
    };
  }
}
