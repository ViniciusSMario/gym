import { HttpStatus, Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { normalizePhone, phoneKey, type CreateLeadInput, type Lead, type LeadBoard, type UpdateLeadInput } from '@shapeiro/contracts';
import { ApiException } from '../../common/exceptions/api.exception';
import { businessDateOf, startOfBusinessDay } from '../../common/utils/business-time';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';

const DAY = 86_400_000;
export const LEAD_INCLUDE = {
  assignedUser: { select: { id: true, fullName: true, displayName: true } },
  conversations: { select: { id: true }, take: 1, orderBy: { lastMessageAt: 'desc' } },
} satisfies Prisma.LeadInclude;
export type LeadRow = Prisma.LeadGetPayload<{ include: typeof LEAD_INCLUDE }>;
const iso = (d: Date | null) => (d ? d.toISOString() : null);

export function serializeLead(r: LeadRow): Lead {
  return {
    id: r.id, name: r.name, phone: r.phone, source: r.source, stage: r.stage, interest: r.interest, notes: r.notes, trialAt: iso(r.trialAt),
    lostReason: r.lostReason, memberId: r.memberId, conversationId: r.conversations[0]?.id ?? null,
    assigned: r.assignedUser ? { id: r.assignedUser.id, name: r.assignedUser.displayName || r.assignedUser.fullName } : null,
    stageChangedAt: r.stageChangedAt.toISOString(), createdAt: r.createdAt.toISOString(),
  };
}

@Injectable()
export class LeadsService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  /** Aluno com este WhatsApp. Entre irmãos com o mesmo número, vale quem tem plano em vigor. */
  async memberByPhone(organizationId: string, key: string | null): Promise<string | null> {
    if (!key) return null;
    const rows = await this.prisma.$queryRaw<{ id: string; phone: string }[]>`
      SELECT m.id, m.phone FROM members m
      WHERE m.organization_id = ${organizationId} AND m.deleted_at IS NULL AND m.phone IS NOT NULL
        AND right(regexp_replace(m.phone, '[^0-9]', '', 'g'), 8) = right(${key}, 8)
      ORDER BY EXISTS (SELECT 1 FROM subscriptions s WHERE s.member_id = m.id AND s.deleted_at IS NULL AND s.status IN ('ACTIVE', 'PAST_DUE', 'FROZEN')) DESC, m.created_at ASC
      LIMIT 20`;
    return rows.find((r) => phoneKey(r.phone) === key)?.id ?? null;
  }

  async openLeadByPhone(organizationId: string, key: string | null): Promise<{ id: string } | null> {
    if (!key) return null;
    const rows = await this.prisma.lead.findMany({
      where: { organizationId, deletedAt: null, phone: { endsWith: key.slice(-4) }, stage: { notIn: ['WON', 'LOST'] } }, select: { id: true, phone: true },
    });
    return rows.find((r) => phoneKey(r.phone) === key) ?? null;
  }

  async get(organizationId: string, id: string): Promise<LeadRow> {
    const row = await this.prisma.lead.findFirst({ where: { id, organizationId, deletedAt: null }, include: LEAD_INCLUDE });
    if (!row) throw new ApiException(HttpStatus.NOT_FOUND, 'NOT_FOUND', 'Interessado não encontrado.');
    return row;
  }

  /**
   * "Matriculou" não depende de ninguém lembrar de arrastar o cartão: quem comprou plano depois de
   * aparecer no funil (ligado ao cadastro ou com o mesmo telefone) vira venda sozinho.
   */
  async syncWon(organizationId: string): Promise<number> {
    const open = await this.prisma.lead.findMany({ where: { organizationId, deletedAt: null, stage: { not: 'WON' } }, select: { id: true, phone: true, memberId: true, createdAt: true } });
    let won = 0;
    for (const lead of open) {
      const memberId = lead.memberId ?? await this.memberByPhone(organizationId, phoneKey(lead.phone));
      if (!memberId) continue;
      const sale = await this.prisma.subscription.findFirst({
        where: { organizationId, memberId, deletedAt: null, status: { not: 'PENDING' }, createdAt: { gte: lead.createdAt } }, orderBy: { createdAt: 'asc' }, select: { createdAt: true },
      });
      if (!sale) continue;
      await this.prisma.$transaction([
        this.prisma.lead.update({ where: { id: lead.id }, data: { stage: 'WON', memberId, lostReason: null, stageChangedAt: sale.createdAt } }),
        this.prisma.waConversation.updateMany({ where: { organizationId, leadId: lead.id, memberId: null }, data: { memberId } }),
      ]);
      await this.audit.record({ organizationId, action: 'lead.stage_changed', resourceType: 'lead', resourceId: lead.id, metadata: { to: 'WON', memberId } });
      won += 1;
    }
    return won;
  }

  async board(organizationId: string): Promise<LeadBoard> {
    await this.syncWon(organizationId);
    const org = await this.prisma.organization.findUnique({ where: { id: organizationId }, select: { timezone: true } });
    const tz = org?.timezone ?? 'America/Sao_Paulo';
    const monthStart = startOfBusinessDay(`${businessDateOf(new Date(), tz).slice(0, 7)}-01`, tz);
    const where = { organizationId, deletedAt: null };
    const [rows, arrived, won, lost] = await Promise.all([
      this.prisma.lead.findMany({
        // Fechados saem do quadro depois de 30 dias; os abertos ficam até alguém resolver
        where: { ...where, OR: [{ stage: { notIn: ['WON', 'LOST'] } }, { stageChangedAt: { gte: new Date(Date.now() - 30 * DAY) } }] },
        orderBy: { stageChangedAt: 'desc' }, take: 500, include: LEAD_INCLUDE,
      }),
      this.prisma.lead.count({ where: { ...where, createdAt: { gte: monthStart } } }),
      this.prisma.lead.count({ where: { ...where, stage: 'WON', stageChangedAt: { gte: monthStart } } }),
      this.prisma.lead.count({ where: { ...where, stage: 'LOST', stageChangedAt: { gte: monthStart } } }),
    ]);
    return { items: rows.map(serializeLead), month: { arrived, won, lost } };
  }

  async assertStaff(organizationId: string, userId: string | null | undefined): Promise<void> {
    if (!userId) return;
    const ok = await this.prisma.user.count({ where: { id: userId, organizationId, deletedAt: null, status: 'ACTIVE' } });
    if (!ok) throw new ApiException(HttpStatus.BAD_REQUEST, 'VALIDATION_ERROR', 'Escolha alguém da equipe.', [{ field: 'assignedUserId', code: 'invalid_user', message: 'Pessoa não encontrada.' }]);
  }

  async create(organizationId: string, userId: string, input: CreateLeadInput): Promise<Lead> {
    await this.assertStaff(organizationId, input.assignedUserId);
    const key = phoneKey(input.phone);
    const same = await this.openLeadByPhone(organizationId, key);
    if (same) throw new ApiException(HttpStatus.CONFLICT, 'CONFLICT', 'Este telefone já está no funil.', [{ field: 'phone', code: 'duplicate_lead', message: 'Já está no funil.' }]);
    const conversation = key ? await this.prisma.waConversation.findUnique({ where: { organizationId_phoneKey: { organizationId, phoneKey: key } }, select: { id: true } }) : null;
    const row = await this.prisma.lead.create({
      data: {
        organizationId, name: input.name, phone: normalizePhone(input.phone), source: input.source, interest: input.interest || null, notes: input.notes || null,
        trialAt: input.trialAt ? new Date(input.trialAt) : null, stage: input.trialAt ? 'TRIAL' : 'NEW', assignedUserId: input.assignedUserId ?? null, createdByUserId: userId,
        ...(conversation ? { conversations: { connect: { id: conversation.id } } } : {}),
      },
      include: LEAD_INCLUDE,
    });
    await this.audit.record({ organizationId, actorUserId: userId, action: 'lead.created', resourceType: 'lead', resourceId: row.id, metadata: { source: row.source } });
    return serializeLead(row);
  }

  async update(organizationId: string, userId: string, id: string, input: UpdateLeadInput): Promise<Lead> {
    const before = await this.get(organizationId, id);
    if (before.stage === 'WON' && input.stage) throw new ApiException(HttpStatus.CONFLICT, 'CONFLICT', 'Já é aluno: o plano dele está na ficha.');
    await this.assertStaff(organizationId, input.assignedUserId);
    // Marcar a aula já move o cartão; sair de "Não fechou" limpa o motivo
    const stage = input.stage ?? (input.trialAt && ['NEW', 'TALKING'].includes(before.stage) ? 'TRIAL' : undefined);
    const row = await this.prisma.lead.update({
      where: { id },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}), ...(input.phone !== undefined ? { phone: normalizePhone(input.phone) } : {}),
        ...(input.source !== undefined ? { source: input.source } : {}), ...(input.interest !== undefined ? { interest: input.interest || null } : {}),
        ...(input.notes !== undefined ? { notes: input.notes || null } : {}), ...(input.assignedUserId !== undefined ? { assignedUserId: input.assignedUserId } : {}),
        ...(input.trialAt !== undefined ? { trialAt: input.trialAt ? new Date(input.trialAt) : null } : {}),
        ...(stage ? { stage, lostReason: stage === 'LOST' ? input.lostReason ?? null : null, ...(stage !== before.stage ? { stageChangedAt: new Date() } : {}) } : {}),
      },
      include: LEAD_INCLUDE,
    });
    if (stage && stage !== before.stage) {
      await this.audit.record({ organizationId, actorUserId: userId, action: 'lead.stage_changed', resourceType: 'lead', resourceId: id, metadata: { from: before.stage, to: stage, lostReason: row.lostReason } });
    }
    return serializeLead(row);
  }

  async remove(organizationId: string, userId: string, id: string): Promise<void> {
    await this.get(organizationId, id);
    await this.prisma.$transaction([
      this.prisma.waConversation.updateMany({ where: { organizationId, leadId: id }, data: { leadId: null } }),
      this.prisma.lead.update({ where: { id }, data: { deletedAt: new Date() } }),
    ]);
    await this.audit.record({ organizationId, actorUserId: userId, action: 'lead.deleted', resourceType: 'lead', resourceId: id });
  }
}
