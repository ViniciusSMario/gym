import { Suspense } from 'react';
import type { Metadata } from 'next';
import { SellPlanView } from '../../../../../components/ops/sell-plan-view';
import { AdminLoadingState } from '../../../../../components/admin/page-states';
import { ptBR } from '../../../../../i18n';

export const metadata: Metadata = {
  title: `${ptBR.ops.sell.titleExisting} — ${ptBR.brand.name}`,
};

/** Aluno já cadastrado: renovar, trocar ou reativar o plano a partir da ficha. */
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <Suspense fallback={<AdminLoadingState />}>
      <SellPlanView memberId={id} />
    </Suspense>
  );
}
