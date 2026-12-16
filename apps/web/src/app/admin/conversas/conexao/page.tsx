import { Suspense } from 'react';
import type { Metadata } from 'next';
import { AdminLoadingState } from '../../../../components/admin/page-states';
import { ConnectionView } from '../../../../components/whatsapp/connection-view';
import { ptBR } from '../../../../i18n';

export const metadata: Metadata = {
  title: `${ptBR.crm.tabs.connection} — ${ptBR.brand.name}`,
};

export default function Page() {
  return (
    <Suspense fallback={<AdminLoadingState />}>
      <ConnectionView />
    </Suspense>
  );
}
