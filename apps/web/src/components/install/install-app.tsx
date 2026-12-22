'use client';

import { useCallback, useEffect, useState } from 'react';
import { Button, DownloadIcon, Drawer, InnerCard, XIcon } from '@shapeiro/ui';
import { ptBR } from '../../i18n';
import { fillTemplate } from '../../lib/i18n-format';
import { INSTALL_READY_EVENT, installPlatform, type InstallPlatform } from '../../lib/install-app';
import { BrandIcon } from '../brand/brand-image';
import { useBrand } from '../brand/brand-provider';

const copy = ptBR.install;

/** Página de "sem conexão" quando a internet cai. Nada do sistema fica guardado no aparelho. */
export function ServiceWorkerRegister() {
  useEffect(() => {
    if (process.env.NODE_ENV !== 'production' || !('serviceWorker' in navigator)) return;
    navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).catch(() => undefined);
  }, []);
  return null;
}

/** `null` até saber (ou quando já está aberto como aplicativo): aí não há o que oferecer. */
function useInstallTarget(): { platform: InstallPlatform; canPrompt: boolean; secure: boolean } | null {
  const [target, setTarget] = useState<ReturnType<typeof useInstallTarget>>(null);
  useEffect(() => {
    const standalone = window.matchMedia('(display-mode: standalone)');
    const read = () => {
      const open = standalone.matches || (navigator as { standalone?: boolean }).standalone === true;
      setTarget(open ? null : {
        platform: installPlatform(navigator.userAgent, navigator.maxTouchPoints),
        canPrompt: Boolean(window.__installPrompt), secure: window.isSecureContext,
      });
    };
    const installed = () => { window.__installPrompt = null; setTarget(null); };
    read();
    window.addEventListener(INSTALL_READY_EVENT, read);
    window.addEventListener('appinstalled', installed);
    standalone.addEventListener('change', read);
    return () => {
      window.removeEventListener(INSTALL_READY_EVENT, read);
      window.removeEventListener('appinstalled', installed);
      standalone.removeEventListener('change', read);
    };
  }, []);
  return target;
}

/** Onde o navegador deixa, abre a instalação dele; nos outros (iPhone, Firefox), mostra o passo a passo. */
function useInstallAction() {
  const target = useInstallTarget();
  const [helpOpen, setHelpOpen] = useState(false);
  const start = useCallback(async () => {
    const offer = window.__installPrompt;
    if (!offer) { setHelpOpen(true); return; }
    window.__installPrompt = null; // cada oferta serve uma vez; se a pessoa recusar, o próximo toque ensina o caminho
    try {
      await offer.prompt();
      await offer.userChoice;
    } catch {
      setHelpOpen(true);
    }
  }, []);
  const help = target && <InstallHelp open={helpOpen} platform={target.platform} secure={target.secure} onClose={() => setHelpOpen(false)} />;
  return { target, start, help };
}

function InstallHelp({ open, platform, secure, onClose }: { open: boolean; platform: InstallPlatform; secure: boolean; onClose: () => void }) {
  const brand = useBrand();
  const onlyShortcut = !secure && platform !== 'ios';
  return (
    <Drawer open={open} title={copy.title} subtitle={fillTemplate(copy.subtitle, { name: brand.name })} onClose={onClose}
      footer={<Button onClick={onClose}>{copy.close}</Button>}>
      <div className="flex flex-col gap-5" data-testid="install-help" data-platform={platform}>
        <ol className="flex flex-col gap-4">
          {copy.steps[platform].map((step, i) => (
            <li key={step} className="flex items-start gap-3 text-[15px] leading-relaxed text-[var(--shapeiro-ink)]">
              <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-[var(--shapeiro-field)] text-[13px] font-semibold tabular-nums">{i + 1}</span>
              <span className="min-w-0">{step}</span>
            </li>
          ))}
        </ol>
        {platform === 'ios' && <p className="text-[13px] text-[var(--shapeiro-ink-muted)]">{copy.loginAgain}</p>}
        {onlyShortcut && <p className="text-[13px] text-[var(--shapeiro-ink-muted)]" data-testid="install-insecure">{copy.insecure}</p>}
      </div>
    </Drawer>
  );
}

/** Convite no alto do início; quem dispensa não vê de novo neste aparelho. */
export function InstallCard({ where, className = '' }: { where: 'aluno' | 'painel'; className?: string }) {
  const { target, start, help } = useInstallAction();
  const key = `shapeiro.install.${where}`;
  const [dismissed, setDismissed] = useState(true);
  useEffect(() => {
    try { setDismissed(localStorage.getItem(key) === 'dispensado'); } catch { setDismissed(false); }
  }, [key]);
  if (!target || dismissed) return null;
  const dismiss = () => {
    setDismissed(true);
    try { localStorage.setItem(key, 'dispensado'); } catch { /* sem armazenamento, volta na próxima visita */ }
  };
  return (
    <>
      <InnerCard padding="sm" className={`flex items-center gap-3 ${className}`} data-testid="install-card">
        <BrandIcon className="h-10 w-10 shrink-0" />
        <div className="min-w-0 flex-1">
          <p className="text-[14px] font-semibold leading-snug text-[var(--shapeiro-ink)]">{copy.cardTitle}</p>
          <p className="text-[12px] leading-snug text-[var(--shapeiro-ink-muted)]">{copy.cardText}</p>
        </div>
        <Button size="sm" variant="accent" className="shrink-0" onClick={() => void start()} data-testid="install-card-start">{copy.action}</Button>
        <button type="button" onClick={dismiss} aria-label={copy.dismiss} data-testid="install-card-dismiss"
          className="-mr-1 grid h-9 w-7 shrink-0 place-items-center text-[var(--shapeiro-ink-muted)]"><XIcon size={15} /></button>
      </InnerCard>
      {help}
    </>
  );
}

/** Entrada fixa: na conta do aluno e no pé do menu do painel. Some quando já está aberto como aplicativo. */
export function InstallButton({ variant, compact = false }: { variant: 'row' | 'rail'; compact?: boolean }) {
  const { target, start, help } = useInstallAction();
  if (!target) return null;
  return (
    <>
      {variant === 'row' ? (
        <div className="flex items-center justify-between gap-3 border-t border-[var(--shapeiro-border)] pt-4">
          <span className="text-[14px] text-[var(--shapeiro-ink)]">{copy.row}</span>
          <Button size="sm" variant="secondary" leftIcon={<DownloadIcon size={14} />} onClick={() => void start()} data-testid="install-open">{copy.action}</Button>
        </div>
      ) : (
        <button type="button" onClick={() => void start()} title={compact ? copy.menu : undefined} aria-label={copy.menu} data-testid="install-open"
          className={`mb-2 flex w-full items-center gap-2.5 rounded-[12px] px-2.5 py-[8px] text-[14.5px] font-medium text-[var(--shapeiro-rail-muted)] transition-[background-color,color] duration-150 hover:bg-[var(--shapeiro-rail-hover)] hover:text-[var(--shapeiro-rail-ink)] ${compact ? 'justify-center' : ''}`}>
          <DownloadIcon size={16} className="shrink-0" />{!compact && <span className="truncate">{copy.menu}</span>}
        </button>
      )}
      {help}
    </>
  );
}
