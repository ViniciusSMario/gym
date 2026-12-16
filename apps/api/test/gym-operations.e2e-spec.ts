import {
  ApiErrorEnvelopeSchema, BusinessRulesViewSchema, CheckInResponseSchema, DEFAULT_ROLE_PERMISSIONS,
  MemberDetailSchema, MemberListResponseSchema, SellPlanResponseSchema, type PermissionKey,
} from '@shapeiro/contracts';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { businessDateOf, addDays } from '../src/common/utils/business-time';
import {
  createPhase0TestContext, loginAs, PHASE0_TEST_ALLOWED_ORIGIN, PHASE0_TEST_PASSWORD,
  type Phase0TestContext, removeOperationalData, teardownPhase0TestContext,
} from './helpers/phase0-test-harness';

/**
 * Fase 1 — operação da recepção contra a API real e o PostgreSQL de teste:
 * regras configuráveis (§0), cadastro (§13–14), venda (§5), desconto (§7),
 * congelamento (§8), cancelamento (§9) e check-in (§3).
 */
describe('Operação da academia (BUSINESS-RULES §0, §3, §5, §7–§9, §13–§14)', () => {
  let ctx: Phase0TestContext;
  let owner: string;
  let reception: string;
  let ownerB: string;
  let orgId: string;
  let unitId: string;
  const created = { userIds: [] as string[], roleIds: [] as string[] };
  const SP = 'America/Sao_Paulo';

  const api = (token: string) => ({
    get: (path: string) => request(ctx.httpServer).get(`/api/v1${path}`).set('Authorization', `Bearer ${token}`)
      .set('Origin', PHASE0_TEST_ALLOWED_ORIGIN).set('x-unit-id', unitId),
    post: (path: string, body: object = {}) => request(ctx.httpServer).post(`/api/v1${path}`).set('Authorization', `Bearer ${token}`)
      .set('Origin', PHASE0_TEST_ALLOWED_ORIGIN).set('x-unit-id', unitId).send(body),
    put: (path: string, body: object) => request(ctx.httpServer).put(`/api/v1${path}`).set('Authorization', `Bearer ${token}`)
      .set('Origin', PHASE0_TEST_ALLOWED_ORIGIN).set('x-unit-id', unitId).send(body),
  });

  async function userWithRole(organizationId: string, code: string, permissions: readonly PermissionKey[]) {
    const role = await ctx.prisma.role.create({ data: { organizationId, code: `${code}_${ctx.fixtures.runId}`.toUpperCase().replace(/[^A-Z0-9_]/g, '_'), name: code, isSystem: false } });
    const perms = await ctx.prisma.permission.findMany({ where: { key: { in: [...permissions] } } });
    await ctx.prisma.rolePermission.createMany({ data: perms.map((p) => ({ organizationId, roleId: role.id, permissionId: p.id })) });
    const email = `${code.toLowerCase()}.${ctx.fixtures.runId}@ops.test`;
    const user = await ctx.prisma.user.create({ data: {
      organizationId, roleId: role.id, email, passwordHash: await ctx.passwordService.hash(PHASE0_TEST_PASSWORD),
      fullName: `Usuário ${code}`, status: 'ACTIVE', allUnitsAccess: true,
    } });
    created.userIds.push(user.id); created.roleIds.push(role.id);
    return (await loginAs(ctx.httpServer, { email, password: PHASE0_TEST_PASSWORD })).accessToken;
  }

  const today = () => businessDateOf(new Date(), SP);
  let planId: string;
  const memberIds: Record<string, string> = {};

  beforeAll(async () => {
    ctx = await createPhase0TestContext();
    orgId = ctx.fixtures.orgA.id;
    unitId = ctx.fixtures.orgA.unitA1Id;
    owner = await userWithRole(orgId, 'Dono', DEFAULT_ROLE_PERMISSIONS.OWNER);
    reception = await userWithRole(orgId, 'Recepcao', DEFAULT_ROLE_PERMISSIONS.RECEPTIONIST);
    ownerB = await userWithRole(ctx.fixtures.orgB.id, 'DonoB', DEFAULT_ROLE_PERMISSIONS.OWNER);
  });

  afterAll(async () => {
    if (!ctx) return;
    const orgIds = [ctx.fixtures.orgA.id, ctx.fixtures.orgB.id];
    const p = ctx.prisma;
    await removeOperationalData(p, orgIds);
    await p.auditLog.deleteMany({ where: { organizationId: { in: orgIds } } });
    await p.refreshToken.deleteMany({ where: { userId: { in: created.userIds } } });
    await p.user.deleteMany({ where: { id: { in: created.userIds } } });
    await p.rolePermission.deleteMany({ where: { roleId: { in: created.roleIds } } });
    await p.role.deleteMany({ where: { id: { in: created.roleIds } } });
    await teardownPhase0TestContext(ctx);
  });

  // ---------------------------------------------------------------- §0
  it('OPS-01: regras — recepção lê, não altera; dono altera com histórico e restaura o padrão', async () => {
    const view = BusinessRulesViewSchema.parse((await api(reception).get('/business-rules').expect(200)).body);
    expect(view.values.accessGraceDays).toBe(5);
    expect(view.sources.accessGraceDays).toBe('DEFAULT');

    await api(reception).put('/business-rules', { settings: { accessGraceDays: 3 } }).expect(403);
    const updated = BusinessRulesViewSchema.parse((await api(owner).put('/business-rules', { settings: { accessGraceDays: 3 } }).expect(200)).body);
    expect(updated.values.accessGraceDays).toBe(3);
    expect(updated.sources.accessGraceDays).toBe('ORGANIZATION');

    // Academia única (ADR-007): não existe regra por unidade
    await api(owner).put('/business-rules', { unitId, settings: { accessGraceDays: 7 } }).expect(400);

    // Salvar o mesmo valor não gera histórico novo
    await api(owner).put('/business-rules', { settings: { accessGraceDays: 3 } }).expect(200);
    const history = (await api(owner).get('/business-rules/history').expect(200)).body.items as Array<{ ruleKey: string; oldValue: unknown; newValue: unknown; unitId: string | null }>;
    expect(history.filter((h) => h.ruleKey === 'accessGraceDays').map((h) => [h.unitId, h.oldValue, h.newValue]))
      .toEqual([[null, 5, 3]]);

    const restored = BusinessRulesViewSchema.parse((await api(owner).post('/business-rules/restore', { keys: ['accessGraceDays'] }).expect(201)).body);
    expect(restored.values.accessGraceDays).toBe(5);
    expect(restored.sources.accessGraceDays).toBe('DEFAULT');

    // Valor inválido e lista de motivos vazia são recusados
    await api(owner).put('/business-rules', { settings: { accessGraceDays: -1 } }).expect(400);
    await api(owner).put('/business-rules', { settings: { cancellationReasons: [] } }).expect(400);
  });

  // ---------------------------------------------------------------- §13–§14
  it('OPS-02: cadastro — obrigatórios da academia, CPF único, "já existe?" e menor com responsável', async () => {
    const missing = await api(reception).post('/members', { fullName: 'Sem Telefone' }).expect(400);
    expect(ApiErrorEnvelopeSchema.parse(missing.body).error.details?.[0]?.field).toBe('phone');

    const ana = await api(reception).post('/members', { fullName: 'Ana Souza', phone: '(38) 99999-1111', documentNumber: '529.982.247-25', primaryUnitId: unitId }).expect(201);
    memberIds.ana = ana.body.id;

    const dup = await api(reception).post('/members/duplicates', { documentNumber: '52998224725', phone: '38 99999 1111' }).expect(200);
    expect(dup.body.items).toEqual([{ id: memberIds.ana, fullName: 'Ana Souza', matchedOn: ['documentNumber', 'phone'] }]);

    const conflict = await api(reception).post('/members', { fullName: 'Ana Duplicada', phone: '38911112222', documentNumber: '52998224725' }).expect(409);
    expect(ApiErrorEnvelopeSchema.parse(conflict.body).error.details?.[0]?.code).toBe('duplicate_cpf');

    const minorBirth = addDays(today(), -365 * 10);
    await api(reception).post('/members', { fullName: 'Criança', phone: '38911113333', birthDate: minorBirth }).expect(400);
    const kid = await api(reception).post('/members', { fullName: 'Criança', phone: '38911113333', birthDate: minorBirth, legalGuardianName: 'Mãe da Criança' }).expect(201);
    memberIds.kid = kid.body.id;

    for (const name of ['Bruno Lima', 'Carla Dias', 'Davi Rocha']) {
      const res = await api(reception).post('/members', { fullName: name, phone: `3898${Math.floor(Math.random() * 1e7)}`, primaryUnitId: unitId }).expect(201);
      memberIds[name.split(' ')[0]!.toLowerCase()] = res.body.id;
    }

    const detail = MemberDetailSchema.parse((await api(reception).get(`/members/${memberIds.ana}`).expect(200)).body);
    expect(detail.access.status).toBe('NO_PLAN');
    const list = await api(reception).get('/members?q=ana').expect(200);
    expect(list.body.items.map((m: { fullName: string }) => m.fullName)).toContain('Ana Souza');
  });

  it('OPS-03: planos — recepção não cria; dono cria em centavos', async () => {
    const plan = { name: 'Mensal Livre', slug: `mensal-${ctx.fixtures.runId}`, billingCycle: 'MONTHLY', priceCents: 12000, enrollmentFeeCents: 5000, maxDependents: 1 };
    await api(reception).post('/plans', plan).expect(403);
    const res = await api(owner).post('/plans', plan).expect(201);
    planId = res.body.id;
    const list = await api(reception).get(`/plans?unitId=${unitId}`).expect(200);
    expect(list.body.items.map((p: { id: string }) => p.id)).toContain(planId);
  });

  // ---------------------------------------------------------------- §5
  it('OPS-04: vender plano cria a assinatura (com a taxa); aluno fica Ativo e pode entrar', async () => {
    const sale = SellPlanResponseSchema.parse((await api(reception).post('/subscriptions/sell', {
      unitId, memberId: memberIds.ana, planId, paymentMethod: 'PIX', discountCents: 1700, discountReason: 'Indicação',
    }).expect(201)).body);
    // 1700 / (12000 + 5000) = 10% → dentro do limite da recepção
    expect(sale.discount.status).toBe('APPROVED');
    expect(sale.subscription).toMatchObject({ status: 'ACTIVE', finalPriceCents: 10300, priceCents: 12000 });
    // ADR-027: a taxa de matrícula virou snapshot da própria assinatura (sem matrícula/contrato separados)
    const saved = await ctx.prisma.subscription.findUniqueOrThrow({ where: { id: sale.subscription.id } });
    expect(saved.enrollmentFeeCents).toBe(5000);

    const detail = MemberDetailSchema.parse((await api(reception).get(`/members/${memberIds.ana}`).expect(200)).body);
    expect(detail.access).toMatchObject({ status: 'ACTIVE', planName: 'Mensal Livre' });

    const again = await api(reception).post('/subscriptions/sell', {
      unitId, memberId: memberIds.ana, planId, paymentMethod: 'CASH',
    }).expect(409);
    expect(ApiErrorEnvelopeSchema.parse(again.body).error.details?.[0]?.code).toBe('active_subscription');

    // Menor com responsável cadastrado: a venda passa (sem assinatura de contrato — ADR-027)
    await api(reception).post('/subscriptions/sell', {
      unitId, memberId: memberIds.kid, planId, paymentMethod: 'CASH',
    }).expect(201);
  });

  it('OPS-04b: lista de alunos filtra pela situação calculada e conta cada uma', async () => {
    const all = MemberListResponseSchema.parse((await api(reception).get('/members?pageSize=100').expect(200)).body);
    const sum = Object.values(all.counts).reduce((a, b) => a + b, 0);
    expect(sum).toBe(all.total);
    expect(all.counts.ACTIVE).toBeGreaterThanOrEqual(1);

    const active = MemberListResponseSchema.parse((await api(reception).get('/members?status=ACTIVE&pageSize=100').expect(200)).body);
    expect(active.items.map((m) => m.id)).toContain(memberIds.ana);
    expect(active.items.every((m) => m.access.status === 'ACTIVE')).toBe(true);
    expect(active.total).toBe(all.counts.ACTIVE);
    expect(active.counts).toEqual(all.counts); // contagem não depende do filtro

    const noPlan = MemberListResponseSchema.parse((await api(reception).get('/members?status=NO_PLAN&pageSize=100').expect(200)).body);
    expect(noPlan.items.map((m) => m.id)).not.toContain(memberIds.ana);
    expect(noPlan.total).toBe(all.counts.NO_PLAN);

    await api(reception).get('/members?status=QUALQUER').expect(400);
  });

  // ---------------------------------------------------------------- §7
  it('OPS-05: desconto acima do limite fica pendente, não libera acesso e o dono aprova', async () => {
    const sale = SellPlanResponseSchema.parse((await api(reception).post('/subscriptions/sell', {
      unitId, memberId: memberIds.bruno, planId, paymentMethod: 'CARD', discountCents: 4000, discountReason: 'Amigo do dono',
    }).expect(201)).body);
    expect(sale.discount.status).toBe('PENDING');
    expect(sale.subscription.status).toBe('PENDING');

    const access = await api(reception).get(`/access/members/${memberIds.bruno}`).expect(200);
    expect(access.body.allowed).toBe(false);

    await api(reception).get('/subscriptions/pending-discounts').expect(403);
    const pending = await api(owner).get('/subscriptions/pending-discounts').expect(200);
    expect(pending.body.items.map((i: { subscriptionId: string }) => i.subscriptionId)).toContain(sale.subscription.id);

    await api(reception).post(`/subscriptions/${sale.subscription.id}/discount-review`, { decision: 'APPROVE' }).expect(403);
    const approved = await api(owner).post(`/subscriptions/${sale.subscription.id}/discount-review`, { decision: 'APPROVE' }).expect(200);
    expect(approved.body).toMatchObject({ status: 'ACTIVE', discountStatus: 'APPROVED' });
    expect((await api(reception).get(`/access/members/${memberIds.bruno}`).expect(200)).body.allowed).toBe(true);
  });

  // ---------------------------------------------------------------- §8
  it('OPS-06: congelar estende o vencimento; acima do limite só o gerente; descongelar devolve os dias', async () => {
    const sub = await ctx.prisma.subscription.findFirstOrThrow({ where: { memberId: memberIds.ana, status: 'ACTIVE' } });
    const dueBefore = businessDateOf(sub.currentPeriodEnd!, SP);

    const frozen = await api(reception).post(`/subscriptions/${sub.id}/freeze`, { startsAt: today(), endsAt: addDays(today(), 6), reason: 'Viagem' }).expect(200);
    expect(frozen.body.freezeDays).toBe(7);
    expect(frozen.body.subscription.status).toBe('FROZEN');
    expect(businessDateOf(new Date(frozen.body.subscription.currentPeriodEnd), SP)).toBe(addDays(dueBefore, 7));
    expect((await api(reception).get(`/access/members/${memberIds.ana}`).expect(200)).body.status).toBe('FROZEN');

    const unfrozen = await api(reception).post(`/subscriptions/${sub.id}/unfreeze`, { reason: 'Voltou antes' }).expect(200);
    expect(unfrozen.body).toMatchObject({ usedDays: 0, returnedDays: 7 });
    expect(businessDateOf(new Date(unfrozen.body.subscription.currentPeriodEnd), SP)).toBe(dueBefore);

    // 31 dias passa do limite anual de 30: recepção é barrada, dono libera
    const over = { startsAt: addDays(today(), 1), endsAt: addDays(today(), 31), reason: 'Cirurgia' };
    const denied = await api(reception).post(`/subscriptions/${sub.id}/freeze`, over).expect(403);
    expect(ApiErrorEnvelopeSchema.parse(denied.body).error.details?.map((d) => d.code)).toContain('max_days_per_year');
    await api(owner).post(`/subscriptions/${sub.id}/freeze`, over).expect(200);
    // Agendado para amanhã: ainda entra hoje
    expect((await api(reception).get(`/access/members/${memberIds.ana}`).expect(200)).body.allowed).toBe(true);
    await api(owner).post(`/subscriptions/${sub.id}/unfreeze`, { reason: 'Cancelou a cirurgia' }).expect(200);
  });

  // ---------------------------------------------------------------- §9
  it('OPS-07: cancelar exige motivo da lista e mantém o acesso até o fim do período pago', async () => {
    const sub = await ctx.prisma.subscription.findFirstOrThrow({ where: { memberId: memberIds.bruno, status: 'ACTIVE' } });
    await api(reception).post(`/subscriptions/${sub.id}/cancel`, { reasonCode: 'OTHER' }).expect(400);
    await api(reception).post(`/subscriptions/${sub.id}/cancel`, { reasonCode: 'INVENTADO' }).expect(400);
    const res = await api(reception).post(`/subscriptions/${sub.id}/cancel`, { reasonCode: 'PRICE' }).expect(200);
    expect(res.body.subscription.status).toBe('CANCELED');
    expect(res.body.earlyTerminationFeeCents).toBe(0);
    const access = await api(reception).get(`/access/members/${memberIds.bruno}`).expect(200);
    expect(access.body).toMatchObject({ allowed: true, status: 'CANCELED' });
  });

  // ---------------------------------------------------------------- §3
  it('OPS-08: check-in — sem plano é negado; liberação manual 1x/30 dias para a recepção, gerente passa', async () => {
    const denied = CheckInResponseSchema.parse((await api(reception).post('/access/check-in', { memberId: memberIds.carla }).expect(200)).body);
    expect(denied).toMatchObject({ checkedIn: false, status: 'NO_PLAN', manualOverrideAvailable: true });

    const override = CheckInResponseSchema.parse((await api(reception).post('/access/check-in', { memberId: memberIds.carla, manualOverrideReason: 'Esqueceu a carteira' }).expect(200)).body);
    expect(override).toMatchObject({ checkedIn: true, manualOverride: true, reasonCode: 'MANUAL_OVERRIDE' });

    await api(reception).post('/access/check-in', { memberId: memberIds.carla, manualOverrideReason: 'De novo' }).expect(403);
    await api(owner).post('/access/check-in', { memberId: memberIds.carla, manualOverrideReason: 'Gerente liberou' }).expect(200);

    const ok = CheckInResponseSchema.parse((await api(reception).post('/access/check-in', { memberId: memberIds.ana }).expect(200)).body);
    expect(ok.checkedIn).toBe(true);
    const logs = await ctx.prisma.auditLog.count({ where: { organizationId: orgId, action: 'access.manual_override', resourceId: memberIds.carla } });
    expect(logs).toBe(2);

    // Bloqueado não é liberado nem pelo dono
    await api(reception).post(`/members/${memberIds.davi}/block`, { blocked: true, reason: 'Inadimplência antiga' }).expect(200);
    await api(owner).post('/access/check-in', { memberId: memberIds.davi, manualOverrideReason: 'Tentativa' }).expect(403);
  });

  it('OPS-09: dependente usa o plano do titular até o limite do plano', async () => {
    // Ana tem plano com maxDependents = 1
    await api(reception).post('/members', { fullName: 'Filho da Ana', phone: '38977770000', holderMemberId: memberIds.ana }).expect(201)
      .then(async (res) => {
        const access = await api(reception).get(`/access/members/${res.body.id}`).expect(200);
        expect(access.body).toMatchObject({ allowed: true, status: 'ACTIVE' });
        // Com a regra desligada, o dependente deixa de entrar pelo plano do titular
        await api(owner).put('/business-rules', { settings: { dependentsUseHolderPlan: false } }).expect(200);
        const off = await api(reception).get(`/access/members/${res.body.id}`).expect(200);
        expect(off.body).toMatchObject({ allowed: false });
        await api(owner).post('/business-rules/restore', { keys: ['dependentsUseHolderPlan'] }).expect(201);
      });
    const over = await api(reception).post('/members', { fullName: 'Segundo Filho', phone: '38977770001', holderMemberId: memberIds.ana }).expect(409);
    expect(ApiErrorEnvelopeSchema.parse(over.body).error.details?.[0]?.code).toBe('dependents_limit');
  });

  it('OPS-10: outra academia não enxerga nem vende para alunos daqui', async () => {
    await api(ownerB).get(`/members/${memberIds.ana}`).expect((res) => expect([403, 404]).toContain(res.status));
    await request(ctx.httpServer).post('/api/v1/subscriptions/sell').set('Authorization', `Bearer ${ownerB}`)
      .set('Origin', PHASE0_TEST_ALLOWED_ORIGIN)
      .send({ unitId: ctx.fixtures.orgB.unitB1Id, memberId: memberIds.carla, planId, paymentMethod: 'PIX' })
      .expect((res) => expect([400, 404]).toContain(res.status));
  });
});
