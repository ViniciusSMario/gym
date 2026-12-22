import { Suspense } from 'react';
import type { Metadata } from 'next';
import { SellPlanView } from '../../../../components/ops/sell-plan-view';
import { AdminLoadingState } from '../../../../components/admin/page-states';
import { ptBR } from '../../../../i18n';

export const metadata: Metadata = {
  title: ptBR.ops.sell.title,
};

export default function Page() {
  return (
    <Suspense fallback={<AdminLoadingState />}>
      <SellPlanView />
    </Suspense>
  );
}
