import type { Metadata } from 'next';
import { ExercisesView } from '../../../components/training/exercises-view';
import { ptBR } from '../../../i18n';

export const metadata: Metadata = {
  title: ptBR.admin.nav.exercises,
};

export default function Page() {
  return <ExercisesView />;
}
