import { redirect } from 'next/navigation';

/** "/" não tem página própria: quem está logado cai no início, quem não está vai para o login. */
export default function RootPage() {
  redirect('/admin');
}
