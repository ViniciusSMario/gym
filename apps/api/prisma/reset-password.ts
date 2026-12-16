/**
 * Troca a senha de alguém da equipe direto no servidor (Fase 9). Serve para quando o único dono
 * esquece a senha numa instalação própria, que não tem recuperação por e-mail.
 *
 *   Docker:     docker compose exec api /app/node_modules/.bin/tsx apps/api/prisma/reset-password.ts dono@academia.com
 *   Sem Docker: node --env-file=.env --import tsx apps/api/prisma/reset-password.ts dono@academia.com
 *
 * A senha nova é pedida no terminal (não aparece na tela nem no histórico). Todas as sessões abertas
 * dessa pessoa caem e a troca fica registrada na auditoria.
 */
import { PrismaClient } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { createInterface } from 'node:readline';

/** Uma leitura só para as duas perguntas: com a entrada vinda de um pipe, a primeira não engole a segunda. */
function createPrompt(): { ask: (question: string) => Promise<string>; close: () => void } {
  const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: Boolean(process.stdin.isTTY) });
  const muted = rl as unknown as { _writeToOutput: (text: string) => void; output: NodeJS.WriteStream };
  muted._writeToOutput = (text: string) => { if (text.includes('\n')) muted.output.write('\n'); };
  const lines: string[] = [];
  const waiting: Array<{ resolve: (line: string) => void; reject: (error: Error) => void }> = [];
  let ended = false;
  rl.on('line', (line) => { const next = waiting.shift(); if (next) next.resolve(line); else lines.push(line); });
  rl.on('close', () => { ended = true; for (const next of waiting.splice(0)) next.reject(new Error('a entrada terminou antes da senha.')); });
  return {
    ask(question: string) {
      process.stdout.write(question);
      const ready = lines.shift();
      if (ready !== undefined) { process.stdout.write('\n'); return Promise.resolve(ready); }
      if (ended) return Promise.reject(new Error('a entrada terminou antes da senha.'));
      return new Promise((resolve, reject) => waiting.push({ resolve, reject }));
    },
    close: () => rl.close(),
  };
}

async function main(): Promise<void> {
  const email = (process.argv[2] ?? '').trim().toLowerCase();
  if (!email.includes('@')) {
    console.error('Uso: tsx prisma/reset-password.ts email@da.pessoa');
    process.exit(2);
  }
  const prisma = new PrismaClient();
  try {
    const users = await prisma.user.findMany({ where: { email: { equals: email, mode: 'insensitive' } }, select: { id: true, organizationId: true, fullName: true } });
    if (users.length !== 1) {
      console.error(users.length === 0 ? 'Ninguém da equipe tem esse e-mail.' : 'Mais de uma conta com esse e-mail; nada foi alterado.');
      process.exit(1);
    }
    let password = process.env.SHAPEIRO_NOVA_SENHA;
    if (password === undefined) {
      const prompt = createPrompt();
      try {
        password = await prompt.ask('Nova senha (mínimo 8 caracteres): ');
        if (password !== await prompt.ask('Repita a nova senha: ')) {
          console.error('As senhas não conferem. Nada foi alterado.');
          process.exit(1);
        }
      } finally {
        prompt.close();
      }
    }
    if (password.length < 8 || password.length > 128) {
      console.error('A senha precisa ter de 8 a 128 caracteres. Nada foi alterado.');
      process.exit(1);
    }
    const rounds = Math.max(12, Number(process.env.BCRYPT_SALT_ROUNDS) || 12);
    const user = users[0]!;
    const now = new Date();
    await prisma.$transaction([
      prisma.user.update({ where: { id: user.id }, data: { passwordHash: await bcrypt.hash(password, rounds), passwordChangedAt: now } }),
      prisma.refreshToken.updateMany({ where: { userId: user.id, revokedAt: null }, data: { revokedAt: now } }),
      prisma.auditLog.create({
        data: { organizationId: user.organizationId, action: 'user.password_reset_cli', resourceType: 'user', resourceId: user.id, metadata: { via: 'servidor' } },
      }),
    ]);
    console.log(`Senha de ${user.fullName} trocada. As sessões abertas dessa pessoa foram encerradas.`);
  } finally {
    await prisma.$disconnect();
  }
}

void main().catch((error: unknown) => {
  console.error('Não foi possível trocar a senha:', error instanceof Error ? error.message : error);
  process.exit(1);
});
