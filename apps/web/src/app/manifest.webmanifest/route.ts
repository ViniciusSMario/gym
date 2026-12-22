import { ptBR } from '../../i18n';
import { manifestResponse } from '../../lib/web-manifest';

export const dynamic = 'force-dynamic';

export const GET = () => manifestResponse('painel', {
  description: ptBR.home.description, id: '/admin', start_url: '/admin', scope: '/', theme_color: '#181a20',
  shortcuts: [{ name: ptBR.admin.nav.checkin, url: '/admin/checkin' }],
});
