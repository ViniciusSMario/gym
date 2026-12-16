'use client';

import { MANNEQUIN_COLORS, MANNEQUIN_OUTFITS, MANNEQUIN_SKINS, type MannequinLook } from '@shapeiro/contracts';
import { ptBR } from '../../i18n';
import { CLOTH_HEX, SKIN_HEX } from '../../lib/mannequin/look';

const copy = ptBR.mannequin.look;

function Swatches<K extends string>({ label, keys, hex, names, value, onChange, testId }: {
  label: string; keys: readonly K[]; hex: Record<K, string>; names: Record<K, string>; value: K; onChange: (k: K) => void; testId: string;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-[12px] text-[var(--shapeiro-ink-muted)]">{label}</span>
      <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-2" data-testid={testId}>
        {keys.map((k) => (
          <button key={k} type="button" role="radio" aria-checked={value === k} aria-label={names[k]} title={names[k]} onClick={() => onChange(k)}
            className={`size-8 rounded-full border-2 border-[var(--shapeiro-card)] transition-shadow ${value === k ? 'shadow-[0_0_0_2px_var(--shapeiro-ink)]' : 'shadow-[0_0_0_1px_var(--shapeiro-border)]'}`}
            style={{ background: hex[k] }} data-value={k} />
        ))}
      </div>
    </div>
  );
}

/** O aluno escolhe a pele, a roupa e as cores do próprio manequim. */
export function LookPicker({ look, onChange }: { look: MannequinLook; onChange: (look: MannequinLook) => void }) {
  return (
    <div className="flex flex-col gap-3" data-testid="mannequin-look">
      <Swatches label={copy.skin} keys={MANNEQUIN_SKINS} hex={SKIN_HEX} names={copy.skins} value={look.skin} onChange={(skin) => onChange({ ...look, skin })} testId="look-skin" />
      <div className="flex flex-col gap-1.5">
        <span className="text-[12px] text-[var(--shapeiro-ink-muted)]">{copy.outfit}</span>
        <div role="radiogroup" aria-label={copy.outfit} className="flex flex-wrap gap-1.5" data-testid="look-outfit">
          {MANNEQUIN_OUTFITS.map((k) => (
            <button key={k} type="button" role="radio" aria-checked={look.outfit === k} onClick={() => onChange({ ...look, outfit: k })} data-value={k}
              className={`h-8 rounded-full border px-3 text-[13px] transition-colors ${look.outfit === k ? 'border-[var(--shapeiro-ink)] bg-[var(--shapeiro-ink)] text-[var(--shapeiro-card)]' : 'border-[var(--shapeiro-border)] text-[var(--shapeiro-ink-soft)] hover:bg-[var(--shapeiro-hover)]'}`}>
              {copy.outfits[k]}
            </button>
          ))}
        </div>
      </div>
      {look.outfit !== 'SHORTS' && (
        <Swatches label={copy.top} keys={MANNEQUIN_COLORS} hex={CLOTH_HEX} names={copy.colors} value={look.top} onChange={(top) => onChange({ ...look, top })} testId="look-top" />
      )}
      <Swatches label={copy.bottom} keys={MANNEQUIN_COLORS} hex={CLOTH_HEX} names={copy.colors} value={look.bottom} onChange={(bottom) => onChange({ ...look, bottom })} testId="look-bottom" />
    </div>
  );
}
