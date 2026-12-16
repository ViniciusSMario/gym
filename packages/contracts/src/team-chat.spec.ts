import { describe, expect, it } from 'vitest';
import { SendTeamMessageSchema, TEAM_MESSAGE_MAX, TeamChatListQuerySchema } from './team-chat';

describe('chat da equipe', () => {
  it('apara a mensagem e recusa vazia ou longa demais', () => {
    expect(SendTeamMessageSchema.parse({ body: '  bom dia, equipe  ' }).body).toBe('bom dia, equipe');
    expect(SendTeamMessageSchema.safeParse({ body: '   ' }).success).toBe(false);
    expect(SendTeamMessageSchema.safeParse({ body: 'a'.repeat(TEAM_MESSAGE_MAX + 1) }).success).toBe(false);
  });

  it('lista com limite padrão e não aceita before e after juntos', () => {
    expect(TeamChatListQuerySchema.parse({}).limit).toBe(50);
    expect(TeamChatListQuerySchema.parse({ limit: '20' }).limit).toBe(20);
    expect(TeamChatListQuerySchema.safeParse({ limit: '500' }).success).toBe(false);
    expect(TeamChatListQuerySchema.safeParse({ before: 'clx1', after: 'clx2' }).success).toBe(false);
  });
});
