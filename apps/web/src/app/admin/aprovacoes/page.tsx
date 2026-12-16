import type { Metadata } from 'next';
import { ApprovalsView } from '../../../components/ops/approvals-view';
import { ptBR } from '../../../i18n';

export const metadata: Metadata = {
  title: `${ptBR.admin.nav.approvals} — ${ptBR.brand.name}`,
};

export default function Page() {
  return <ApprovalsView />;
}
