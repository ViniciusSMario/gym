import type { Metadata } from 'next';
import { AuditView } from '../../../components/audit-view';
import { ptBR } from '../../../i18n';

export const metadata: Metadata = {
  title: `${ptBR.admin.nav.audit} — ${ptBR.brand.name}`,
};

export default function Page() {
  return <AuditView />;
}
