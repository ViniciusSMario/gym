import { cn } from '../cn';
import { ChevronLeftIcon, ChevronRightIcon } from '../icons';

export interface PaginationProps {
  page: number;
  pages: number;
  onPage: (page: number) => void;
  /** Texto à esquerda, ex.: "30 alunos". */
  summary?: string;
  previousLabel?: string;
  nextLabel?: string;
  className?: string;
  testId?: string;
}

/** Quais números mostrar: primeira, última e as vizinhas da atual, com "…" nos buracos. */
export function pageWindow(page: number, pages: number): Array<number | 'gap'> {
  const keep = new Set([1, pages, page - 1, page, page + 1].filter((p) => p >= 1 && p <= pages));
  const out: Array<number | 'gap'> = [];
  let last = 0;
  for (const p of [...keep].sort((a, b) => a - b)) {
    if (p - last > 1) out.push('gap');
    out.push(p);
    last = p;
  }
  return out;
}

/** Paginação das listas: resumo à esquerda, números de página e setas à direita. */
export function Pagination({ page, pages, onPage, summary, previousLabel = 'Página anterior', nextLabel = 'Próxima página', className, testId }: PaginationProps) {
  const btn = 'grid h-8 min-w-8 place-items-center rounded-full px-2 text-[13px] tabular-nums transition-colors disabled:opacity-35';
  return (
    <nav className={cn('flex flex-wrap items-center justify-between gap-3 text-[13px] text-[var(--shapeiro-ink-muted)]', className)} aria-label="Paginação" data-testid={testId}>
      <span>{summary}</span>
      {pages > 1 && (
        <div className="flex items-center gap-1">
          <button type="button" className={cn(btn, 'hover:bg-[var(--shapeiro-hover)]')} disabled={page <= 1} onClick={() => onPage(page - 1)} aria-label={previousLabel}>
            <ChevronLeftIcon size={15} />
          </button>
          {pageWindow(page, pages).map((p, i) => p === 'gap' ? (
            <span key={`g${i}`} className="px-1">…</span>
          ) : (
            <button key={p} type="button" onClick={() => onPage(p)} aria-current={p === page ? 'page' : undefined}
              className={cn(btn, p === page ? 'bg-[var(--shapeiro-ink)] font-semibold text-[var(--shapeiro-card)]' : 'text-[var(--shapeiro-ink-soft)] hover:bg-[var(--shapeiro-hover)]')}>
              {p}
            </button>
          ))}
          <button type="button" className={cn(btn, 'hover:bg-[var(--shapeiro-hover)]')} disabled={page >= pages} onClick={() => onPage(page + 1)} aria-label={nextLabel}>
            <ChevronRightIcon size={15} />
          </button>
        </div>
      )}
    </nav>
  );
}
