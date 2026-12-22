import { ptBR } from '../../i18n';
import { manifestResponse } from '../../lib/web-manifest';

export const dynamic = 'force-dynamic';

export const GET = () => manifestResponse({
  description: ptBR.memberApp.title, id: '/app', start_url: '/app', scope: '/app', orientation: 'portrait', theme_color: '#f5f5f3',
});
