import { HttpStatus, Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import {
  BusinessRuleOverridesSchema, BusinessRuleValuesSchema, DEFAULT_BUSINESS_RULES,
  type BusinessRuleHistoryResponse, type BusinessRuleKey, type BusinessRuleOverrides,
  type BusinessRulesView, type BusinessRuleValues,
} from '@shapeiro/contracts';
import { ApiException } from '../../common/exceptions/api.exception';
import type { AuthenticatedUser } from '../../common/types/request-context';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';

type Db = Pick<Prisma.TransactionClient, 'businessRuleSettings'>;

export interface RuleMutationMeta {
  requestId?: string | null;
  ipAddress?: string | null;
  userAgent?: string | null;
}

const RULE_KEYS = Object.keys(DEFAULT_BUSINESS_RULES) as BusinessRuleKey[];

function parseOverrides(raw: unknown): BusinessRuleOverrides {
  // Chave desconhecida (regra removida) ou valor inválido nunca derruba a leitura: herda o padrão.
  const source = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw as Record<string, unknown> : {};
  const clean: Record<string, unknown> = {};
  for (const key of RULE_KEYS) {
    if (!(key in source)) continue;
    const parsed = BusinessRuleValuesSchema.shape[key].safeParse(source[key]);
    if (parsed.success) clean[key] = parsed.data;
  }
  return clean as BusinessRuleOverrides;
}

function sameValue(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/**
 * BUSINESS-RULES §0: leitura sempre resolvida no servidor (academia → fábrica),
 * edição só com rules.manage e histórico imutável de cada chave alterada.
 * Academia única (ADR-007): não há sobrescrita por unidade; linhas antigas por unidade são ignoradas.
 */
@Injectable()
export class BusinessRulesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private async loadOverrides(db: Db, organizationId: string): Promise<BusinessRuleOverrides> {
    const row = await db.businessRuleSettings.findFirst({ where: { organizationId, unitId: null } });
    return parseOverrides(row?.settings);
  }

  /** Regras em vigor na academia. O segundo argumento existe só por compatibilidade com quem passa a unidade. */
  async resolve(organizationId: string, _unitId?: string | null, db: Db = this.prisma): Promise<BusinessRuleValues> {
    return BusinessRuleValuesSchema.parse({ ...DEFAULT_BUSINESS_RULES, ...(await this.loadOverrides(db, organizationId)) });
  }

  async view(organizationId: string): Promise<BusinessRulesView> {
    const org = await this.loadOverrides(this.prisma, organizationId);
    const values = BusinessRuleValuesSchema.parse({ ...DEFAULT_BUSINESS_RULES, ...org });
    const sources = Object.fromEntries(RULE_KEYS.map((key) => [
      key, key in org ? 'ORGANIZATION' : 'DEFAULT',
    ])) as BusinessRulesView['sources'];
    return { unitId: null, values, defaults: DEFAULT_BUSINESS_RULES, organizationOverrides: org, unitOverrides: {}, sources };
  }

  /** Grava sobrescritas; o histórico registra só as chaves cujo valor em vigor mudou. */
  async update(
    organizationId: string, user: AuthenticatedUser, settings: BusinessRuleOverrides, meta: RuleMutationMeta = {},
  ): Promise<BusinessRulesView> {
    const incoming = BusinessRuleOverridesSchema.parse(settings);
    return this.mutate(organizationId, user, meta, (current) => ({ ...current, ...incoming }));
  }

  async restore(
    organizationId: string, user: AuthenticatedUser, keys: BusinessRuleKey[], meta: RuleMutationMeta = {},
  ): Promise<BusinessRulesView> {
    return this.mutate(organizationId, user, meta, (current) => {
      const next: Record<string, unknown> = { ...current };
      for (const key of keys) delete next[key];
      return next as BusinessRuleOverrides;
    });
  }

  private async mutate(
    organizationId: string, user: AuthenticatedUser, meta: RuleMutationMeta,
    change: (current: BusinessRuleOverrides) => BusinessRuleOverrides,
  ): Promise<BusinessRulesView> {
    const changedKeys = await this.prisma.$transaction(async (tx) => {
      // Serializa edições concorrentes das regras da mesma academia
      await tx.$queryRaw`SELECT id FROM organizations WHERE id = ${organizationId} FOR UPDATE`;
      const before = await this.loadOverrides(tx, organizationId);
      const next = parseOverrides(change(before));
      const effectiveBefore = BusinessRuleValuesSchema.parse({ ...DEFAULT_BUSINESS_RULES, ...before });
      // Valida o conjunto final (ex.: lista de motivos de cancelamento não pode ficar vazia)
      const effectiveAfter = BusinessRuleValuesSchema.parse({ ...DEFAULT_BUSINESS_RULES, ...next });

      // Sem modelo de contrato ninguém teria como assinar: a regra barraria a academia inteira
      if (effectiveAfter.requireSignedContract && !effectiveBefore.requireSignedContract
        && !(await tx.contractTemplate.count({ where: { organizationId, isActive: true, deletedAt: null } }))) {
        throw new ApiException(HttpStatus.CONFLICT, 'CONFLICT', 'Cadastre primeiro o texto do contrato, em Configurações → Academia → Contrato.',
          [{ field: 'requireSignedContract', code: 'contract_model_missing', message: 'Falta o modelo do contrato.' }]);
      }

      const existing = await tx.businessRuleSettings.findFirst({ where: { organizationId, unitId: null } });
      if (existing) {
        await tx.businessRuleSettings.update({ where: { id: existing.id }, data: { settings: next as Prisma.InputJsonValue } });
      } else {
        await tx.businessRuleSettings.create({ data: { organizationId, unitId: null, settings: next as Prisma.InputJsonValue } });
      }

      const keys = RULE_KEYS.filter((key) => !sameValue(effectiveBefore[key], effectiveAfter[key]));
      if (keys.length > 0) {
        await tx.businessRuleChange.createMany({
          data: keys.map((key) => ({
            organizationId, unitId: null, ruleKey: key,
            oldValue: effectiveBefore[key] as Prisma.InputJsonValue,
            newValue: effectiveAfter[key] as Prisma.InputJsonValue,
            changedByUserId: user.userId,
          })),
        });
      }
      return keys;
    });

    if (changedKeys.length > 0) {
      await this.audit.record({
        organizationId, unitId: null, actorUserId: user.userId, action: 'business_rules.updated',
        resourceType: 'business_rules', resourceId: organizationId,
        requestId: meta.requestId, ipAddress: meta.ipAddress, userAgent: meta.userAgent,
        metadata: { keys: changedKeys },
      });
    }
    return this.view(organizationId);
  }

  async history(organizationId: string, limit = 100): Promise<BusinessRuleHistoryResponse> {
    const rows = await this.prisma.businessRuleChange.findMany({
      where: { organizationId },
      orderBy: [{ changedAt: 'desc' }, { id: 'desc' }],
      take: Math.min(Math.max(limit, 1), 500),
      include: { changedByUser: { select: { fullName: true, displayName: true } } },
    });
    return {
      items: rows.map((r) => ({
        id: r.id, organizationId: r.organizationId, unitId: r.unitId,
        ruleKey: r.ruleKey as BusinessRuleKey,
        oldValue: (r.oldValue ?? null) as never, newValue: r.newValue as never,
        changedByUserId: r.changedByUserId, changedAt: r.changedAt.toISOString(),
        changedByName: r.changedByUser?.displayName || r.changedByUser?.fullName || null,
      })),
    };
  }
}
