'use client';

import { useEffect, useMemo, useState } from 'react';
import dynamic from 'next/dynamic';
import { BODY_SITES, defaultMannequinLook, type AssessmentSex, type BodyRegion, type BodySite } from '@shapeiro/contracts';
import { ptBR } from '../../i18n';
import { fitCached } from '../../lib/mannequin/load';
import { REGION_FIT_SITE } from '../../lib/mannequin/core';
import type { MannequinView } from './body-model';
import { useMannequinBody } from './mannequin-studio';

const BodyModel = dynamic(() => import('./body-model').then((m) => m.BodyModel), { ssr: false });
const copy = ptBR.mannequin;

const toNumber = (s: string | undefined) => {
  const n = Number((s ?? '').trim().replace(',', '.'));
  return s && Number.isFinite(n) && n > 0 ? n : null;
};

/**
 * Manequim do passo a passo da avaliação: acompanha o que o professor digita (peso, altura e
 * perímetros) e mostra a fita de cada medida; tocar numa região leva ao campo dela.
 */
export function DraftMannequin({ sex, height, weight, measurements, selected, view, regionLabel, onSelect, onUnavailable }: {
  sex: AssessmentSex;
  height: string;
  weight: string;
  measurements: Partial<Record<BodySite, string>>;
  selected: BodyRegion | null;
  view: MannequinView;
  regionLabel: (region: BodyRegion) => string;
  onSelect: (region: BodyRegion) => void;
  onUnavailable: () => void;
}) {
  const body = useMannequinBody();
  const raw = JSON.stringify([sex, height, weight, measurements]);
  const [settled, setSettled] = useState(raw);
  // espera o professor parar de digitar para remontar o corpo (cada ajuste leva ~0,1 s)
  useEffect(() => { const t = setTimeout(() => setSettled(raw), 350); return () => clearTimeout(t); }, [raw]);

  const shape = useMemo(() => {
    if (!body) return null;
    const [s, h, w, m] = JSON.parse(settled) as [AssessmentSex, string, string, Partial<Record<BodySite, string>>];
    const cm: Partial<Record<BodySite, number>> = {};
    for (const site of BODY_SITES) { const v = toNumber(m[site]); if (v !== null) cm[site] = v; }
    return fitCached(body, { sex: s, heightCm: toNumber(h), weightKg: toNumber(w), bodyFatPercent: null, measurements: cm }).shape;
  }, [body, settled]);

  const value = selected ? toNumber(measurements[REGION_FIT_SITE[selected]]) : null;
  const tapeLabel = selected ? `${regionLabel(selected)}${value !== null ? ` · ${value.toLocaleString('pt-BR')} cm` : ''}` : null;

  if (body === false) return <p className="absolute inset-0 flex items-center justify-center px-6 text-center text-[13px] text-[var(--shapeiro-ink-muted)]">{copy.failed}</p>;
  if (!body || !shape) return <div className="absolute inset-0 flex animate-pulse items-center justify-center rounded-[var(--shapeiro-radius-card)] bg-[var(--shapeiro-field)] text-[13px] text-[var(--shapeiro-ink-muted)]">{copy.loading}</div>;
  return (
    <BodyModel body={body} after={shape} mode="single" view={view} look={defaultMannequinLook(sex)} selected={selected}
      tapeLabel={tapeLabel} topInset={16} label={copy.label} onSelect={onSelect} onUnavailable={onUnavailable} />
  );
}
