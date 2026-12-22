'use client';

import { useCallback } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { PERMISSIONS } from '@shapeiro/contracts';
import { Button, ChevronLeftIcon, EmptyState } from '@shapeiro/ui';
import { ptBR } from '../../i18n';
import { contractsApi } from '../../lib/api-documents';
import { hasPermission } from '../../lib/permissions';
import { useApiResource } from '../../lib/use-api-resource';
import { AdminAccessDenied, AdminErrorState, AdminLoadingState } from '../admin/page-states';
import { BrandLogo } from '../brand/brand-image';
import { useSession } from '../session-provider';
import { ContractProof } from './contract-proof';
import { ContractText } from './contract-text';

const copy = ptBR.documents.contract.sheet;

/** Folha do contrato para ler e imprimir: o assinado (com o registro do aceite) ou o que falta assinar. */
export function ContractSheetView({ memberId }: { memberId: string }) {
  const { user } = useSession();
  const wanted = useSearchParams().get('contrato');
  const canRead = hasPermission(user, PERMISSIONS.CONTRACTS_READ);
  const loader = useCallback((signal?: AbortSignal) => contractsApi.member(memberId, signal), [memberId]);
  const resource = useApiResource(loader, [memberId], canRead);
  if (!canRead) return <AdminAccessDenied permission={PERMISSIONS.CONTRACTS_READ} />;
  if (resource.error && !resource.data) return <AdminErrorState error={resource.error} onRetry={() => void resource.reload()} />;
  if (!resource.data) return <AdminLoadingState />;
  const { pending, signed } = resource.data;
  const contract = wanted ? signed.find((c) => c.id === wanted) ?? null : pending ? null : signed.find((c) => c.current) ?? signed[0] ?? null;
  const shown = contract ?? (wanted ? null : pending);

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Link href={`/admin/alunos/${memberId}?aba=cadastro`} className="inline-flex items-center gap-1.5 text-[13px] text-[var(--shapeiro-ink-muted)] hover:text-[var(--shapeiro-ink)]"><ChevronLeftIcon size={14} /> {copy.back}</Link>
        {shown && <Button variant="primary" onClick={() => window.print()} data-testid="contract-print">{copy.print}</Button>}
      </div>
      {!shown ? <EmptyState title={copy.nothing} description={ptBR.documents.contract.card.none} /> : (
        <article className="mx-auto w-full max-w-[820px] rounded-[24px] border border-[var(--shapeiro-border)] bg-[var(--shapeiro-card)] px-6 py-8 sm:px-12 sm:py-11 print:max-w-none print:rounded-none print:border-0 print:p-0" data-testid="contract-sheet">
          <header className="flex items-center gap-4 border-b-2 border-[var(--shapeiro-ink)] pb-5">
            <BrandLogo />
            <div className="min-w-0">
              <h1 className="font-display text-[24px] font-semibold leading-tight tracking-[-0.015em] text-[var(--shapeiro-ink)]">{shown.title}</h1>
              <p className="text-[13px] text-[var(--shapeiro-ink-muted)]">{user?.organization.branding.brandName || user?.organization.name}{!contract && ` · ${copy.draft}`}</p>
            </div>
          </header>
          <ContractText body={shown.body} className="mt-6 print:text-[12px] print:leading-[1.5]" />
          {contract && contract.method !== 'IN_PERSON_PAPER' ? (
            <ContractProof contract={contract} className="mt-9" />
          ) : (
            <footer className="mt-16 grid break-inside-avoid grid-cols-1 gap-10 sm:grid-cols-2 print:grid-cols-2">
              {[copy.academySignature, copy.memberSignature].map((label) => (
                <div key={label} className="border-t border-[var(--shapeiro-ink)] pt-2 text-[12px] text-[var(--shapeiro-ink-muted)]">{label}</div>
              ))}
            </footer>
          )}
        </article>
      )}
    </>
  );
}
