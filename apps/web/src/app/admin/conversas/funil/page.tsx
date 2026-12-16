import { Suspense } from 'react';
import type { Metadata } from 'next';
import { AdminLoadingState } from '../../../../components/admin/page-states';
import { FunnelView } from '../../../../components/whatsapp/funnel-view';
import { ptBR } from '../../../../i18n';

export const metadata: Metadata = {
  title: `${ptBR.crm.tabs.funnel} — ${ptBR.brand.name}`,
};

export default function Page() {
  return (
    <Suspense fallback={<AdminLoadingState />}>
      <FunnelView />
    </Suspense>
  );
}
