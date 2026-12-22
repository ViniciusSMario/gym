'use client';

import { useCallback } from 'react';
import { ptBR } from '../../i18n';
import { contractsApi } from '../../lib/api-documents';
import { fillTemplate } from '../../lib/i18n-format';
import { useApiResource } from '../../lib/use-api-resource';

const copy = ptBR.documents.contract;

/** Antes de ligar "Exigir contrato assinado": quantos alunos ficariam do lado de fora. */
export function ContractRuleWarning() {
  const loader = useCallback((signal?: AbortSignal) => contractsApi.model(signal), []);
  const { data } = useApiResource(loader, [], true);
  if (!data) return null;
  const missing = data.total - data.signed;
  if (data.model && missing === 0) return null;
  return (
    <p className="mt-2 text-[13px] font-medium text-[var(--shapeiro-warning)]" data-testid="contract-rule-warning">
      {data.model ? fillTemplate(copy.turnOnWarning, { count: missing }) : copy.turnOnMissing}
    </p>
  );
}
