import { SHAPEIRO_AVATAR } from './shapeiro-avatar';

/** Logo plano do Shapeiro (kettlebell com olhos). Usa a cor do texto: ponha a classe de cor por fora. */
export function ShapeiroMark({ className, title }: { className?: string; title?: string }) {
  const { x, y, spacing, scale } = SHAPEIRO_AVATAR.eyes;
  const w = 5.2 * scale;
  const h = 13 * scale;
  return (
    <svg viewBox="0 0 100 100" className={className} role={title ? 'img' : undefined} aria-hidden={title ? undefined : true}
      aria-label={title} data-testid="brand-mark">
      <path d={SHAPEIRO_AVATAR.body.path} fill="currentColor" fillRule="nonzero" />
      {[x - spacing / 2, x + spacing / 2].map((cx) => (
        <rect key={cx} x={cx - w / 2} y={y - h / 2} width={w} height={h} rx={w / 2} fill="#16181d" />
      ))}
    </svg>
  );
}
