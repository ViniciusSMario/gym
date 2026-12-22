/** Onde a pessoa está decide o passo a passo: cada navegador guarda o "adicionar à tela inicial" num lugar. */
export type InstallPlatform = 'ios' | 'android' | 'desktop';

export function installPlatform(userAgent: string, maxTouchPoints: number): InstallPlatform {
  // O iPad se apresenta como Mac; o toque entrega
  if (/iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1)) return 'ios';
  return /Android/.test(userAgent) ? 'android' : 'desktop';
}

export const INSTALL_READY_EVENT = 'shapeiro:install-ready';

/** Oferta de instalar do Chrome e do Edge (fora do padrão web, por isso sem tipo no TypeScript). */
export interface InstallPrompt extends Event {
  prompt(): Promise<void>;
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

declare global {
  interface Window { __installPrompt?: InstallPrompt | null }
}

/** Vai no <head>: o navegador oferece a instalação uma vez só, às vezes antes de o React acordar. */
export const captureInstallPromptScript = `addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  window.__installPrompt = e;
  dispatchEvent(new Event('${INSTALL_READY_EVENT}'));
});`;
