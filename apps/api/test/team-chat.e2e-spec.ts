import { TeamChatPageSchema, TeamChatUnreadSchema, TeamMessageSchema } from '@shapeiro/contracts';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createPhase0TestContext, loginAs, PHASE0_TEST_ALLOWED_ORIGIN, type Phase0TestContext, teardownPhase0TestContext,
} from './helpers/phase0-test-harness';

/** ADR-021 — chat da equipe: conversa da academia, não lidas por pessoa, só o autor apaga, nada vaza entre academias. */
describe('Chat da equipe (CHAT-01..CHAT-05)', () => {
  let ctx: Phase0TestContext;
  let admin: string;
  let staff: string;
  let otherGym: string;

  const api = (token: string) => {
    const base = (req: request.Test) => req.set('Authorization', `Bearer ${token}`).set('Origin', PHASE0_TEST_ALLOWED_ORIGIN);
    return {
      get: (path: string) => base(request(ctx.httpServer).get(`/api/v1${path}`)),
      post: (path: string, body: object = {}) => base(request(ctx.httpServer).post(`/api/v1${path}`)).send(body),
      del: (path: string) => base(request(ctx.httpServer).delete(`/api/v1${path}`)),
    };
  };
  const unread = async (token: string) => TeamChatUnreadSchema.parse((await api(token).get('/team-chat/unread').expect(200)).body).unread;

  beforeAll(async () => {
    ctx = await createPhase0TestContext();
    admin = (await loginAs(ctx.httpServer, ctx.fixtures.orgA.adminA)).accessToken;
    staff = (await loginAs(ctx.httpServer, ctx.fixtures.orgA.staffA1)).accessToken;
    otherGym = (await loginAs(ctx.httpServer, ctx.fixtures.orgB.adminB)).accessToken;
    await api(admin).post('/team-chat/read').expect(204);
    await api(staff).post('/team-chat/read').expect(204);
  });

  afterAll(async () => {
    if (!ctx) return;
    await ctx.prisma.teamMessage.deleteMany({ where: { organizationId: { in: [ctx.fixtures.orgA.id, ctx.fixtures.orgB.id] } } });
    await teardownPhase0TestContext(ctx);
  });

  it('CHAT-01: qualquer pessoa da equipe escreve; a mensagem volta aparada e marcada como minha', async () => {
    const sent = TeamMessageSchema.parse((await api(staff).post('/team-chat/messages', { body: '  Chegou a encomenda de anilhas  ' }).expect(201)).body);
    expect(sent.body).toBe('Chegou a encomenda de anilhas');
    expect(sent.mine).toBe(true);
    await api(staff).post('/team-chat/messages', { body: '   ' }).expect(400);
  });

  it('CHAT-02: quem não escreveu vê a mensagem como não lida até abrir o chat', async () => {
    expect(await unread(admin)).toBe(1);
    expect(await unread(staff)).toBe(0);
    const page = TeamChatPageSchema.parse((await api(admin).get('/team-chat/messages').expect(200)).body);
    expect(page.items.at(-1)?.body).toBe('Chegou a encomenda de anilhas');
    expect(page.items.at(-1)?.mine).toBe(false);
    await api(admin).post('/team-chat/read').expect(204);
    expect(await unread(admin)).toBe(0);
  });

  it('CHAT-03: "after" traz só as novas e "before" pagina para trás em ordem', async () => {
    const first = TeamMessageSchema.parse((await api(admin).post('/team-chat/messages', { body: 'um' }).expect(201)).body);
    await api(admin).post('/team-chat/messages', { body: 'dois' }).expect(201);
    await api(admin).post('/team-chat/messages', { body: 'três' }).expect(201);
    const after = TeamChatPageSchema.parse((await api(staff).get(`/team-chat/messages?after=${first.id}`).expect(200)).body);
    expect(after.items.map((m) => m.body)).toEqual(['dois', 'três']);
    const latest = TeamChatPageSchema.parse((await api(staff).get('/team-chat/messages?limit=2').expect(200)).body);
    expect(latest.items.map((m) => m.body)).toEqual(['dois', 'três']);
    expect(latest.hasMore).toBe(true);
    const older = TeamChatPageSchema.parse((await api(staff).get(`/team-chat/messages?limit=2&before=${latest.items[0]!.id}`).expect(200)).body);
    expect(older.items.map((m) => m.body)).toEqual(['Chegou a encomenda de anilhas', 'um']);
  });

  it('CHAT-04: só quem escreveu apaga; apagada some da conversa', async () => {
    const msg = TeamMessageSchema.parse((await api(staff).post('/team-chat/messages', { body: 'apagar depois' }).expect(201)).body);
    await api(admin).del(`/team-chat/messages/${msg.id}`).expect(403);
    await api(staff).del(`/team-chat/messages/${msg.id}`).expect(204);
    const page = TeamChatPageSchema.parse((await api(admin).get('/team-chat/messages').expect(200)).body);
    expect(page.items.some((m) => m.id === msg.id)).toBe(false);
    await api(staff).del(`/team-chat/messages/${msg.id}`).expect(404);
  });

  it('CHAT-05: outra academia não vê, não conta como não lida e não usa id daqui como cursor', async () => {
    const page = TeamChatPageSchema.parse((await api(otherGym).get('/team-chat/messages').expect(200)).body);
    expect(page.items).toEqual([]);
    expect(await unread(otherGym)).toBe(0);
    const ours = TeamChatPageSchema.parse((await api(admin).get('/team-chat/messages?limit=1').expect(200)).body).items[0]!;
    await api(otherGym).get(`/team-chat/messages?before=${ours.id}`).expect(404);
    await api(otherGym).del(`/team-chat/messages/${ours.id}`).expect(404);
  });
});
