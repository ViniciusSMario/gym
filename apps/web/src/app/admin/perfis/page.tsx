import type { Metadata } from 'next';
import { RolesView } from '../../../components/roles-view';
import { ptBR } from '../../../i18n';

export const metadata: Metadata = {
  title: `${ptBR.admin.nav.roles} — ${ptBR.brand.name}`,
};

export default function Page() {
  return <RolesView />;
}
