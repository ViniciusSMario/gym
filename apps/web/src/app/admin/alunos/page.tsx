import { Suspense } from 'react';
import type { Metadata } from 'next';
import { MembersView } from '../../../components/ops/members-view';
import { ptBR } from '../../../i18n';

export const metadata: Metadata = {
  title: `${ptBR.admin.nav.members} — ${ptBR.brand.name}`,
};

export default function Page() {
  return (
    <Suspense>
      <MembersView />
    </Suspense>
  );
}
