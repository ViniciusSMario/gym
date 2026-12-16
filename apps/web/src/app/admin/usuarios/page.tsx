import type { Metadata } from 'next';
import { UsersView } from '../../../components/users-view';
import { ptBR } from '../../../i18n';

export const metadata: Metadata = {
  title: `${ptBR.admin.nav.users} — ${ptBR.brand.name}`,
};

export default function Page() {
  return <UsersView />;
}
