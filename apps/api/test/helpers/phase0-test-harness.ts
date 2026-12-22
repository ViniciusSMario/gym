import { randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { MODULE_CATALOG, PERMISSION_CATALOG, PERMISSIONS, type PermissionKey } from '@shapeiro/contracts';
import type { ModuleKey } from '@prisma/client';
import request from 'supertest';
import { AppModule } from '../../src/app.module';
import { configureApp } from '../../src/main';
import { REFRESH_TOKEN_COOKIE_NAME } from '../../src/modules/auth/auth.constants';
import { PasswordService } from '../../src/modules/auth/password.service';
import { TokenService } from '../../src/modules/auth/token.service';
import { PrismaService } from '../../src/prisma/prisma.service';

export const PHASE0_TEST_PASSWORD = 'TestPass!Phase0';
export const PHASE0_TEST_ALLOWED_ORIGIN = 'http://localhost:3000';

export interface Phase0Fixtures {
  runId: string;
  orgA: {
    id: string;
    slug: string;
    unitA1Id: string;
    unitA2Id: string;
    roleAdminId: string;
    roleStaffId: string;
    roleViewerId: string;
    adminA: { id: string; email: string; password: string };
    staffA1: { id: string; email: string; password: string };
    viewerA: { id: string; email: string; password: string };
  };
  orgB: {
    id: string;
    slug: string;
    unitB1Id: string;
    roleAdminId: string;
    adminB: { id: string; email: string; password: string };
  };
}

export interface Phase0TestContext {
  app: NestExpressApplication;
  httpServer: Server;
  prisma: PrismaService;
  passwordService: PasswordService;
  tokenService: TokenService;
  fixtures: Phase0Fixtures;
}

const ADMIN_PHASE0_PERMISSIONS: PermissionKey[] = [
  PERMISSIONS.ORGANIZATION_READ,
  PERMISSIONS.ORGANIZATION_UPDATE,
  PERMISSIONS.ORGANIZATION_MANAGE_MODULES,
  PERMISSIONS.UNITS_READ,
  PERMISSIONS.UNITS_CREATE,
  PERMISSIONS.UNITS_UPDATE,
  PERMISSIONS.UNITS_DELETE,
  PERMISSIONS.USERS_READ,
  PERMISSIONS.USERS_CREATE,
  PERMISSIONS.USERS_UPDATE,
  PERMISSIONS.USERS_DELETE,
  PERMISSIONS.ROLES_READ,
  PERMISSIONS.ROLES_CREATE,
  PERMISSIONS.ROLES_UPDATE,
  PERMISSIONS.ROLES_DELETE,
  PERMISSIONS.AUDIT_READ,
];

const STAFF_PHASE0_PERMISSIONS: PermissionKey[] = [
  PERMISSIONS.ORGANIZATION_READ,
  PERMISSIONS.UNITS_READ,
];

const VIEWER_PHASE0_PERMISSIONS: PermissionKey[] = [
  PERMISSIONS.ORGANIZATION_READ,
  PERMISSIONS.UNITS_READ,
];

function assertSafeTestDatabaseUrl(): void {
  const dbUrl = process.env.DATABASE_URL;
  if (!dbUrl) {
    throw new Error(
      'Bloqueio B-001: DATABASE_URL não está configurada. A suíte de integração exige PostgreSQL real de teste (proibido mockar banco).',
    );
  }
  const allowNonTestDb = process.env.SHAPEIRO_ALLOW_INTEGRATION_DB === 'true';
  if (!allowNonTestDb && !/test/i.test(dbUrl)) {
    throw new Error(
      `Segurança de ambiente: DATABASE_URL deve apontar para um banco de teste (ex.: shapeiro_test) ou defina SHAPEIRO_ALLOW_INTEGRATION_DB=true.`,
    );
  }
}

export interface Phase0BareApp {
  app: NestExpressApplication;
  httpServer: Server;
  prisma: PrismaService;
  passwordService: PasswordService;
  tokenService: TokenService;
}

/** Sobe a API real contra o PostgreSQL de teste SEM fixtures (ex.: primeiro acesso exige banco vazio). */
export async function createPhase0BareApp(): Promise<Phase0BareApp> {
  const { fixtures: _none, ...bare } = await createPhase0TestContext({ seedFixtures: false });
  return bare;
}

export async function createPhase0TestContext(
  options: { seedFixtures?: boolean } = {},
): Promise<Phase0TestContext> {
  assertSafeTestDatabaseUrl();

  process.env.NODE_ENV = 'test';
  process.env.API_PREFIX = 'api/v1';
  process.env.CORS_ORIGINS = PHASE0_TEST_ALLOWED_ORIGIN;
  process.env.JWT_ACCESS_SECRET =
    process.env.JWT_ACCESS_SECRET || 'test-jwt-secret-not-for-prod-phase0-min-32-chars';
  process.env.JWT_ACCESS_TTL = '15m';
  process.env.PRISMA_SKIP_CONNECT = 'false';

  const moduleRef = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();

  const app = moduleRef.createNestApplication<NestExpressApplication>();
  configureApp(app);
  await app.init();

  const prisma = app.get(PrismaService);
  const health = await prisma.checkHealth();
  if (health !== 'up') {
    await app.close();
    throw new Error(
      'Bloqueio B-001: PostgreSQL de teste não respondeu ao checkHealth(). Suba o PostgreSQL e aplique as migrations antes de rodar a suíte Supertest.',
    );
  }

  const passwordService = app.get(PasswordService);
  const tokenService = app.get(TokenService);
  const fixtures =
    options.seedFixtures === false
      ? (undefined as unknown as Phase0Fixtures)
      : await seedPhase0Fixtures(prisma, passwordService);

  return {
    app,
    httpServer: app.getHttpServer() as Server,
    prisma,
    passwordService,
    tokenService,
    fixtures,
  };
}

function defaultModules(organizationId: string) {
  return MODULE_CATALOG.filter((m) => m.defaultEnabled && !m.hidden)
    .map((m) => ({ organizationId, moduleKey: m.key as ModuleKey, enabled: true }));
}

export async function seedPhase0Fixtures(
  prisma: PrismaService,
  passwordService: PasswordService,
): Promise<Phase0Fixtures> {
  const runId = randomUUID().slice(0, 8).toLowerCase();
  const passwordHash = await passwordService.hash(PHASE0_TEST_PASSWORD);

  const permissionIdByKey = new Map<string, string>();
  for (const entry of PERMISSION_CATALOG) {
    const saved = await prisma.permission.upsert({
      where: { key: entry.key },
      update: {
        resource: entry.resource,
        action: entry.action,
        description: entry.description,
      },
      create: {
        key: entry.key,
        resource: entry.resource,
        action: entry.action,
        description: entry.description,
      },
      select: { id: true, key: true },
    });
    permissionIdByKey.set(saved.key, saved.id);
  }

  // Tenant A: 2 unidades ativas (singleUnitMode: false)
  const orgA = await prisma.organization.create({
    data: {
      name: `Academia Shapeiro A (${runId})`,
      slug: `shapeiro-a-${runId}`,
      status: 'ACTIVE',
      brandName: 'Shapeiro A',
      primaryColor: '#d95838',
      accentColor: '#267d4c',
    },
  });

  // Como a ativação faz: os módulos que já vêm ligados (CrossFit vem desligado; cada teste liga o seu)
  await prisma.organizationModule.createMany({ data: defaultModules(orgA.id) });

  const [unitA1, unitA2] = await Promise.all([
    prisma.unit.create({
      data: {
        organizationId: orgA.id,
        name: 'Unidade A1 Centro',
        slug: 'unit-a1-centro',
        code: 'A1',
        isDefault: true,
        isActive: true,
      },
    }),
    prisma.unit.create({
      data: {
        organizationId: orgA.id,
        name: 'Unidade A2 Sul',
        slug: 'unit-a2-sul',
        code: 'A2',
        isDefault: false,
        isActive: true,
      },
    }),
  ]);

  const [roleAdminA, roleStaffA, roleViewerA] = await Promise.all([
    prisma.role.create({
      data: {
        organizationId: orgA.id,
        code: 'ADMIN',
        name: 'Administrador',
        isSystem: true,
      },
    }),
    prisma.role.create({
      data: {
        organizationId: orgA.id,
        code: 'RECEPTIONIST',
        name: 'Equipe Operacional',
        isSystem: true,
      },
    }),
    prisma.role.create({
      data: {
        organizationId: orgA.id,
        code: 'VIEWER',
        name: 'Somente Leitura',
        isSystem: false,
      },
    }),
  ]);

  await prisma.rolePermission.createMany({
    data: [
      ...ADMIN_PHASE0_PERMISSIONS.map((key) => ({
        organizationId: orgA.id,
        roleId: roleAdminA.id,
        permissionId: permissionIdByKey.get(key)!,
      })),
      ...STAFF_PHASE0_PERMISSIONS.map((key) => ({
        organizationId: orgA.id,
        roleId: roleStaffA.id,
        permissionId: permissionIdByKey.get(key)!,
      })),
      ...VIEWER_PHASE0_PERMISSIONS.map((key) => ({
        organizationId: orgA.id,
        roleId: roleViewerA.id,
        permissionId: permissionIdByKey.get(key)!,
      })),
    ],
  });

  const adminAEmail = `admin.a.${runId}@phase0.test`;
  const staffA1Email = `staff.a1.${runId}@phase0.test`;
  const viewerAEmail = `viewer.a.${runId}@phase0.test`;

  const [adminA, staffA1, viewerA] = await Promise.all([
    prisma.user.create({
      data: {
        organizationId: orgA.id,
        roleId: roleAdminA.id,
        email: adminAEmail,
        passwordHash,
        fullName: 'Admin Tenant A',
        displayName: 'Admin A',
        status: 'ACTIVE',
        allUnitsAccess: true,
      },
    }),
    prisma.user.create({
      data: {
        organizationId: orgA.id,
        roleId: roleStaffA.id,
        email: staffA1Email,
        passwordHash,
        fullName: 'Staff Unidade A1',
        displayName: 'Staff A1',
        status: 'ACTIVE',
        allUnitsAccess: false,
      },
    }),
    prisma.user.create({
      data: {
        organizationId: orgA.id,
        roleId: roleViewerA.id,
        email: viewerAEmail,
        passwordHash,
        fullName: 'Viewer Tenant A',
        displayName: 'Viewer A',
        status: 'ACTIVE',
        allUnitsAccess: true,
      },
    }),
  ]);

  await prisma.userUnitAccess.create({
    data: {
      organizationId: orgA.id,
      userId: staffA1.id,
      unitId: unitA1.id,
      isDefault: true,
    },
  });

  // Tenant B: 1 unidade ativa (singleUnitMode: true)
  const orgB = await prisma.organization.create({
    data: {
      name: `Academia Shapeiro B (${runId})`,
      slug: `shapeiro-b-${runId}`,
      status: 'ACTIVE',
      brandName: 'Shapeiro B',
    },
  });

  await prisma.organizationModule.createMany({ data: defaultModules(orgB.id) });

  const unitB1 = await prisma.unit.create({
    data: {
      organizationId: orgB.id,
      name: 'Unidade B1 Única',
      slug: 'unit-b1-unica',
      code: 'B1',
      isDefault: true,
      isActive: true,
    },
  });

  const roleAdminB = await prisma.role.create({
    data: {
      organizationId: orgB.id,
      code: 'ADMIN',
      name: 'Administrador',
      isSystem: true,
    },
  });

  await prisma.rolePermission.createMany({
    data: ADMIN_PHASE0_PERMISSIONS.map((key) => ({
      organizationId: orgB.id,
      roleId: roleAdminB.id,
      permissionId: permissionIdByKey.get(key)!,
    })),
  });

  const adminBEmail = `admin.b.${runId}@phase0.test`;
  const adminB = await prisma.user.create({
    data: {
      organizationId: orgB.id,
      roleId: roleAdminB.id,
      email: adminBEmail,
      passwordHash,
      fullName: 'Admin Tenant B',
      displayName: 'Admin B',
      status: 'ACTIVE',
      allUnitsAccess: true,
    },
  });

  return {
    runId,
    orgA: {
      id: orgA.id,
      slug: orgA.slug,
      unitA1Id: unitA1.id,
      unitA2Id: unitA2.id,
      roleAdminId: roleAdminA.id,
      roleStaffId: roleStaffA.id,
      roleViewerId: roleViewerA.id,
      adminA: { id: adminA.id, email: adminAEmail, password: PHASE0_TEST_PASSWORD },
      staffA1: { id: staffA1.id, email: staffA1Email, password: PHASE0_TEST_PASSWORD },
      viewerA: { id: viewerA.id, email: viewerAEmail, password: PHASE0_TEST_PASSWORD },
    },
    orgB: {
      id: orgB.id,
      slug: orgB.slug,
      unitB1Id: unitB1.id,
      roleAdminId: roleAdminB.id,
      adminB: { id: adminB.id, email: adminBEmail, password: PHASE0_TEST_PASSWORD },
    },
  };
}

/**
 * Apaga os dados operacionais (alunos, planos, vendas, regras) das organizações de teste.
 * O histórico de regras é append-only por trigger; só o teste o apaga, com os gatilhos desligados na transação.
 */
export async function removeOperationalData(p: PrismaService, orgIds: string[]): Promise<void> {
  const where = { organizationId: { in: orgIds } };
  await p.waAutomationSend.deleteMany({ where });
  await p.waAutomation.deleteMany({ where });
  await p.waQuickReply.deleteMany({ where });
  await p.waMessage.deleteMany({ where });
  await p.waConversation.deleteMany({ where });
  await p.waConnection.deleteMany({ where });
  await p.lead.deleteMany({ where });
  await p.turnstileEvent.deleteMany({ where });
  await p.accessCommand.deleteMany({ where });
  await p.accessIdentity.deleteMany({ where });
  await p.accessDevice.deleteMany({ where });
  await p.teamMessage.deleteMany({ where });
  await p.memberAppAccount.deleteMany({ where }); // derruba as sessões em cascata
  await p.memberAppInvite.deleteMany({ where });
  await p.classBooking.deleteMany({ where });
  await p.classOccurrence.deleteMany({ where });
  await p.classSchedule.deleteMany({ where });
  await p.wodResult.deleteMany({ where });
  await p.wod.deleteMany({ where });
  await p.memberGoal.deleteMany({ where });
  await p.memberTrainingProfile.deleteMany({ where });
  await p.physicalAssessment.deleteMany({ where });
  await p.workoutSession.deleteMany({ where });
  await p.workoutPlan.deleteMany({ where });
  await p.exerciseMedia.deleteMany({ where });
  await p.exercise.deleteMany({ where });
  await p.payment.deleteMany({ where });
  await p.cashMovement.deleteMany({ where });
  await p.cashSession.deleteMany({ where });
  await p.charge.deleteMany({ where });
  await p.subscriptionFreeze.deleteMany({ where });
  await p.contract.deleteMany({ where });
  await p.contractTemplate.deleteMany({ where });
  await p.enrollment.deleteMany({ where });
  await p.subscription.updateMany({ where, data: { previousSubscriptionId: null } });
  await p.subscription.deleteMany({ where });
  await p.member.updateMany({ where, data: { holderMemberId: null, legalGuardianMemberId: null } });
  await p.member.deleteMany({ where });
  await p.planModality.deleteMany({ where });
  await p.plan.deleteMany({ where });
  await p.modality.deleteMany({ where });
  await p.$transaction([
    p.$executeRawUnsafe(`SET LOCAL session_replication_role = replica`),
    p.businessRuleChange.deleteMany({ where }),
  ]);
  await p.businessRuleSettings.deleteMany({ where });
}

/**
 * Remove exclusivamente os registros criados por esta execução respeitando
 * as chaves estrangeiras onDelete: Restrict em AuditLog.
 */
export async function teardownPhase0TestContext(ctx: Phase0TestContext): Promise<void> {
  const orgIds = [ctx.fixtures.orgA.id, ctx.fixtures.orgB.id];

  try {
    await ctx.prisma.auditLog.deleteMany({
      where: { organizationId: { in: orgIds } },
    });
    await ctx.prisma.refreshToken.deleteMany({
      where: { organizationId: { in: orgIds } },
    });
    await ctx.prisma.userUnitAccess.deleteMany({
      where: { organizationId: { in: orgIds } },
    });
    await ctx.prisma.user.deleteMany({
      where: { organizationId: { in: orgIds } },
    });
    await ctx.prisma.rolePermission.deleteMany({
      where: { organizationId: { in: orgIds } },
    });
    await ctx.prisma.role.deleteMany({
      where: { organizationId: { in: orgIds } },
    });
    await ctx.prisma.unit.deleteMany({
      where: { organizationId: { in: orgIds } },
    });
    await ctx.prisma.organizationModule.deleteMany({
      where: { organizationId: { in: orgIds } },
    });
    await ctx.prisma.organization.deleteMany({
      where: { id: { in: orgIds } },
    });
  } finally {
    await ctx.app.close();
  }
}

export function extractSetCookieList(headers: Record<string, unknown>): string[] {
  const raw = headers['set-cookie'];
  if (!raw) {
    return [];
  }
  return Array.isArray(raw) ? raw.map(String) : [String(raw)];
}

export function extractRefreshCookie(headers: Record<string, unknown>): {
  rawHeader: string;
  cookiePair: string;
  value: string;
} {
  const cookies = extractSetCookieList(headers);
  const found = cookies.find((cookie) =>
    cookie.startsWith(`${REFRESH_TOKEN_COOKIE_NAME}=`),
  );
  if (!found) {
    throw new Error(
      `Cookie ${REFRESH_TOKEN_COOKIE_NAME} não encontrado em Set-Cookie: ${JSON.stringify(cookies)}`,
    );
  }
  const cookiePair = found.split(';')[0]!;
  const value = decodeURIComponent(cookiePair.slice(`${REFRESH_TOKEN_COOKIE_NAME}=`.length));
  return { rawHeader: found, cookiePair, value };
}

export async function loginAs(
  httpServer: Server,
  credentials: { email: string; password: string; organizationSlug?: string },
  origin = PHASE0_TEST_ALLOWED_ORIGIN,
): Promise<{
  accessToken: string;
  refreshCookiePair: string;
  refreshCookieHeader: string;
  refreshTokenValue: string;
  body: Record<string, unknown>;
}> {
  const response = await request(httpServer)
    .post('/api/v1/auth/login')
    .set('Origin', origin)
    // Envia somente os campos do contrato: o login é strict e rejeita chaves extras (ex.: id da fixture).
    .send({
      email: credentials.email,
      password: credentials.password,
      ...(credentials.organizationSlug ? { organizationSlug: credentials.organizationSlug } : {}),
    });
  if (response.status !== 200) {
    throw new Error(
      `loginAs(${credentials.email}) esperava 200, recebeu ${response.status}: ${JSON.stringify(response.body)}`,
    );
  }

  const cookie = extractRefreshCookie(response.headers);
  const tokens = response.body.tokens as { accessToken: string };

  return {
    accessToken: tokens.accessToken,
    refreshCookiePair: cookie.cookiePair,
    refreshCookieHeader: cookie.rawHeader,
    refreshTokenValue: cookie.value,
    body: response.body as Record<string, unknown>,
  };
}
