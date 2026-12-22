import { ptBR } from '../../i18n';
import { manifestResponse } from '../../lib/web-manifest';

export const dynamic = 'force-dynamic';

export const GET = () => manifestResponse({
  description: ptBR.home.description, start_url: '/admin', scope: '/', orientation: 'portrait-primary', theme_color: '#181a20',
});
