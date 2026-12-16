'use client';

import { PERMISSIONS } from '@shapeiro/contracts';
import { ptBR } from '../../i18n';
import { RouteTabs } from '../admin/route-tabs';

/** Financeiro (Gestão): resumo do mês, fechamentos do dia e descontos para aprovar numa página só. */
export function FinanceTabs() {
  const t = ptBR.ops.finance.hub.tabs;
  return (
    <RouteTabs tabs={[
      { href: '/admin/relatorio', label: t.report, permission: PERMISSIONS.FINANCE_READ, testId: 'finance-tab-report' },
      { href: '/admin/caixa', label: t.closings, permission: PERMISSIONS.FINANCE_READ, testId: 'finance-tab-closings' },
      { href: '/admin/aprovacoes', label: t.discounts, permission: PERMISSIONS.SUBSCRIPTIONS_DISCOUNT_APPROVE, testId: 'finance-tab-discounts' },
    ]} />
  );
}
