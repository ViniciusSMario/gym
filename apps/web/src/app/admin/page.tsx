import type { Metadata } from 'next';
import { HomeView } from '../../components/home/home-view';
import { ptBR } from '../../i18n';

export const metadata: Metadata = {
  title: `${ptBR.ops.academy.homeTitle} — ${ptBR.brand.name}`,
};

export default function AdminPage() {
  return <HomeView />;
}
