import { Suspense } from 'react';
import type { Metadata } from 'next';
import { AdminLoadingState } from '../../../../components/admin/page-states';
import { AutomationsView } from '../../../../components/whatsapp/automations-view';
import { ptBR } from '../../../../i18n';

export const metadata: Metadata = {
  title: `${ptBR.crm.tabs.automations} — ${ptBR.brand.name}`,
};

export default function Page() {
  return (
    <Suspense fallback={<AdminLoadingState />}>
      <AutomationsView />
    </Suspense>
  );
}
