import { contractBlocks } from '@shapeiro/contracts';

/** Texto do contrato com títulos e parágrafos, igual no app, na ficha e na impressão. */
export function ContractText({ body, className = '' }: { body: string; className?: string }) {
  return (
    <div className={`flex flex-col gap-3 text-[14.5px] leading-[1.6] text-[var(--shapeiro-ink-soft)] ${className}`} data-testid="contract-text">
      {contractBlocks(body).map((block, i) => (block.kind === 'title'
        ? <h3 key={i} className="mt-2 break-after-avoid text-[15px] font-semibold text-[var(--shapeiro-ink)]">{block.text}</h3>
        : <p key={i} className="whitespace-pre-line [overflow-wrap:anywhere]">{block.text}</p>))}
    </div>
  );
}
