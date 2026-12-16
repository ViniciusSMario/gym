import { HttpStatus, Injectable } from '@nestjs/common';
import type { TeamChatListQuery, TeamChatPage, TeamChatUnread, TeamMessage } from '@shapeiro/contracts';
import { ApiException } from '../../common/exceptions/api.exception';
import { PrismaService } from '../../prisma/prisma.service';

const MESSAGE_SELECT = {
  id: true, body: true, createdAt: true, authorUserId: true,
  author: { select: { id: true, fullName: true, displayName: true, avatarUrl: true, role: { select: { name: true } } } },
} as const;

type Row = {
  id: string; body: string; createdAt: Date; authorUserId: string;
  author: { id: string; fullName: string; displayName: string | null; avatarUrl: string | null; role: { name: string } };
};

/** Chat da equipe (ADR-021): uma conversa por academia; apagar é lógico e só de quem escreveu. */
@Injectable()
export class TeamChatService {
  constructor(private readonly prisma: PrismaService) {}

  private view(row: Row, userId: string): TeamMessage {
    return {
      id: row.id,
      body: row.body,
      createdAt: row.createdAt.toISOString(),
      author: { id: row.author.id, name: row.author.displayName || row.author.fullName, roleName: row.author.role.name, avatarUrl: row.author.avatarUrl },
      mine: row.authorUserId === userId,
    };
  }

  /** Cursor por id: a mensagem precisa ser da mesma academia. */
  private async cursorDate(organizationId: string, id: string): Promise<Date> {
    const found = await this.prisma.teamMessage.findFirst({ where: { id, organizationId }, select: { createdAt: true } });
    if (!found) throw new ApiException(HttpStatus.NOT_FOUND, 'NOT_FOUND', 'Mensagem não encontrada.');
    return found.createdAt;
  }

  async list(organizationId: string, userId: string, query: TeamChatListQuery): Promise<TeamChatPage> {
    const base = { organizationId, deletedAt: null };
    if (query.after) {
      const since = await this.cursorDate(organizationId, query.after);
      const rows = await this.prisma.teamMessage.findMany({
        where: { ...base, OR: [{ createdAt: { gt: since } }, { createdAt: since, id: { gt: query.after } }] },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], take: query.limit, select: MESSAGE_SELECT,
      });
      return { items: rows.map((r) => this.view(r, userId)), hasMore: false };
    }
    const until = query.before ? await this.cursorDate(organizationId, query.before) : null;
    const rows = await this.prisma.teamMessage.findMany({
      where: until && query.before
        ? { ...base, OR: [{ createdAt: { lt: until } }, { createdAt: until, id: { lt: query.before } }] }
        : base,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: query.limit + 1, select: MESSAGE_SELECT,
    });
    const hasMore = rows.length > query.limit;
    return { items: rows.slice(0, query.limit).reverse().map((r) => this.view(r, userId)), hasMore };
  }

  async send(organizationId: string, userId: string, body: string): Promise<TeamMessage> {
    const row = await this.prisma.$transaction(async (tx) => {
      const created = await tx.teamMessage.create({ data: { organizationId, authorUserId: userId, body }, select: MESSAGE_SELECT });
      // quem escreve já leu tudo até a própria mensagem
      await tx.user.update({ where: { id: userId }, data: { teamChatReadAt: created.createdAt } });
      return created;
    });
    return this.view(row, userId);
  }

  async remove(organizationId: string, userId: string, id: string): Promise<void> {
    const found = await this.prisma.teamMessage.findFirst({ where: { id, organizationId, deletedAt: null }, select: { authorUserId: true } });
    if (!found) throw new ApiException(HttpStatus.NOT_FOUND, 'NOT_FOUND', 'Mensagem não encontrada.');
    if (found.authorUserId !== userId) throw new ApiException(HttpStatus.FORBIDDEN, 'FORBIDDEN', 'Só quem escreveu pode apagar a mensagem.');
    await this.prisma.teamMessage.update({ where: { id }, data: { deletedAt: new Date() } });
  }

  async unread(organizationId: string, userId: string): Promise<TeamChatUnread> {
    const me = await this.prisma.user.findFirst({ where: { id: userId, organizationId }, select: { teamChatReadAt: true, createdAt: true } });
    const since = me?.teamChatReadAt ?? me?.createdAt ?? new Date(0);
    const unread = await this.prisma.teamMessage.count({
      where: { organizationId, deletedAt: null, authorUserId: { not: userId }, createdAt: { gt: since } },
    });
    return { unread };
  }

  async markRead(organizationId: string, userId: string): Promise<void> {
    await this.prisma.user.updateMany({ where: { id: userId, organizationId }, data: { teamChatReadAt: new Date() } });
  }
}
