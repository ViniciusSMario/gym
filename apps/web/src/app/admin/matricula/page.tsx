import { redirect } from 'next/navigation';

/** Endereço antigo: aluno novo é cadastrado já no plano em /admin/alunos/novo; aluno existente, pela ficha. */
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const member = typeof params.aluno === 'string' ? params.aluno : null;
  const previous = typeof params.anterior === 'string' ? `?anterior=${encodeURIComponent(params.anterior)}` : '';
  redirect(member ? `/admin/alunos/${encodeURIComponent(member)}/plano${previous}` : '/admin/alunos/novo');
}
