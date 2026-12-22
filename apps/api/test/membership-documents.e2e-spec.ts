import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  ApiErrorEnvelopeSchema, ContractModelResponseSchema, DEFAULT_CONTRACT_BODY, DEFAULT_ROLE_PERMISSIONS, MemberAppInviteResponseSchema, MemberAuthResponseSchema, MemberCertificatesSchema,
  MemberContractSchema, MemberDetailSchema, MemberTodaySchema, PendingCertificatesSchema, type PermissionKey,
} from '@shapeiro/contracts';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDays, addMonths, businessDateOf } from '../src/common/utils/business-time';
import {
  createPhase0TestContext, loginAs, PHASE0_TEST_ALLOWED_ORIGIN, PHASE0_TEST_PASSWORD, type Phase0TestContext, removeOperationalData, teardownPhase0TestContext,
} from './helpers/phase0-test-harness';

const PASSWORD = 'SenhaDoAluno#2026';
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const PDF = Buffer.from('%PDF-1.4\n1 0 obj <<>> endobj\ntrailer <<>>\n%%EOF\n');

/** Contrato de adesão e atestado médico, da academia ao app do aluno, contra a API real e o PostgreSQL de teste. */
describe('Contrato e atestado (CT-01..CT-08)', () => {
  let ctx: Phase0TestContext;
  let owner: string; let reception: string; let instructor: string; let ownerB: string;
  let unitId: string; let organizationId: string; let today: string; let storageDir: string;
  let ana = ''; let leo = ''; let dia = '';
  const created = { userIds: [] as string[], roleIds: [] as string[] };
  const previousDir = process.env.STORAGE_LOCAL_DIR;

  const staff = (token: string) => {
    const auth = (req: request.Test) => req.set('Authorization', `Bearer ${token}`).set(token === ownerB ? {} : { 'x-unit-id': unitId });
    const write = (req: request.Test) => auth(req).set('Origin', PHASE0_TEST_ALLOWED_ORIGIN);
    return {
      get: (path: string) => auth(request(ctx.httpServer).get(`/api/v1${path}`)),
      post: (path: string, body?: object) => write(request(ctx.httpServer).post(`/api/v1${path}`)).send(body ?? {}),
      put: (path: string, body: object) => write(request(ctx.httpServer).put(`/api/v1${path}`)).send(body),
      del: (path: string) => write(request(ctx.httpServer).delete(`/api/v1${path}`)),
      upload: (path: string, data: Buffer, type: string) => write(request(ctx.httpServer).post(`/api/v1${path}`)).set('Content-Type', type).send(data),
    };
  };
  const app = (token: string) => {
    const auth = (req: request.Test) => req.set('Authorization', `Bearer ${token}`).set('Origin', PHASE0_TEST_ALLOWED_ORIGIN);
    return {
      get: (path: string) => auth(request(ctx.httpServer).get(`/api/v1/member-app${path}`)),
      post: (path: string, body?: object) => auth(request(ctx.httpServer).post(`/api/v1/member-app${path}`)).send(body ?? {}),
      upload: (path: string, data: Buffer, type: string) => auth(request(ctx.httpServer).post(`/api/v1/member-app${path}`)).set('Content-Type', type).send(data),
    };
  };
  const why = (res: request.Response) => ApiErrorEnvelopeSchema.parse(res.body).error.details?.[0]?.code;

  async function userWithRole(orgId: string, roleCode: string, permissions: readonly PermissionKey[]) {
    const role = await ctx.prisma.role.create({ data: {
      organizationId: orgId, code: `${roleCode}_${ctx.fixtures.runId}`.toUpperCase().replace(/[^A-Z0-9_]/g, '_'), name: roleCode, isSystem: false,
    } });
    const perms = await ctx.prisma.permission.findMany({ where: { key: { in: [...permissions] } } });
    await ctx.prisma.rolePermission.createMany({ data: perms.map((p) => ({ organizationId: orgId, roleId: role.id, permissionId: p.id })) });
    const email = `${roleCode.toLowerCase()}.${ctx.fixtures.runId}@documentos.test`;
    const user = await ctx.prisma.user.create({ data: {
      organizationId: orgId, roleId: role.id, email, passwordHash: await ctx.passwordService.hash(PHASE0_TEST_PASSWORD), fullName: `Usuário ${roleCode}`, status: 'ACTIVE', allUnitsAccess: true,
    } });
    created.userIds.push(user.id); created.roleIds.push(role.id);
    return (await loginAs(ctx.httpServer, { email, password: PHASE0_TEST_PASSWORD })).accessToken;
  }
  const memberOf: Record<string, string> = {};
  async function newMember(key: string, data: object, planId: string): Promise<string> {
    const id = (await staff(reception).post('/members', data).expect(201)).body.id as string;
    memberOf[key] = id;
    await staff(reception).post('/subscriptions/sell', { unitId, memberId: id, planId, paymentMethod: 'PIX' }).expect(201);
    const { token } = MemberAppInviteResponseSchema.parse((await staff(reception).post(`/members/${id}/app-access/invite`).expect(201)).body);
    const res = await request(ctx.httpServer).post('/api/v1/member-app/auth/activate').set('Origin', PHASE0_TEST_ALLOWED_ORIGIN)
      .send({ token, email: `${key}.${ctx.fixtures.runId}@aluno.test`, password: PASSWORD }).expect(200);
    return MemberAuthResponseSchema.parse(res.body).accessToken;
  }
  const accessOf = async (key: string) => MemberDetailSchema.parse((await staff(reception).get(`/members/${memberOf[key]}`).expect(200)).body).access;
  const contract = async (token: string) => MemberContractSchema.parse((await app(token).get('/contract').expect(200)).body);
  const todayOf = async (token: string) => MemberTodaySchema.parse((await app(token).get('/today').expect(200)).body);
  const certificates = async (token: string) => MemberCertificatesSchema.parse((await app(token).get('/certificate').expect(200)).body);

  beforeAll(async () => {
    storageDir = await mkdtemp(join(tmpdir(), 'supineiro-doc-'));
    process.env.STORAGE_LOCAL_DIR = storageDir;
    ctx = await createPhase0TestContext();
    organizationId = ctx.fixtures.orgA.id; unitId = ctx.fixtures.orgA.unitA1Id;
    today = businessDateOf(new Date(), (await ctx.prisma.organization.findUniqueOrThrow({ where: { id: organizationId } })).timezone);
    owner = await userWithRole(organizationId, 'Dono', DEFAULT_ROLE_PERMISSIONS.OWNER);
    reception = await userWithRole(organizationId, 'Recepcao', DEFAULT_ROLE_PERMISSIONS.RECEPTIONIST);
    instructor = await userWithRole(organizationId, 'Professor', DEFAULT_ROLE_PERMISSIONS.INSTRUCTOR);
    ownerB = await userWithRole(ctx.fixtures.orgB.id, 'DonoB', DEFAULT_ROLE_PERMISSIONS.OWNER);
    const plan = async (name: string, billingCycle: string) => (await staff(owner).post('/plans', {
      name, slug: `${billingCycle.toLowerCase()}-${ctx.fixtures.runId}`, billingCycle, priceCents: 12_990, enrollmentFeeCents: 5_000, modalityIds: [],
    }).expect(201)).body.id as string;
    const [monthly, daily] = [await plan('Mensal completo', 'MONTHLY'), await plan('Diária avulsa', 'DAILY')];
    ana = await newMember('ana', { fullName: 'Ana Paula Souza', phone: '38997100001' }, monthly);
    leo = await newMember('leo', { fullName: 'Léo Martins Filho', phone: '38997100002', birthDate: addMonths(today, -12 * 15), legalGuardianName: 'Rosa Martins', documentNumber: '52998224725' }, monthly);
    dia = await newMember('dia', { fullName: 'Diego Diária Lima', phone: '38997100003' }, daily);
  });

  afterAll(async () => {
    if (previousDir === undefined) delete process.env.STORAGE_LOCAL_DIR; else process.env.STORAGE_LOCAL_DIR = previousDir;
    if (storageDir) await rm(storageDir, { recursive: true, force: true });
    if (!ctx) return;
    const orgIds = [organizationId, ctx.fixtures.orgB.id];
    const p = ctx.prisma;
    await removeOperationalData(p, orgIds);
    await p.auditLog.deleteMany({ where: { organizationId: { in: orgIds } } });
    await p.refreshToken.deleteMany({ where: { userId: { in: created.userIds } } });
    await p.user.deleteMany({ where: { id: { in: created.userIds } } });
    await p.rolePermission.deleteMany({ where: { roleId: { in: created.roleIds } } });
    await p.role.deleteMany({ where: { id: { in: created.roleIds } } });
    await teardownPhase0TestContext(ctx);
  });

  it('CT-01: sem modelo nada é pedido e a regra não liga; só o dono escreve o contrato', async () => {
    expect(await contract(ana)).toMatchObject({ status: 'NONE', pending: null, signed: [] });
    expect((await todayOf(ana)).contractPending).toBeNull();
    expect(why(await staff(owner).put('/business-rules', { settings: { requireSignedContract: true } }).expect(409))).toBe('contract_model_missing');

    const input = { title: 'Contrato de adesão', body: DEFAULT_CONTRACT_BODY };
    await staff(reception).put('/contracts/model', input).expect(403);
    await staff(instructor).get('/contracts/model').expect(403);
    await staff(owner).put('/contracts/model', { ...input, body: `${input.body} {nome}` }).expect(400);
    const saved = ContractModelResponseSchema.parse((await staff(owner).put('/contracts/model', input).expect(200)).body);
    // Diária fica de fora da conta
    expect(saved).toMatchObject({ model: { version: 1 }, required: false, total: 2, signed: 0 });
    expect(saved.pending.map((p) => p.name)).toEqual(['Ana Paula Souza', 'Léo Martins Filho']);
    // Salvar igual não cria versão; a outra academia não vê o texto
    expect(ContractModelResponseSchema.parse((await staff(owner).put('/contracts/model', input).expect(200)).body).model!.version).toBe(1);
    expect(ContractModelResponseSchema.parse((await staff(ownerB).get('/contracts/model').expect(200)).body)).toMatchObject({ model: null, total: 0 });
  });

  it('CT-02: aluno lê o contrato preenchido e aceita; mudou o texto, precisa ler de novo', async () => {
    const first = await contract(ana);
    expect(first).toMatchObject({ status: 'PENDING', pending: { needsDocument: true, needsGuardian: false, signerName: 'Ana Paula Souza' } });
    expect(first.pending!.body).toContain('Ana Paula Souza, CPF não informado');
    expect(first.pending!.body).toContain('R$ 129,90 por mês');
    expect(first.pending!.body).toContain('Taxa de matrícula: R$ 50,00');
    expect(first.pending!.body).not.toMatch(/[{}]/);
    expect((await todayOf(ana)).contractPending).toEqual({ required: false });

    await staff(owner).put('/contracts/model', { title: 'Contrato de adesão', body: `${DEFAULT_CONTRACT_BODY}\n\nCláusula nova.` }).expect(200);
    const sign = (body: object) => app(ana).post('/contract/sign', body);
    expect(why(await sign({ hash: first.pending!.hash, accepted: true, document: '11144477735' }).expect(409))).toBe('contract_changed');
    const next = await contract(ana);
    expect(next.pending!.body).toContain('Cláusula nova.');
    const hash = next.pending!.hash;
    await sign({ hash, accepted: false, document: '11144477735' }).expect(400);
    expect(why(await sign({ hash, accepted: true }).expect(400))).toBe('required');
    await sign({ hash, accepted: true, document: '11144477736' }).expect(400);

    const signed = MemberContractSchema.parse((await sign({ hash, accepted: true, document: '111.444.777-35' }).expect(200)).body);
    expect(signed).toMatchObject({ status: 'SIGNED', pending: null, signed: [{ hash, method: 'DIGITAL_ACCEPTANCE', signedByName: 'Ana Paula Souza', signedByDocument: '11144477735', current: true }] });
    // Tocar de novo não cria outro
    await sign({ hash, accepted: true, document: '11144477735' }).expect(200);
    const rows = await ctx.prisma.contract.findMany({ where: { organizationId, memberId: memberOf.ana } });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ status: 'SIGNED', renderedBody: next.pending!.body });
    expect(rows[0]!.signedIpAddress).toBeTruthy();
    expect((await todayOf(ana)).contractPending).toBeNull();
  });

  it('CT-03: versão nova não muda o que já foi assinado', async () => {
    await staff(owner).put('/contracts/model', { title: 'Contrato 2027', body: `${DEFAULT_CONTRACT_BODY}\n\nOutra cláusula.` }).expect(200);
    const view = await contract(ana);
    expect(view).toMatchObject({ status: 'SIGNED', signed: [{ title: 'Contrato de adesão' }] });
    expect(view.signed[0]!.body).toContain('Cláusula nova.');
    expect(view.signed[0]!.body).not.toContain('Outra cláusula.');
  });

  it('CT-04: menor de idade só com nome e CPF do responsável legal', async () => {
    const view = await contract(leo);
    expect(view.pending).toMatchObject({ needsGuardian: true, needsDocument: false, guardianName: 'Rosa Martins' });
    const hash = view.pending!.hash;
    const sign = (body: object) => app(leo).post('/contract/sign', { hash, accepted: true, ...body });
    expect(why(await sign({}).expect(400))).toBe('required');
    expect(why(await sign({ guardianName: 'Rosa Martins' }).expect(400))).toBe('required');
    await sign({ guardianName: 'Rosa Martins', guardianDocument: '52998224725' }).expect(400); // é o CPF do próprio aluno
    const signed = MemberContractSchema.parse((await sign({ guardianName: 'Rosa Martins', guardianDocument: '11144477735' }).expect(200)).body);
    expect(signed.signed[0]).toMatchObject({ signedByName: 'Rosa Martins', signedByDocument: '11144477735' });
  });

  it('CT-05: com a regra ligada, sem contrato não entra; papel libera; diária não precisa', async () => {
    await ctx.prisma.contract.deleteMany({ where: { organizationId, memberId: memberOf.leo } });
    await staff(owner).put('/business-rules', { settings: { requireSignedContract: true } }).expect(200);
    expect(await accessOf('ana')).toMatchObject({ allowed: true });
    expect(await accessOf('leo')).toMatchObject({ allowed: false, reason: 'Contrato pendente de assinatura.' });
    expect(await accessOf('dia')).toMatchObject({ allowed: true });
    expect((await contract(dia)).status).toBe('DAILY');
    expect((await todayOf(leo)).contractPending).toEqual({ required: true });
    expect(why(await staff(owner).del('/contracts/model').expect(409))).toBe('contract_required');

    const path = `/members/${memberOf.leo}/contract`;
    await staff(instructor).get(path).expect(403);
    await staff(ownerB).get(path).expect(404);
    await staff(ownerB).post(`${path}/paper`, { signedByName: 'Rosa Martins' }).expect(404);
    const paper = MemberContractSchema.parse((await staff(reception).post(`${path}/paper`, { signedByName: 'Rosa Martins' }).expect(200)).body);
    expect(paper).toMatchObject({ status: 'SIGNED', signed: [{ method: 'IN_PERSON_PAPER', signedByName: 'Rosa Martins' }] });
    expect(await accessOf('leo')).toMatchObject({ allowed: true });

    // Marcado por engano: só o dono desfaz, e só o de papel
    const id = paper.signed[0]!.id;
    await staff(reception).del(`/contracts/${id}/paper`).expect(403);
    expect(MemberContractSchema.parse((await staff(owner).del(`/contracts/${id}/paper`).expect(200)).body).status).toBe('PENDING');
    const digital = (await contract(ana)).signed[0]!.id;
    expect(why(await staff(owner).del(`/contracts/${digital}/paper`).expect(409))).toBe('not_paper');
    await staff(owner).put('/business-rules', { settings: { requireSignedContract: false } }).expect(200);
  });

  it('CT-06: aluno envia o atestado, a recepção aprova com validade e a entrada libera', async () => {
    await staff(owner).put('/business-rules', { settings: { requireValidMedicalCertificate: true } }).expect(200);
    expect(await accessOf('ana')).toMatchObject({ allowed: false, reason: 'Atestado médico ausente ou vencido.' });
    expect((await todayOf(ana)).certificateNotice).toEqual({ situation: 'MISSING', validUntil: null });

    const send = (query: string, data = PNG, type = 'image/png') => app(ana).upload(`/certificate?${query}`, data, type);
    await send(`issuedOn=${today}`).expect(400); // sem autorizar a guarda do dado de saúde
    await send(`issuedOn=${addDays(today, 1)}&consent=1`).expect(400);
    await send(`issuedOn=${addMonths(today, -13)}&consent=1`).expect(400);
    await send(`issuedOn=${today}&consent=1`, Buffer.from('<script>alert(1)</script>'), 'image/png').expect(415);
    await send(`issuedOn=${today}&consent=1`, PNG, 'application/pdf').expect(415);
    expect(await ctx.prisma.memberDocument.count({ where: { organizationId } })).toBe(0);

    await send(`issuedOn=${today}&consent=1`).expect(200);
    const sent = MemberCertificatesSchema.parse((await send(`issuedOn=${today}&consent=1`, PDF, 'application/pdf').expect(200)).body);
    expect(sent).toMatchObject({ situation: 'PENDING', required: true, items: [{ status: 'PENDING_REVIEW', isPdf: true, sentByMember: true }] });
    // O envio trocado saiu do disco junto
    expect(await readdir(join(storageDir, 'org', organizationId, 'documents'))).toHaveLength(1);
    expect(await accessOf('ana')).toMatchObject({ allowed: false, reason: 'Atestado médico ausente ou vencido.' });

    const pending = PendingCertificatesSchema.parse((await staff(reception).get('/certificates/pending').expect(200)).body);
    expect(pending).toMatchObject({ total: 1, items: [{ member: { id: memberOf.ana, name: 'Ana Paula Souza' } }] });
    const id = pending.items[0]!.id;
    await staff(instructor).get('/certificates/pending').expect(403);
    await staff(instructor).get(`/members/${memberOf.ana}/certificates`).expect(403);
    await staff(ownerB).post(`/certificates/${id}/review`, { decision: 'APPROVE', expiresOn: addMonths(today, 12) }).expect(404);
    await staff(reception).post(`/certificates/${id}/review`, { decision: 'APPROVE', expiresOn: addDays(today, -1) }).expect(400);
    const until = addMonths(today, 12);
    const approved = MemberCertificatesSchema.parse((await staff(reception).post(`/certificates/${id}/review`, { decision: 'APPROVE', expiresOn: until }).expect(200)).body);
    expect(approved).toMatchObject({ situation: 'VALID', validUntil: until });
    await staff(reception).post(`/certificates/${id}/review`, { decision: 'REJECT', reason: 'Mudei de ideia' }).expect(409);
    expect(await accessOf('ana')).toMatchObject({ allowed: true });
    expect((await todayOf(ana)).certificateNotice).toBeNull();
  });

  it('CT-07: recusado aparece com o motivo só para o próprio aluno; o arquivo abre só pelo link assinado', async () => {
    await app(leo).upload(`/certificate?issuedOn=${today}&consent=1`, PNG, 'image/png').expect(200);
    const item = (await certificates(leo)).items[0]!;
    expect(item.fileUrl).toMatch(/^\/member-document\/[^?]+\?exp=\d+&sig=[\w-]+$/);
    const file = await request(ctx.httpServer).get(`/api/v1${item.fileUrl}`).expect(200);
    expect(file.headers).toMatchObject({ 'content-type': 'image/png', 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' });
    await request(ctx.httpServer).get(`/api/v1/member-document/${item.id}`).expect(404);
    await request(ctx.httpServer).get(`/api/v1${item.fileUrl.replace('/member-document/', '/assessment-photo/')}`).expect(404);

    await staff(reception).post(`/certificates/${item.id}/review`, { decision: 'REJECT', reason: 'A foto está cortada, mande de novo.' }).expect(200);
    expect(await certificates(leo)).toMatchObject({ situation: 'REJECTED', items: [{ rejectionReason: 'A foto está cortada, mande de novo.' }] });
    expect((await todayOf(leo)).certificateNotice).toEqual({ situation: 'REJECTED', validUntil: null });
    expect(JSON.stringify(await certificates(ana))).not.toContain('cortada');

    await staff(reception).del(`/certificates/${item.id}`).expect(200);
    await request(ctx.httpServer).get(`/api/v1${item.fileUrl}`).expect(404);
    expect((await certificates(leo)).situation).toBe('MISSING');
  });

  it('CT-08: atestado entregue no balcão já entra aprovado; vencido volta a barrar', async () => {
    const path = `/members/${memberOf.leo}/certificates?issuedOn=${today}&expiresOn=${addMonths(today, 6)}`;
    await staff(instructor).upload(path, PNG, 'image/png').expect(403);
    await staff(ownerB).upload(path, PNG, 'image/png').expect(404);
    const saved = MemberCertificatesSchema.parse((await staff(reception).upload(path, PNG, 'image/png').expect(201)).body);
    expect(saved).toMatchObject({ situation: 'VALID', items: [{ status: 'APPROVED', sentByMember: false }] });
    expect(await accessOf('leo')).toMatchObject({ allowed: true });
    await ctx.prisma.memberDocument.updateMany({ where: { organizationId, memberId: memberOf.leo }, data: { expiresAt: new Date(Date.now() - 86_400_000) } });
    expect(await accessOf('leo')).toMatchObject({ allowed: false, reason: 'Atestado médico ausente ou vencido.' });
    expect((await todayOf(leo)).certificateNotice).toMatchObject({ situation: 'EXPIRED' });
    // Cadastro do aluno continua recebendo JSON normalmente na mesma família de rotas
    await staff(reception).get(`/members/${memberOf.leo}`).expect(200);
    const actions = (await ctx.prisma.auditLog.findMany({ where: { organizationId, OR: [{ action: { startsWith: 'contract.' } }, { action: { startsWith: 'certificate.' } }] }, select: { action: true } })).map((a) => a.action);
    for (const action of ['contract.model_saved', 'contract.signed', 'contract.paper_registered', 'contract.paper_undone', 'certificate.sent', 'certificate.approved', 'certificate.rejected', 'certificate.deleted']) expect(actions).toContain(action);
  });
});
