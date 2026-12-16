import { Suspense } from 'react';
import type { Metadata } from 'next';
import { MemberDetailView } from '../../../../components/ops/member-detail-view';
import { AdminLoadingState } from '../../../../components/admin/page-states';
import { ptBR } from '../../../../i18n';

export const metadata: Metadata = {
  title: `${ptBR.admin.nav.members} — ${ptBR.brand.name}`,
};

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <Suspense fallback={<AdminLoadingState />}>
      <MemberDetailView memberId={id} />
    </Suspense>
  );
}
