import { HttpStatus, Injectable } from '@nestjs/common';
import type { Prisma, Wod, WodResult as WodResultRow } from '@prisma/client';
import {
  benchmarkKey, compareResult, compareScore, formatScore, MemberWodHistorySchema, normalizeResult, rankResults, resultIssues,
  WodDetailSchema, WodListResponseSchema,
  type MemberWodHistory, type SaveWodResultSchema, type SaveWodSchema, type WodDetail, type WodListResponse, type WodResult, type WodScore,
} from '@shapeiro/contracts';
import type { z } from 'zod';
import { ApiException } from '../../common/exceptions/api.exception';
import type { AuthenticatedUser } from '../../common/types/request-context';
import { businessDateOf } from '../../common/utils/business-time';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import type { MutationMeta } from '../members/members.service';

type SaveWod = z.output<typeof SaveWodSchema>;
type SaveResult = z.output<typeof SaveWodResultSchema>;
type ResultWithMember = WodResultRow & { member: { fullName: string; socialName: string | null } };
type ResultWithWod = WodResultRow & { wod: Pick<Wod, 'date' | 'createdAt' | 'scoreType'> };

const dateOf = (d: Date) => d.toISOString().slice(0, 10);
const toDate = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const nameOf = (m: { fullName: string; socialName: string | null }) => m.socialName || m.fullName;
const notFound = () => new ApiException(HttpStatus.NOT_FOUND, 'NOT_FOUND', 'WOD não encontrado.');

function scoreOf(r: WodResultRow): WodScore {
  return { division: r.division, timeSeconds: r.timeSeconds, capped: r.capped, rounds: r.rounds, reps: r.reps, loadKg: r.loadGrams === null ? null : r.loadGrams / 1000 };
}

/** Ordem no tempo entre resultados de benchmark: data do WOD e, no mesmo dia, o WOD criado antes. */
function before(a: ResultWithWod, b: ResultWithWod): boolean {
  const da = a.wod.date.getTime();
  const db = b.wod.date.getTime();
  return da < db || (da === db && a.wod.createdAt.getTime() < b.wod.createdAt.getTime() && a.wodId !== b.wodId);
}

