import { redirect } from 'next/navigation';

/** A evolução agora fica na aba Corpo e evolução da ficha; o endereço antigo continua funcionando. */
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  redirect(`/admin/alunos/${id}?aba=corpo`);
}
