'use client';

import { BandCard, EmptyState, ErrorState, LockIcon, SkeletonBlock } from '@shapeiro/ui';
import type { PermissionKey } from '@shapeiro/contracts';
import { ptBR } from '../../i18n';
import type { ShapeiroApiError } from '../../lib/api-client';
import { fillTemplate } from '../../lib/i18n-format';

export function AdminLoadingState({ variant = 'grid' }: { variant?: 'grid' | 'table' }) {
  return (
    <BandCard aria-busy="true" aria-label={ptBR.common.loading}>
      {variant === 'grid' ? (
        <>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1.55fr_1fr]">
            <SkeletonBlock className="h-44 w-full" rounded="card" />
            <SkeletonBlock className="h-44 w-full" rounded="card" />
          </div>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <SkeletonBlock className="h-28 w-full" rounded="card" />
            <SkeletonBlock className="h-28 w-full" rounded="card" />
          </div>
        </>
      ) : (
        <>
          <SkeletonBlock className="h-36 w-full" rounded="card" />
          <SkeletonBlock className="h-64 w-full" rounded="card" />
        </>
      )}
    </BandCard>
  );
}

export function AdminErrorState({ error, onRetry }: { error: ShapeiroApiError; onRetry: () => void }) {
  return (
    <BandCard>
      <ErrorState
        title={error.isNetworkError ? ptBR.errors.offlineTitle : ptBR.errors.genericTitle}
        description={error.message}
        code={error.code}
        requestId={error.requestId}
        retryLabel={ptBR.common.retry}
        onRetry={onRetry}
      />
    </BandCard>
  );
}

export function AdminAccessDenied({ permission }: { permission: PermissionKey }) {
  return (
    <BandCard>
      <EmptyState
        title={ptBR.admin.accessDenied.title}
        description={fillTemplate(ptBR.admin.accessDenied.description, { permission })}
        icon={<LockIcon size={20} />}
      />
    </BandCard>
  );
}
