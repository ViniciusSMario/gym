import type { Metadata } from 'next';
import { WorkoutEditorView } from '../../../../components/training/workout-editor-view';
import { ptBR } from '../../../../i18n';

export const metadata: Metadata = {
  title: `${ptBR.ops.workouts.title} — ${ptBR.brand.name}`,
};

/** /admin/treinos/novo = novo modelo; /admin/treinos/novo?aluno=<id> = novo treino do aluno. */
export default async function Page({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<{ aluno?: string }>;
}) {
  const { id } = await params;
  const { aluno } = await searchParams;
  return id === 'novo'
    ? <WorkoutEditorView key={`novo-${aluno ?? ''}`} planId={null} memberId={aluno ?? null} />
    : <WorkoutEditorView key={id} planId={id} />;
}