@Injectable()
export class CrossfitService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  /** O módulo CrossFit vem desligado: só funciona depois que o dono liga em Módulos. */
  async assertEnabled(organizationId: string): Promise<void> {
    const enabled = await this.prisma.organizationModule.count({ where: { organizationId, moduleKey: 'crossfit', enabled: true } });
    if (!enabled) throw new ApiException(HttpStatus.FORBIDDEN, 'MODULE_DISABLED', 'O módulo CrossFit está desligado. Ligue em Módulos.');
  }

  private async timezone(organizationId: string): Promise<string> {
    const org = await this.prisma.organization.findUnique({ where: { id: organizationId }, select: { timezone: true } });
    return org?.timezone ?? 'America/Sao_Paulo';
  }

  private async names(ids: Array<string | null>): Promise<Map<string, string>> {
    const unique = [...new Set(ids.filter((id): id is string => Boolean(id)))];
    if (!unique.length) return new Map();
    const users = await this.prisma.user.findMany({ where: { id: { in: unique } }, select: { id: true, fullName: true, displayName: true } });
    return new Map(users.map((u) => [u.id, u.displayName || u.fullName]));
  }

  private base(w: Wod, resultCount: number, names: Map<string, string>) {
    return {
      id: w.id, date: dateOf(w.date), title: w.title, type: w.type, scoreType: w.scoreType,
      timeCapSeconds: w.timeCapSeconds, durationSeconds: w.durationSeconds, intervalSeconds: w.intervalSeconds, rounds: w.rounds,
      workSeconds: w.workSeconds, restSeconds: w.restSeconds, description: w.description, scaledDescription: w.scaledDescription,
      benchmarkName: w.benchmarkName, notes: w.notes, resultCount,
      createdByName: w.createdByUserId ? names.get(w.createdByUserId) ?? null : null, updatedAt: w.updatedAt.toISOString(),
    };
  }

  // --- WODs ----------------------------------------------------------------------------------

  async list(organizationId: string, from: string, to: string): Promise<WodListResponse> {
    await this.assertEnabled(organizationId);
    const rows = await this.prisma.wod.findMany({
      where: { organizationId, date: { gte: toDate(from), lte: toDate(to) } },
      include: { _count: { select: { results: true } } }, orderBy: [{ date: 'asc' }, { createdAt: 'asc' }],
    });
    const names = await this.names(rows.map((r) => r.createdByUserId));
    const tz = await this.timezone(organizationId);
    return WodListResponseSchema.parse({
      items: rows.map((r) => this.base(r, r._count.results, names)), timezone: tz, today: businessDateOf(new Date(), tz),
    });
  }

  private async find(organizationId: string, id: string): Promise<Wod> {
    const wod = await this.prisma.wod.findFirst({ where: { organizationId, id } });
    if (!wod) throw notFound();
    return wod;
  }

  async get(organizationId: string, id: string): Promise<WodDetail> {
    await this.assertEnabled(organizationId);
    const wod = await this.find(organizationId, id);
    const rows: ResultWithMember[] = await this.prisma.wodResult.findMany({
      where: { organizationId, wodId: id }, include: { member: { select: { fullName: true, socialName: true } } },
    });

    // Benchmark: histórico de todas as vezes para recorde (PR) e quadro dos melhores
    let history: Array<ResultWithWod & ResultWithMember> = [];
    let benchmarkTimes = 0;
    if (wod.benchmarkKey && wod.scoreType !== 'NONE') {
      [history, benchmarkTimes] = await Promise.all([
        this.prisma.wodResult.findMany({
          where: { organizationId, wod: { benchmarkKey: wod.benchmarkKey, scoreType: wod.scoreType } },
          include: { wod: { select: { date: true, createdAt: true, scoreType: true } }, member: { select: { fullName: true, socialName: true } } },
        }),
        this.prisma.wod.count({ where: { organizationId, benchmarkKey: wod.benchmarkKey } }),
      ]);
    }
    const current = new Map(history.filter((h) => h.wodId === id).map((h) => [h.id, h]));
    const prOf = (row: WodResultRow) => {
      const me = current.get(row.id);
      if (!me) return { isPr: false, firstTime: false };
      const earlier = history.filter((h) => h.memberId === row.memberId && h.division === row.division && before(h, me));
      if (!earlier.length) return { isPr: false, firstTime: true };
      const best = earlier.reduce((a, b) => (compareScore(wod.scoreType, scoreOf(b), scoreOf(a)) < 0 ? b : a));
      return { isPr: compareScore(wod.scoreType, scoreOf(row), scoreOf(best)) < 0, firstTime: false };
    };

    const ranked = rankResults(wod.scoreType, rows.map((r) => ({ ...scoreOf(r), row: r })));
    const results: WodResult[] = ranked.map(({ row, rank }) => ({
      id: row.id, wodId: row.wodId, memberId: row.memberId, memberName: nameOf(row.member), division: row.division,
      timeSeconds: row.timeSeconds, capped: row.capped, rounds: row.rounds, reps: row.reps,
      loadKg: row.loadGrams === null ? null : row.loadGrams / 1000, score: formatScore(wod.scoreType, scoreOf(row)), rank,
      ...prOf(row), notes: row.notes, createdAt: row.createdAt.toISOString(),
    }));

    const bestByMember = new Map<string, ResultWithWod & ResultWithMember>();
    for (const h of history) {
      const prev = bestByMember.get(h.memberId);
      if (!prev || compareResult(wod.scoreType, scoreOf(h), scoreOf(prev)) < 0) bestByMember.set(h.memberId, h);
    }
    const board = rankResults(wod.scoreType, [...bestByMember.values()].map((h) => ({ ...scoreOf(h), h }))).slice(0, 20)
      .map(({ h, rank }) => ({ memberId: h.memberId, memberName: nameOf(h.member), division: h.division,
        score: formatScore(wod.scoreType, scoreOf(h)), date: dateOf(h.wod.date), rank }));

    const names = await this.names([wod.createdByUserId]);
    return WodDetailSchema.parse({ ...this.base(wod, rows.length, names), results, benchmarkBoard: board, benchmarkTimes });
  }

  private data(input: SaveWod) {
    return {
      date: toDate(input.date), title: input.title, type: input.type, scoreType: input.scoreType,
      timeCapSeconds: input.timeCapSeconds, durationSeconds: input.durationSeconds, intervalSeconds: input.intervalSeconds,
      rounds: input.rounds, workSeconds: input.workSeconds, restSeconds: input.restSeconds,
      description: input.description, scaledDescription: input.scaledDescription, notes: input.notes,
      benchmarkName: input.benchmarkName, benchmarkKey: input.benchmarkName ? benchmarkKey(input.benchmarkName) : null,
    };
  }

  async create(organizationId: string, user: AuthenticatedUser, input: SaveWod, meta: MutationMeta): Promise<WodDetail> {
    await this.assertEnabled(organizationId);
    const wod = await this.prisma.wod.create({
      data: { organizationId, ...this.data(input), createdByUserId: user.userId, updatedByUserId: user.userId },
    });
    await this.audit.record({ organizationId, actorUserId: user.userId, action: 'wod.created', resourceType: 'wod', resourceId: wod.id,
      metadata: { date: input.date, type: input.type, benchmark: input.benchmarkName }, ...meta });
    return this.get(organizationId, wod.id);
  }

  async save(organizationId: string, user: AuthenticatedUser, id: string, input: SaveWod, meta: MutationMeta): Promise<WodDetail> {
    await this.assertEnabled(organizationId);
    const wod = await this.find(organizationId, id);
    if (wod.scoreType !== input.scoreType && (await this.prisma.wodResult.count({ where: { wodId: id } }))) {
      throw new ApiException(HttpStatus.CONFLICT, 'CONFLICT', 'Já há resultados lançados: a pontuação não pode mudar.',
        [{ field: 'scoreType', code: 'has_results', message: 'Já há resultados lançados com esta pontuação.' }]);
    }
    await this.prisma.wod.update({ where: { id }, data: { ...this.data(input), updatedByUserId: user.userId } });
    await this.audit.record({ organizationId, actorUserId: user.userId, action: 'wod.updated', resourceType: 'wod', resourceId: id,
      metadata: { date: input.date, type: input.type }, ...meta });
    return this.get(organizationId, id);
  }

  async remove(organizationId: string, user: AuthenticatedUser, id: string, meta: MutationMeta): Promise<void> {
    await this.assertEnabled(organizationId);
    const wod = await this.find(organizationId, id);
    const results = await this.prisma.wodResult.count({ where: { wodId: id } });
    await this.prisma.wod.delete({ where: { id } });
    await this.audit.record({ organizationId, actorUserId: user.userId, action: 'wod.deleted', resourceType: 'wod', resourceId: id,
      metadata: { date: dateOf(wod.date), title: wod.title, results }, ...meta });
  }

  // --- Resultados ----------------------------------------------------------------------------

  /** Lança o resultado pela equipe (`user`) ou pelo próprio aluno no app (`user` nulo). */
  async saveResult(organizationId: string, user: AuthenticatedUser | null, wodId: string, input: SaveResult, meta: MutationMeta): Promise<WodDetail> {
    await this.assertEnabled(organizationId);
    const wod = await this.find(organizationId, wodId);
    const member = await this.prisma.member.findFirst({ where: { organizationId, id: input.memberId, deletedAt: null }, select: { id: true } });
    if (!member) {
      throw new ApiException(HttpStatus.BAD_REQUEST, 'VALIDATION_ERROR', 'Aluno não encontrado.',
        [{ field: 'memberId', code: 'invalid_member', message: 'Aluno não encontrado.' }]);
    }
    const issues = resultIssues(wod.scoreType, wod.timeCapSeconds, input);
    if (issues.length) {
      throw new ApiException(HttpStatus.BAD_REQUEST, 'VALIDATION_ERROR', issues[0]!.message,
        issues.map((i) => ({ field: i.field, code: 'invalid_score', message: i.message })));
    }
    const score = normalizeResult(wod.scoreType, input);
    const data: Omit<Prisma.WodResultUncheckedCreateInput, 'organizationId' | 'wodId' | 'memberId'> = {
      division: input.division, timeSeconds: score.timeSeconds, capped: score.capped, rounds: score.rounds, reps: score.reps,
      loadGrams: score.loadKg === null ? null : Math.round(score.loadKg * 1000), notes: input.notes, recordedByUserId: user?.userId ?? null,
      selfRecorded: !user,
    };
    const row = await this.prisma.wodResult.upsert({
      where: { wodId_memberId: { wodId, memberId: input.memberId } },
      create: { organizationId, wodId, memberId: input.memberId, ...data }, update: data,
    });
    await this.audit.record({ organizationId, actorUserId: user?.userId ?? null, action: 'wod_result.saved', resourceType: 'wod_result', resourceId: row.id,
      metadata: { wodId, memberId: input.memberId, division: input.division, score: formatScore(wod.scoreType, score), selfRecorded: !user }, ...meta });
    return this.get(organizationId, wodId);
  }

  async removeResult(organizationId: string, user: AuthenticatedUser, wodId: string, resultId: string, meta: MutationMeta): Promise<WodDetail> {
    await this.assertEnabled(organizationId);
    const row = await this.prisma.wodResult.findFirst({ where: { organizationId, wodId, id: resultId } });
    if (!row) throw new ApiException(HttpStatus.NOT_FOUND, 'NOT_FOUND', 'Resultado não encontrado.');
    await this.prisma.wodResult.delete({ where: { id: resultId } });
    await this.audit.record({ organizationId, actorUserId: user.userId, action: 'wod_result.deleted', resourceType: 'wod_result', resourceId: resultId,
      metadata: { wodId, memberId: row.memberId }, ...meta });
    return this.get(organizationId, wodId);
  }

  // --- Histórico do aluno --------------------------------------------------------------------

  async memberHistory(organizationId: string, memberId: string): Promise<MemberWodHistory> {
    await this.assertEnabled(organizationId);
    const member = await this.prisma.member.findFirst({ where: { organizationId, id: memberId, deletedAt: null }, select: { id: true } });
    if (!member) {
      throw new ApiException(HttpStatus.BAD_REQUEST, 'VALIDATION_ERROR', 'Aluno não encontrado.',
        [{ field: 'memberId', code: 'invalid_member', message: 'Aluno não encontrado.' }]);
    }
    const mine = await this.prisma.wodResult.findMany({
      where: { organizationId, memberId }, include: { wod: true }, orderBy: [{ wod: { date: 'desc' } }, { wod: { createdAt: 'desc' } }], take: 500,
    });

    // Melhor marca por benchmark (mesma pontuação), e PR em ordem cronológica
    const groups = new Map<string, typeof mine>();
    for (const r of mine) {
      if (!r.wod.benchmarkKey || r.wod.scoreType === 'NONE') continue;
      const key = `${r.wod.benchmarkKey}|${r.wod.scoreType}`;
      groups.set(key, [...(groups.get(key) ?? []), r]);
    }
    const prIds = new Set<string>();
    const benchmarks = [...groups.values()].map((list) => {
      const scoreType = list[0]!.wod.scoreType;
      const chrono = [...list].sort((a, b) => a.wod.date.getTime() - b.wod.date.getTime() || a.wod.createdAt.getTime() - b.wod.createdAt.getTime());
      const bestByDivision = new Map<string, (typeof mine)[number]>();
      for (const r of chrono) {
        const prev = bestByDivision.get(r.division);
        if (prev && compareScore(scoreType, scoreOf(r), scoreOf(prev)) < 0) prIds.add(r.id);
        if (!prev || compareScore(scoreType, scoreOf(r), scoreOf(prev)) < 0) bestByDivision.set(r.division, r);
      }
      const best = [...bestByDivision.values()].reduce((a, b) => (compareResult(scoreType, scoreOf(b), scoreOf(a)) < 0 ? b : a));
      return { name: best.wod.benchmarkName ?? best.wod.title, scoreType, best: formatScore(scoreType, scoreOf(best)),
        bestDivision: best.division, bestDate: dateOf(best.wod.date), times: list.length };
    }).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));

    const recentRows = mine.slice(0, 20);
    const everyone = recentRows.length ? await this.prisma.wodResult.findMany({ where: { organizationId, wodId: { in: recentRows.map((r) => r.wodId) } } }) : [];
    const recent = recentRows.map((r) => {
      const ranked = rankResults(r.wod.scoreType, everyone.filter((e) => e.wodId === r.wodId).map((e) => ({ ...scoreOf(e), id: e.id })));
      return {
        wodId: r.wodId, date: dateOf(r.wod.date), title: r.wod.title, benchmarkName: r.wod.benchmarkName, division: r.division,
        score: formatScore(r.wod.scoreType, scoreOf(r)), rank: ranked.find((x) => x.id === r.id)?.rank ?? null,
        participants: ranked.length, isPr: prIds.has(r.id),
      };
    });
    return MemberWodHistorySchema.parse({ benchmarks, recent });
  }
}
