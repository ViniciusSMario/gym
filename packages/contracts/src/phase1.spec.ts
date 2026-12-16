import { describe, expect, it } from 'vitest';
import {
  ALL_PERMISSION_KEYS,
  CreateContractSchema,
  CreateDepartmentSchema,
  CreateMemberSchema,
  CreatePlanSchema,
  CreateTeamMemberSchema,
  PERMISSION_CATALOG,
  RecordMemberConsentSchema,
  SignContractSchema,
  UpdateOrganizationModulesSchema,
} from './index';

describe('@shapeiro/contracts — Fase 1', () => {
  it('mantém o catálogo RBAC sem lacunas ou chaves duplicadas para o seed', () => {
    const keys = PERMISSION_CATALOG.map(({ key }) => key);
    expect(new Set(keys).size).toBe(keys.length);
    expect([...keys].sort()).toEqual([...ALL_PERMISSION_KEYS].sort());
  });

  it('valida unidade opcional em departamento e membro de equipe', () => {
    expect(CreateDepartmentSchema.parse({ name: 'Instrutores', slug: 'instrutores' }).unitId).toBeUndefined();
    expect(CreateTeamMemberSchema.parse({ teamId: 'team-1', userId: 'user-1' }).unitId).toBeUndefined();
    expect(CreateTeamMemberSchema.safeParse({ organizationId: 'other-org', teamId: 'team-1', userId: 'user-1' }).data).not.toHaveProperty('organizationId');
  });

  it('exige consentimento explícito e não aceita dados de auditoria vindos do cliente', () => {
    expect(RecordMemberConsentSchema.safeParse({ memberId: 'member-1', kind: 'HEALTH_DATA', accepted: false, version: 'v1' }).success).toBe(false);
    const payload = RecordMemberConsentSchema.parse({ memberId: 'member-1', kind: 'LGPD', accepted: true, version: 'v1', lgpdConsentIp: '1.2.3.4' });
    expect(payload).not.toHaveProperty('lgpdConsentIp');
    expect(CreateMemberSchema.parse({ fullName: 'Maria Silva' })).not.toHaveProperty('organizationId');
  });

  it('rejeita preço fracionário ou negativo e aceita valores inteiros grandes sem limite artificial', () => {
    const plan = { name: 'Plano livre', slug: 'plano-livre', billingCycle: 'MONTHLY', priceCents: 100000000 };
    expect(CreatePlanSchema.parse(plan).priceCents).toBe(100000000);
    expect(CreatePlanSchema.safeParse({ ...plan, priceCents: 10.5 }).success).toBe(false);
    expect(CreatePlanSchema.safeParse({ ...plan, priceCents: -1 }).success).toBe(false);
  });

  it('impede desativar core e enviar módulos duplicados', () => {
    expect(UpdateOrganizationModulesSchema.safeParse({ modules: [{ moduleKey: 'core', enabled: false }] }).success).toBe(false);
    expect(UpdateOrganizationModulesSchema.safeParse({ modules: [{ moduleKey: 'finance', enabled: true }, { moduleKey: 'finance', enabled: false }] }).success).toBe(false);
  });

  it('exige modelo, período e aceite explícito para contratos', () => {
    const issue = { unitId: 'unit-1', memberId: 'member-1', templateId: 'template-1', effectiveFrom: '2026-12-11T12:00:00.000Z' };
    expect(CreateContractSchema.parse(issue)).not.toHaveProperty('organizationId');
    expect(CreateContractSchema.safeParse({ ...issue, templateId: undefined }).success).toBe(false);
    expect(SignContractSchema.safeParse({ method: 'DIGITAL_ACCEPTANCE', signedByName: 'Maria Silva', accepted: false }).success).toBe(false);
  });
});
