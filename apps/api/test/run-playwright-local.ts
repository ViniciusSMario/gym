/** Executa o Playwright com API, Web e fixtures isoladas no PostgreSQL de teste. */
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { createServer } from 'node:net';
import { join, resolve } from 'node:path';
import { DEFAULT_ROLE_PERMISSIONS } from '@shapeiro/contracts';
import { PasswordService } from '../src/modules/auth/password.service';
import { importExerciseCatalog } from '../src/modules/exercises/exercise-catalog';
import { PrismaService } from '../src/prisma/prisma.service';
import { removeOperationalData, seedPhase0Fixtures, type Phase0Fixtures } from './helpers/phase0-test-harness';

const root = process.cwd();
const apiPort = 3303;
const webPort = 3302;
const apiBase = `http://localhost:${apiPort}/api/v1`;
const webBase = `http://localhost:${webPort}`;
const webDistDir = `.next-e2e-${process.pid}`;
const apiDistDir = resolve(root, 'apps/api', `.dist-e2e-${process.pid}`);
const outputDir = `/tmp/shapeiro-playwright-${process.pid}`;

function assertTestDatabase(): void {
  const raw = process.env.DATABASE_URL;
  if (!raw) throw new Error('Defina DATABASE_URL para um banco PostgreSQL dedicado de teste.');
  const url = new URL(raw);
  if (!/test/i.test(url.pathname) || !['localhost', '127.0.0.1'].includes(url.hostname)) {
    throw new Error('O Playwright local exige um banco de teste em localhost.');
  }
}

async function assertPortFree(port: number): Promise<void> {
  await new Promise<void>((done, reject) => {
    const server = createServer();
    server.once('error', () => reject(new Error(`Porta local ${port} ocupada; libere-a antes do Playwright.`)));
    server.listen(port, '127.0.0.1', () => server.close(() => done()));
  });
}

function start(command: string, args: string[], cwd: string, env: NodeJS.ProcessEnv): ChildProcess {
  return spawn(command, args, { cwd, env, detached: true, stdio: 'ignore' });
}

async function waitFor(url: string, child: ChildProcess): Promise<void> {
  for (let attempt = 0; attempt < 150; attempt += 1) {
    if (child.exitCode !== null) throw new Error(`Servidor local encerrou antes de responder: ${url}`);
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(1000) });
      if (response.ok) return;
    } catch { /* O servidor ainda está iniciando. */ }
    await new Promise((resolveWait) => setTimeout(resolveWait, 200));
  }
  throw new Error(`Servidor local não respondeu em 30 segundos: ${url}`);
}

function groupAlive(pid: number): boolean {
  try { process.kill(-pid, 0); return true; } catch { return false; }
}

/**
 * Encerra o grupo inteiro (o Next sobe processos filhos) e só volta quando ninguém
 * do grupo está vivo: senão um filho atrasado recria o diretório de build já apagado.
 */
async function stop(child: ChildProcess | undefined): Promise<void> {
  if (!child?.pid) return;
  const pid = child.pid;
  try { process.kill(-pid, 'SIGTERM'); } catch { /* Já encerrou. */ }
  for (let waited = 0; waited < 10_000 && groupAlive(pid); waited += 200) {
    await new Promise((done) => setTimeout(done, 200));
  }
  if (groupAlive(pid)) {
    try { process.kill(-pid, 'SIGKILL'); } catch { /* Já encerrou. */ }
    await new Promise((done) => setTimeout(done, 500));
  }
}

/** Dono da academia A com as permissões padrão de dono, para as telas da recepção (Fase 1). */
async function seedOwner(prisma: PrismaService, fixtures: Phase0Fixtures): Promise<{ email: string }> {
  const orgId = fixtures.orgA.id;
  const role = await prisma.role.create({ data: { organizationId: orgId, code: 'OWNER', name: 'Dono', isSystem: true } });
  const permissions = await prisma.permission.findMany({ where: { key: { in: [...DEFAULT_ROLE_PERMISSIONS.OWNER] } } });
  await prisma.rolePermission.createMany({
    data: permissions.map((perm) => ({ organizationId: orgId, roleId: role.id, permissionId: perm.id })),
  });
  const email = `owner.a.${fixtures.runId}@phase0.test`;
  const passwordHash = await new PasswordService().hash(fixtures.orgA.adminA.password);
  await prisma.user.create({
    data: { organizationId: orgId, roleId: role.id, email, passwordHash, fullName: 'Dono Tenant A', status: 'ACTIVE', allUnitsAccess: true },
  });
  return { email };
}

async function removeFixtures(prisma: PrismaService, fixtures: Phase0Fixtures): Promise<void> {
  const where = { organizationId: { in: [fixtures.orgA.id, fixtures.orgB.id] } };
  await removeOperationalData(prisma, [fixtures.orgA.id, fixtures.orgB.id]);
  await prisma.auditLog.deleteMany({ where });
  await prisma.refreshToken.deleteMany({ where });
  await prisma.userUnitAccess.deleteMany({ where });
  await prisma.user.deleteMany({ where });
  await prisma.rolePermission.deleteMany({ where });
  await prisma.role.deleteMany({ where });
  await prisma.unit.deleteMany({ where });
  await prisma.organizationModule.deleteMany({ where });
  await prisma.organization.deleteMany({ where: { id: { in: [fixtures.orgA.id, fixtures.orgB.id] } } });
}

