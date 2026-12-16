import { redirect } from 'next/navigation';

/** Menu "Avaliação física" → modo avaliação, começando pela escolha do aluno. */
export default function Page() {
  redirect('/admin/avaliacoes/nova');
}
