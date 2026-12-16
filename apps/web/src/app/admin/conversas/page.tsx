import { Suspense } from 'react';
import type { Metadata } from 'next';
import { AdminLoadingState } from '../../../components/admin/page-states';
import { ConversationsView } from '../../../components/whatsapp/conversations-view';
import { ptBR } from '../../../i18n';

export const metadata: Metadata = {
  title: `${ptBR.crm.title} — ${ptBR.brand.name}`,
};

export default function Page() {
  return (
    <Suspense fallback={<AdminLoadingState />}>
      <ConversationsView />
    </Suspense>
  );
}