async function removeGeneratedNextReferences(
  originalTsconfig: string | undefined,
  originalNextEnv: string | undefined,
): Promise<void> {
  const webRoot = resolve(root, 'apps/web');
  const tsconfigPath = resolve(webRoot, 'tsconfig.json');
  const config = JSON.parse(await readFile(tsconfigPath, 'utf8')) as { include?: string[] };
  if (config.include?.includes(`${webDistDir}/types/**/*.ts`)) {
    config.include = config.include.filter((entry) => entry !== `${webDistDir}/types/**/*.ts`);
    const original = originalTsconfig && JSON.parse(originalTsconfig) as { include?: string[] };
    const sameAsBefore = original &&
      JSON.stringify({ ...config, include: [...(config.include ?? [])].sort() }) ===
      JSON.stringify({ ...original, include: [...(original.include ?? [])].sort() });
    await writeFile(tsconfigPath, sameAsBefore ? originalTsconfig : `${JSON.stringify(config, null, 2)}\n`);
  }
  const envPath = resolve(webRoot, 'next-env.d.ts');
  const envText = await readFile(envPath, 'utf8');
  const generated = `./${webDistDir}/types/routes.d.ts`;
  if (envText.includes(generated)) {
    const cleaned = envText.replace(generated, './.next/types/routes.d.ts');
    await writeFile(envPath, originalNextEnv === cleaned ? originalNextEnv : cleaned);
  }
}

async function main(): Promise<void> {
  assertTestDatabase();
  await Promise.all([assertPortFree(apiPort), assertPortFree(webPort)]);
  process.env.NODE_ENV = 'test';
  const prisma = new PrismaService();
  let fixtures: Phase0Fixtures | undefined;
  let api: ChildProcess | undefined;
  let web: ChildProcess | undefined;
  let testPassed = false;
  let originalTsconfig: string | undefined;
  let originalNextEnv: string | undefined;
  let seededCatalog = false;
  const storageDir = await mkdtemp(join(tmpdir(), 'shapeiro-e2e-storage-'));
  try {
    const build = spawnSync(process.execPath, [
      resolve(root, 'node_modules/typescript/bin/tsc'),
      '-p', resolve(root, 'apps/api/tsconfig.build.json'),
      '--outDir', apiDistDir,
      '--incremental', 'false',
    ], { cwd: root, stdio: 'inherit', env: process.env });
    if (build.status !== 0) throw new Error('Build isolado da API falhou; a demo não foi alterada.');

    await prisma.$connect();
    fixtures = await seedPhase0Fixtures(prisma, new PasswordService());
    const ownerA = await seedOwner(prisma, fixtures);
    // Biblioteca de exercícios (Fase 2): o banco de teste só recebe o catálogo durante a execução.
    if ((await prisma.exercise.count({ where: { source: 'CATALOG' } })) === 0) {
      seededCatalog = true;
      await importExerciseCatalog(prisma);
    }
    api = start(process.execPath, [resolve(apiDistDir, 'main.js')], root, {
      ...process.env, NODE_ENV: 'test', API_PORT: String(apiPort), API_HOST: '127.0.0.1',
      CORS_ORIGINS: webBase, JWT_ACCESS_SECRET: 'test-jwt-secret-not-for-prod-phase0-min-32-chars',
      PRISMA_SKIP_CONNECT: 'false', STORAGE_LOCAL_DIR: storageDir, WHATSAPP_SIMULADOR: '1', BRIDGE_API_URL: apiBase,
    });
    await waitFor(`${apiBase}/health`, api);
    originalTsconfig = await readFile(resolve(root, 'apps/web/tsconfig.json'), 'utf8');
    originalNextEnv = await readFile(resolve(root, 'apps/web/next-env.d.ts'), 'utf8');
    web = start(process.execPath,
      [resolve(root, 'node_modules/next/dist/bin/next'), 'dev', '--port', String(webPort), '--hostname', '127.0.0.1'],
      resolve(root, 'apps/web'), {
        ...process.env, NODE_ENV: 'development', NEXT_DIST_DIR: webDistDir,
        NEXT_TELEMETRY_DISABLED: '1', NEXT_PUBLIC_API_URL: apiBase,
      });
    await waitFor(`${webBase}/login`, web);

    console.log(`Playwright local: Web ${webBase}, API ${apiBase}`);
    const runner = spawn(resolve(root, 'node_modules/.bin/playwright'),
      ['test', '--config=e2e/playwright.config.ts', `--output=${outputDir}`,
        ...(process.env.E2E_GREP ? ['--grep', process.env.E2E_GREP] : [])], {
        cwd: resolve(root, 'apps/web'), stdio: 'inherit',
        env: { ...process.env, PLAYWRIGHT_BASE_URL: webBase, E2E_API_URL: apiBase,
          E2E_ADMIN_A_EMAIL: fixtures.orgA.adminA.email,
          E2E_ADMIN_B_EMAIL: fixtures.orgB.adminB.email,
          E2E_ADMIN_A_PASSWORD: fixtures.orgA.adminA.password,
          E2E_ADMIN_B_PASSWORD: fixtures.orgB.adminB.password,
          E2E_OWNER_A_EMAIL: ownerA.email },
      });
    const exitCode = await new Promise<number>((done) => runner.once('exit', (code) => done(code ?? 1)));
    testPassed = exitCode === 0;
    if (exitCode !== 0) process.exitCode = exitCode;
  } finally {
    await stop(web);
    await stop(api);
    if (fixtures) await removeFixtures(prisma, fixtures);
    if (seededCatalog) await prisma.exercise.deleteMany({ where: { source: 'CATALOG' } });
    await rm(storageDir, { recursive: true, force: true });
    await prisma.$disconnect();
    await rm(apiDistDir, { recursive: true, force: true });
    await rm(resolve(root, 'apps/web', webDistDir), { recursive: true, force: true });
    await removeGeneratedNextReferences(originalTsconfig, originalNextEnv);
    if (testPassed) await rm(outputDir, { recursive: true, force: true });
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
