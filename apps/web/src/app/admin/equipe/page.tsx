import type { Metadata } from 'next';
import { TeamChatView } from '../../../components/team-chat/team-chat-view';
import { ptBR } from '../../../i18n';

export const metadata: Metadata = {
  title: `${ptBR.ops.chat.title} — ${ptBR.brand.name}`,
};

export default function Page() {
  return <TeamChatView />;
}
