/** Marca deixada pelo login para o painel fazer a entrada em sequência uma única vez (ADR-022). */
export const WELCOME_FLAG = 'shapeiro.welcome';

export function markWelcome(): void {
  try { window.sessionStorage.setItem(WELCOME_FLAG, '1'); } catch { /* navegação privada sem storage: entra sem efeito */ }
}
