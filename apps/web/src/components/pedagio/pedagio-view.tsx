'use client';

import { useState } from 'react';
import { ArrowUpIcon, BadgeCheckIcon, BandCard, CheckIcon, InnerCard } from '@shapeiro/ui';
import { ptBR } from '../../i18n';
import { fillTemplate } from '../../lib/i18n-format';
import { PEDAGIO, linkSeguir, pedagioConfigurado } from '../../lib/pedagio';
import { AdminPageHeader } from '../admin/page-header';
import { ShapeiroMascot } from '../brand/shapeiro-mascot';
import { QrCode } from '../qr-code';

const copy = ptBR.admin.pedagio;
const STORAGE_KEY = 'shapeiro-pedagio-pago';

/** Logo do X (ex-Twitter). Herda a cor do texto. */
function XLogo({ size = 15 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24h-6.657l-5.214-6.817-5.966 6.817H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231 5.45-6.231Zm-1.161 17.52h1.833L7.084 4.126H5.117L17.083 19.77Z" />
    </svg>
  );
}

/** Pedágio: a tela de agradecimento do dono. O sistema é de graça; o pedágio é seguir quem fez (lib/pedagio.ts). */
export function PedagioView() {
  const [pago, setPago] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      return window.localStorage.getItem(STORAGE_KEY) === '1';
    } catch {
      return false;
    }
  });

  const seguir = () => {
    window.open(linkSeguir(PEDAGIO.xUsuario), '_blank', 'noopener,noreferrer');
    setPago(true);
    try {
      window.localStorage.setItem(STORAGE_KEY, '1');
    } catch {
      /* localStorage pode estar bloqueado; o passo segue funcionando sem lembrar */
    }
  };

  const [copied, setCopied] = useState<'br' | 'key' | null>(null);
  const copiar = async (texto: string, qual: 'br' | 'key') => {
    try {
      await navigator.clipboard.writeText(texto);
      setCopied(qual);
      window.setTimeout(() => setCopied((c) => (c === qual ? null : c)), 2000);
    } catch {
      /* sem permissão de área de transferência: a chave continua visível para copiar à mão */
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <AdminPageHeader title={ptBR.admin.nav.pedagio} />

      {!pedagioConfigurado() ? (
        <BandCard>
          <InnerCard className="text-[14px] text-[var(--shapeiro-ink-muted)]">{copy.notConfigured}</InnerCard>
        </BandCard>
      ) : (
        <>
          <BandCard>
            <InnerCard className="flex flex-col items-start gap-4 p-6 sm:flex-row sm:items-center sm:gap-7" art="dumbbell">
              <ShapeiroMascot className="h-20 w-20 shrink-0" state="idle" mood="happy" />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--shapeiro-border)] bg-[var(--shapeiro-field)] px-3 py-1 text-[12px] font-medium text-[var(--shapeiro-ink-soft)]">
                    <BadgeCheckIcon size={13} /> {copy.badge}
                  </span>
                  <span className="inline-flex items-center rounded-full bg-[var(--shapeiro-ink)] px-3 py-1 text-[12px] font-medium text-[var(--shapeiro-paper)]">
                    {copy.badgeBasic}
                  </span>
                </div>
                <h2 className="mt-3 font-display text-[30px] font-semibold leading-[1.1] tracking-[-0.015em] text-[var(--shapeiro-ink)]">
                  {copy.title}
                  <br />
                  <span className="text-[var(--shapeiro-accent)]">{copy.titleAccent}</span>
                </h2>
                <p className="mt-3 max-w-prose text-[14px] leading-relaxed text-[var(--shapeiro-ink-muted)]">{copy.intro1}</p>
                <p className="mt-2.5 max-w-prose text-[14px] leading-relaxed text-[var(--shapeiro-ink-muted)]">{copy.intro2}</p>
                {PEDAGIO.korely && (
                  <a
                    href={PEDAGIO.korely}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-4 inline-flex items-center gap-2 rounded-full bg-[var(--shapeiro-accent)] px-5 py-2.5 text-[14px] font-semibold text-white transition-opacity hover:opacity-90"
                    data-testid="pedagio-korely"
                  >
                    {copy.korelyCta}
                    <ArrowUpIcon size={16} className="rotate-45" />
                  </a>
                )}
              </div>
            </InnerCard>
          </BandCard>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1.08fr_0.92fr]">
            {PEDAGIO.pix.chave && (
              <div className="flex h-full flex-col justify-center overflow-hidden rounded-[22px] border border-white/10 bg-[#0f0f12] p-6 text-white shadow-[0_24px_70px_-30px_rgba(0,0,0,0.8)]">
                <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:gap-6">
                  {PEDAGIO.pix.copiaECola && (
                    <div className="shrink-0 self-center sm:self-start">
                      <QrCode value={PEDAGIO.pix.copiaECola} label={copy.cafeQrAlt} size={132} />
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="font-display text-[11px] font-semibold uppercase tracking-[0.14em] text-[#e6b450]">{copy.cafeTag}</p>
                    <h3 className="mt-1.5 font-display text-[23px] font-semibold leading-[1.1] tracking-[-0.015em] text-white">{copy.cafeTitle}</h3>
                    <p className="mt-2 text-[13.5px] leading-relaxed text-white/65">{copy.cafeText}</p>
                    <div className="mt-4 flex flex-wrap items-center gap-2.5">
                      {PEDAGIO.pix.copiaECola && (
                        <button
                          type="button"
                          onClick={() => void copiar(PEDAGIO.pix.copiaECola, 'br')}
                          className="inline-flex items-center gap-2 rounded-full bg-[#e6b450] px-4 py-2.5 text-[13.5px] font-semibold text-[#1a1407] transition-opacity hover:opacity-90"
                          data-testid="pix-copia-cola"
                        >
                          {copied === 'br' ? <><CheckIcon size={15} /> {copy.cafeCopied}</> : copy.cafeCopyBr}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void copiar(PEDAGIO.pix.chave, 'key')}
                        className="inline-flex items-center gap-2 rounded-full border border-white/20 px-4 py-2.5 text-[13.5px] font-semibold text-white transition-colors hover:bg-white/10"
                        data-testid="pix-copia-chave"
                      >
                        {copied === 'key' ? <><CheckIcon size={15} /> {copy.cafeCopied}</> : copy.cafeCopyKey}
                      </button>
                    </div>
                    <p className="mt-3.5 break-all font-mono text-[11.5px] text-white/40">{copy.cafeKeyLabel}: {PEDAGIO.pix.chave}</p>
                  </div>
                </div>
              </div>
            )}

            <div className="flex flex-col gap-4">
              <div className="flex flex-col gap-4 rounded-[22px] border border-[var(--shapeiro-border)] bg-[var(--shapeiro-card)] p-5 shadow-[var(--shapeiro-shadow-card)]">
                <div className="flex items-center gap-3">
                  <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-[var(--shapeiro-ink)] text-[var(--shapeiro-paper)]">
                    <XLogo size={18} />
                  </span>
                  <div className="min-w-0">
                    <p className="text-[15px] font-semibold text-[var(--shapeiro-ink)]">{copy.followTitle}</p>
                    <p className="text-[12.5px] text-[var(--shapeiro-ink-muted)]">{copy.followHint}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={seguir}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-[var(--shapeiro-ink)] px-5 py-2.5 text-[14px] font-semibold text-[var(--shapeiro-paper)] transition-opacity hover:opacity-90"
                  data-testid="pedagio-seguir"
                >
                  <XLogo /> {pago ? copy.followAgain : fillTemplate(copy.followAction, { user: PEDAGIO.xUsuario })}
                </button>
                {pago && (
                  <span className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[var(--shapeiro-positive)]">
                    <CheckIcon size={15} /> {copy.followDone}
                  </span>
                )}
              </div>

              {PEDAGIO.vitrines.length > 0 && (
                <div className="flex flex-1 flex-col rounded-[22px] border border-[var(--shapeiro-border)] bg-[var(--shapeiro-card)] p-5 shadow-[var(--shapeiro-shadow-card)]">
                  <h3 className="font-display text-[16px] font-semibold tracking-[-0.01em] text-[var(--shapeiro-ink)]">{copy.vitrineTitle}</h3>
                  <p className="mt-0.5 text-[12.5px] text-[var(--shapeiro-ink-muted)]">{copy.vitrineIntro}</p>
                  <ul className="mt-3 flex flex-col gap-2.5">
                    {PEDAGIO.vitrines.map((v) => (
                      <li key={v.url}>
                        <a
                          href={v.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="group flex items-center justify-between gap-3 rounded-[14px] border border-[var(--shapeiro-border)] bg-[var(--shapeiro-field)] px-4 py-3 transition-colors hover:border-[var(--shapeiro-accent)]"
                        >
                          <span className="truncate text-[14px] font-medium text-[var(--shapeiro-ink)]">{v.titulo}</span>
                          <ArrowUpIcon size={16} className="shrink-0 rotate-45 text-[var(--shapeiro-ink-muted)] transition-colors group-hover:text-[var(--shapeiro-accent)]" />
                        </a>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
