'use client';

import { useCallback, useState } from 'react';
import Link from 'next/link';
import { PERMISSIONS } from '@shapeiro/contracts';
import type { PendingDiscountList } from '@shapeiro/contracts';
import { BadgeCheckIcon, BandCard, Button, ConfirmDialog, EmptyState, InnerCard, Input } from '@shapeiro/ui';
import { ptBR } from '../../i18n';
import { subscriptionsApi } from '../../lib/api-ops';
import { formatDateTime } from '../../lib/format';
import { apiErrorFeedback } from '../../lib/form-errors';
import { fillTemplate } from '../../lib/i18n-format';
import { formatCents } from '../../lib/ops-format';
import { hasPermission } from '../../lib/permissions';
import { useApiResource } from '../../lib/use-api-resource';
import { AdminNoticeCard, useAdminShell } from '../admin-shell';
import { AdminPageHeader } from '../admin/page-header';
import { AdminAccessDenied, AdminErrorState, AdminLoadingState } from '../admin/page-states';
import { FormAlert } from '../admin/form-alert';
import { useSession } from '../session-provider';
import { FinanceTabs } from '../finance/finance-tabs';

const copy = ptBR.ops.approvals;
type Item = PendingDiscountList['items'][number];

export function ApprovalsView() {
  const { user } = useSession();
  const { refreshTick } = useAdminShell();
  const canApprove = hasPermission(user, PERMISSIONS.SUBSCRIPTIONS_DISCOUNT_APPROVE);
  const loader = useCallback((signal?: AbortSignal) => subscriptionsApi.pendingDiscounts(signal), []);
  const pending = useApiResource(loader, [refreshTick], canApprove);
  const [rejecting, setRejecting] = useState<Item | null>(null);
  const [note, setNote] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  if (!canApprove) return <AdminAccessDenied permission={PERMISSIONS.SUBSCRIPTIONS_DISCOUNT_APPROVE} />;

  const decide = async (item: Item, decision: 'APPROVE' | 'REJECT') => {
    setBusyId(item.subscriptionId); setError(null);
    try {
      await subscriptionsApi.reviewDiscount(item.subscriptionId, { decision, ...(note.trim() && decision === 'REJECT' ? { note: note.trim() } : {}) });
      setRejecting(null); setNote('');
      setNotice(decision === 'APPROVE' ? copy.approved : copy.rejected);
      await pending.reload();
    } catch (err) {
      setError(apiErrorFeedback(err).message);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <>
      <AdminPageHeader title={ptBR.ops.finance.hub.title} />
      <FinanceTabs />
      {notice && <AdminNoticeCard message={notice} onDismiss={() => setNotice(null)} />}
      {error && !rejecting && <FormAlert message={error} />}
      {pending.loading && !pending.data ? (
        <AdminLoadingState variant="table" />
      ) : pending.error ? (
        <AdminErrorState error={pending.error} onRetry={() => void pending.reload()} />
      ) : !pending.data?.items.length ? (
        <BandCard><EmptyState title={copy.emptyTitle} description={copy.emptyDescription} icon={<BadgeCheckIcon size={20} />} /></BandCard>
      ) : (
        <BandCard>
          {pending.data.items.map((item) => {
            const base = item.priceCents + item.enrollmentFeeCents;
            const total = item.discountCents + item.enrollmentFeeDiscountCents;
            const percent = base > 0 ? ((total / base) * 100).toFixed(1).replace('.', ',') : '0';
            return (
              <InnerCard key={item.subscriptionId} className="flex flex-wrap items-center justify-between gap-4" data-testid="approval-item">
                <div className="min-w-0">
                  <Link href={`/admin/alunos/${item.memberId}`} className="font-medium text-[var(--shapeiro-ink)] underline-offset-2 hover:underline">{item.memberName}</Link>
                  <p className="mt-0.5 text-[13px] text-[var(--shapeiro-ink-soft)]">
                    {item.planName} · {formatCents(item.priceCents)} · {fillTemplate(copy.discountOf, { value: formatCents(total), percent })}
                  </p>
                  <p className="mt-0.5 text-[12px] text-[var(--shapeiro-ink-muted)]">
                    {item.discountReason}{item.givenByName ? ` · ${fillTemplate(copy.by, { name: item.givenByName })}` : ''} · {formatDateTime(item.createdAt)}
                  </p>
                </div>
                <div className="flex gap-2">
                  <Button variant="secondary" disabled={busyId !== null} onClick={() => { setError(null); setRejecting(item); }}>{copy.reject}</Button>
                  <Button variant="primary" loading={busyId === item.subscriptionId} disabled={busyId !== null} onClick={() => void decide(item, 'APPROVE')} data-testid="approval-approve">
                    {copy.approve}
                  </Button>
                </div>
              </InnerCard>
            );
          })}
        </BandCard>
      )}
      <ConfirmDialog
        open={rejecting !== null}
        title={copy.rejectTitle}
        description={
          <div className="flex flex-col gap-3">
            <p>{copy.rejectDescription}</p>
            <Input label={copy.rejectNote} value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
        }
        confirmLabel={copy.reject}
        cancelLabel={ptBR.common.cancel}
        tone="danger"
        loading={busyId !== null}
        error={rejecting ? error : null}
        onCancel={() => { setRejecting(null); setNote(''); }}
        onConfirm={() => rejecting && void decide(rejecting, 'REJECT')}
      />
    </>
  );
}
