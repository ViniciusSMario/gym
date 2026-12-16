import type { Metadata } from 'next';
import { WorkoutsView } from '../../../components/training/workouts-view';
import { ptBR } from '../../../i18n';

export const metadata: Metadata = {
  title: `${ptBR.ops.workouts.title} — ${ptBR.brand.name}`,
};

export default function Page() {
  return <WorkoutsView />;
}
