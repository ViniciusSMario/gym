import { Suspense } from 'react';
import type { Metadata } from 'next';
import { AdminLoadingState } from '../../../../../components/admin/page-states';
import { ContractSheetView } from '../../../../../components/documents/contract-sheet-view';
import { ptBR } from '../../../../../i18n';

export const metadata: Metadata = { title: ptBR.documents.contract.tab };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <Suspense fallback={<AdminLoadingState />}>
      <ContractSheetView memberId={id} />
    </Suspense>
  );
}
