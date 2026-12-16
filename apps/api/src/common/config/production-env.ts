/**
 * Conferência do ambiente de produção antes de a API subir (Fase 9). Valor de exemplo copiado do
 * `.env.example` ou senha de desenvolvimento não pode ir para o ar: a API se recusa a iniciar e diz o quê.
 */
const PLACEHOLDER = /CHANGE_ME|shapeiro_dev_only|ci_placeholder/i;

export function productionEnvProblems(env: NodeJS.ProcessEnv): string[] {
  const problems: string[] = [];
  const secret = env.JWT_ACCESS_SECRET ?? '';
  if (secret.length < 32) problems.push('JWT_ACCESS_SECRET precisa ter pelo menos 32 caracteres (gere com: openssl rand -base64 48).');
  else if (PLACEHOLDER.test(secret)) problems.push('JWT_ACCESS_SECRET ainda é o valor de exemplo: gere um novo com openssl rand -base64 48.');
  const db = env.DATABASE_URL ?? '';
  if (!db) problems.push('DATABASE_URL não está definido.');
  else if (PLACEHOLDER.test(db)) problems.push('DATABASE_URL usa a senha de exemplo: troque a senha do banco.');
  const cors = env.CORS_ORIGINS ?? '';
  if (!cors.trim()) problems.push('CORS_ORIGINS precisa ter o endereço da academia (ex.: https://academia.exemplo.com.br).');
  else if (PLACEHOLDER.test(cors)) problems.push('CORS_ORIGINS ainda é o valor de exemplo.');
  return problems;
}

export function assertProductionEnv(env: NodeJS.ProcessEnv = process.env): void {
  if (env.NODE_ENV !== 'production') return;
  const problems = productionEnvProblems(env);
  if (problems.length > 0) {
    throw new Error(`Configuração de produção incompleta:\n- ${problems.join('\n- ')}`);
  }
}
