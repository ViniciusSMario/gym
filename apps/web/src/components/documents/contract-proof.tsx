import type { SignedContract } from '@shapeiro/contracts';
import { ptBR } from '../../i18n';
import { formatDateTime } from '../../lib/format';
import { fillTemplate } from '../../lib/i18n-format';
import { formatCpf } from '../../lib/ops-format';

const copy = ptBR.documents.contract;

/** Registro do aceite: quem, quando, por onde e o código do texto aceito. */
export function ContractProof({ contract, className = '' }: { contract: SignedContract; className?: string }) {
  return (
    <footer className={`break-inside-avoid border-t border-[var(--shapeiro-border)] pt-5 text-[13.5px] text-[var(--shapeiro-ink-soft)] ${className}`} data-testid="contract-proof">
      <p className="font-semibold text-[var(--shapeiro-ink)]">{fillTemplate(copy.sheet.signedBy, { name: contract.signedByName ?? '' })}</p>
      {contract.signedByDocument && <p className="tabular-nums">{fillTemplate(copy.sheet.document, { document: formatCpf(contract.signedByDocument) })}</p>}
      <p className="tabular-nums">{fillTemplate(copy.sheet.when, { date: formatDateTime(contract.signedAt), method: copy.card.method[contract.method] })}</p>
      {contract.hash && <p className="mt-2 break-all text-[11.5px] text-[var(--shapeiro-ink-muted)]">{fillTemplate(copy.sheet.hash, { hash: contract.hash })}</p>}
    </footer>
  );
}
