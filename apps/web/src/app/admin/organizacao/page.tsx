import type { Metadata } from 'next';
import { OrganizationSettingsView } from '../../../components/organization-settings-view';
import { ptBR } from '../../../i18n';

export const metadata: Metadata = {
  title: ptBR.admin.nav.organization,
};

export default function Page() {
  return <OrganizationSettingsView />;
}
