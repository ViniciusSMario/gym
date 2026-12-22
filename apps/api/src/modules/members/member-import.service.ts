import { randomUUID } from 'node:crypto';
import { HttpStatus, Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type { MemberImportPreview, MemberImportRequestSchema, MemberImportResult } from '@shapeiro/contracts';
import type { z } from 'zod';
import { ApiException } from '../../common/exceptions/api.exception';
import { businessDateToDateColumn, dateColumnToBusinessDate, expiryInstant, startOfBusinessDay } from '../../common/utils/business-time';
import type { AuthenticatedUser } from '../../common/types/request-context';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { FinanceService, type FinanceContext } from '../finance/finance.service';
import { analyzeRows, foldText, periodStartFor, type AnalyzedRow, type ImportPlan } from './member-import-rules';
import type { MutationMeta } from './members.service';

type Tx = Prisma.TransactionClient;
type Input = z.output<typeof MemberImportRequestSchema>;
const BATCH = 500;

@Injectable()
export class MemberImportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly finance: FinanceService,
    private readonly audit: AuditService,
  ) {}

  private assertUnit(user: AuthenticatedUser, unitId: string): void {
    if (!user.allUnitsAccess && !user.accessibleUnitIds.includes(unitId)) {
      throw new ApiException(HttpStatus.FORBIDDEN, 'UNIT_ACCESS_DENIED', 'Sem acesso a esta unidade.');
    }
  }

  private async analyze(db: PrismaService | Tx, organizationId: string, ctx: FinanceContext, input: Input): Promise<{ rows: AnalyzedRow[]; preview: MemberImportPreview }> {
    const [plans, members, coded] = await Promise.all([
      db.plan.findMany({
        where: { organizationId, deletedAt: null, isActive: true, OR: [{ unitId: null }, { unitId: ctx.unitId }] },
        select: { id: true, name: true, priceCents: true, autoRenew: true, billingCycle: true, durationDays: true }, orderBy: { createdAt: 'desc' },
      }),
      db.member.findMany({
        where: { organizationId, deletedAt: null }, select: { fullName: true, phone: true, email: true, documentNumber: true, birthDate: true },
      }),
      db.member.findMany({ where: { organizationId, registrationCode: { not: null } }, select: { registrationCode: true } }),
    ]);
    const known = new Set(plans.map((p) => p.id));
    if (input.plans.some((p) => p.planId && !known.has(p.planId))) {
      throw new ApiException(HttpStatus.BAD_REQUEST, 'VALIDATION_ERROR', 'Um dos planos escolhidos não existe mais. Confira a planilha de novo.',
        [{ field: 'plans', code: 'invalid_plan', message: 'Plano não encontrado.' }]);
    }
    const planChoices = new Map(input.plans.map((p) => [foldText(p.name), p.planId]));
    const rows = analyzeRows(input.rows, {
      today: ctx.today, rules: ctx.rules, plans: plans as ImportPlan[], planChoices,
      existing: members.map((m) => ({ ...m, birthDate: m.birthDate ? dateColumnToBusinessDate(m.birthDate) : null })),
      usedCodes: new Set(coded.map((m) => m.registrationCode!)),
    });

    const byName = new Map(plans.map((p) => [foldText(p.name), p.id]));
    const names = new Map<string, { name: string; count: number }>();
    for (const row of input.rows) {
      const name = (row.cells.planName ?? '').trim();
      const key = foldText(name);
      if (!key) continue;
      const entry = names.get(key) ?? { name, count: 0 };
      entry.count += 1; names.set(key, entry);
    }
    const count = (status: string) => rows.filter((r) => r.result.status === status).length;
    const entering = rows.filter((r) => this.enters(r, input));
    return {
      rows,
      preview: {
        rows: rows.map((r) => r.result),
        plans: [...names].map(([key, { name, count: total }]) => ({
          name, count: total, matched: planChoices.has(key) || byName.has(key),
          planId: planChoices.has(key) ? planChoices.get(key)! : byName.get(key) ?? null,
        })).sort((a, b) => b.count - a.count),
        totals: {
          total: rows.length, ready: count('READY'), incomplete: count('INCOMPLETE'), duplicate: count('DUPLICATE'), error: count('ERROR'),
          importing: entering.length, withPlan: entering.filter((r) => r.result.plan).length,
          overdue: entering.filter((r) => r.result.plan?.overdue).length,
        },
      },
    };
  }

  private enters(row: AnalyzedRow, input: Input): boolean {
    return row.result.status === 'READY' || (row.result.status === 'INCOMPLETE' && input.includeIncomplete);
  }

  /** Só confere: nada é gravado. */
  async preview(organizationId: string, unitHint: string | null, user: AuthenticatedUser, input: Input): Promise<MemberImportPreview> {
    const ctx = await this.finance.context(organizationId, unitHint);
    this.assertUnit(user, ctx.unitId);
    return (await this.analyze(this.prisma, organizationId, ctx, input)).preview;
  }

  /**
   * Confere de novo e grava numa transação só. O plano entra já no meio do caminho: vale até o vencimento
   * da planilha, sem taxa de matrícula e sem dinheiro no caixa, porque isso foi pago no sistema antigo.
   */
  async run(organizationId: string, unitHint: string | null, user: AuthenticatedUser, input: Input, meta: MutationMeta): Promise<MemberImportResult> {
    const now = new Date();
    const out = await this.prisma.$transaction(async (tx) => {
      // Dois cliques ou duas abas: a segunda espera e encontra todo mundo já cadastrado
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`member-import:${organizationId}`}))`;
      const ctx = await this.finance.context(organizationId, unitHint, tx);
      this.assertUnit(user, ctx.unitId);
      const { rows, preview } = await this.analyze(tx, organizationId, ctx, input);
      const members: Prisma.MemberCreateManyInput[] = [];
      const subscriptions: Prisma.SubscriptionCreateManyInput[] = [];
      for (const row of rows) {
        if (!this.enters(row, input)) continue;
        const { memberSince, birthDate, ...data } = row.data;
        const since = memberSince ? startOfBusinessDay(memberSince, ctx.tz) : null;
        const id = randomUUID();
        const plan = row.result.plan;
        members.push({
          ...data, id, organizationId, primaryUnitId: ctx.unitId, status: plan ? 'ACTIVE' : 'INACTIVE',
          birthDate: birthDate ? businessDateToDateColumn(birthDate) : null, ...(since ? { createdAt: since } : {}),
        });
        if (!plan || !row.plan) continue;
        const periodStart = startOfBusinessDay(periodStartFor(row.plan.billingCycle, row.plan.durationDays, plan.dueDate), ctx.tz);
        const periodEnd = expiryInstant(plan.dueDate, ctx.tz, ctx.rules.expirySecondOfDay);
        const discountCents = Math.max(0, row.plan.priceCents - plan.priceCents);
        const startsAt = since ?? periodStart;
        subscriptions.push({
          id: randomUUID(), organizationId, unitId: ctx.unitId, memberId: id, planId: row.plan.id, status: 'ACTIVE',
          priceCents: Math.max(row.plan.priceCents, plan.priceCents), discountCents, finalPriceCents: plan.priceCents,
          ...(discountCents > 0 ? {
            discountReason: 'Valor trazido da planilha', discountStatus: 'APPROVED' as const,
            discountGivenByUserId: user.userId, discountApprovedByUserId: user.userId,
          } : {}),
          billingDay: Number(plan.dueDate.slice(8, 10)), startsAt: startsAt > now ? now : startsAt,
          currentPeriodStart: periodStart, currentPeriodEnd: periodEnd, endsAt: row.plan.autoRenew ? null : periodEnd,
          autoRenew: row.plan.autoRenew, importedAt: now,
        });
      }
      for (let i = 0; i < members.length; i += BATCH) await tx.member.createMany({ data: members.slice(i, i + BATCH) });
      for (let i = 0; i < subscriptions.length; i += BATCH) await tx.subscription.createMany({ data: subscriptions.slice(i, i + BATCH) });
      return { preview, imported: members.length, unitId: ctx.unitId };
    }, { timeout: 60_000, maxWait: 15_000 });

    if (out.imported > 0) {
      await this.audit.record({ organizationId, unitId: out.unitId, actorUserId: user.userId, action: 'member.imported', resourceType: 'member',
        metadata: { imported: out.imported, withPlan: out.preview.totals.withPlan, overdue: out.preview.totals.overdue, total: out.preview.totals.total }, ...meta });
      // Quem já venceu ou vence nos próximos dias aparece logo nas mensalidades
      await this.finance.syncRenewals(organizationId);
    }
    return { ...out.preview, imported: out.imported };
  }
}
