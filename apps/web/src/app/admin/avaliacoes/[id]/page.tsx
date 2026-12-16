import type { Metadata } from 'next';
import { AssessmentEditorView } from '../../../../components/assessment/assessment-editor-view';
import { AssessmentWizardView } from '../../../../components/assessment/assessment-wizard-view';
import { ptBR } from '../../../../i18n';

export const metadata: Metadata = {
  title: `${ptBR.ops.assessments.title} — ${ptBR.brand.name}`,
};

/** /admin/avaliacoes/nova?aluno=<id> = modo avaliação (passo a passo); sem aluno, escolhe o aluno. /admin/avaliacoes/<id> = abrir/corrigir. */
export default async function Page({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<{ aluno?: string }>;
}) {
  const { id } = await params;
  const { aluno } = await searchParams;
  return id === 'nova'
    ? <AssessmentWizardView key={`nova-${aluno ?? ''}`} memberId={aluno ?? null} />
    : <AssessmentEditorView key={id} assessmentId={id} />;
}
