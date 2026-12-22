'use client';

import { useCallback, useState } from 'react';
import { PERMISSIONS, type Unit } from '@shapeiro/contracts';
import { BuildingIcon, Button, PencilIcon } from '@shapeiro/ui';
import { ptBR } from '../../i18n';
import { unitsApi } from '../../lib/api';
import { homeApi } from '../../lib/api-home';
import { financeApi } from '../../lib/api-ops';
import { hasPermission } from '../../lib/permissions';
import { useApiResource } from '../../lib/use-api-resource';
import { AcademyContactDrawer } from '../admin/academy-contact-drawer';
import { AdminErrorState, AdminLoadingState } from '../admin/page-states';
import { AdminNoticeCard, useAdminShell } from '../admin-shell';
import { PendingCertificatesBanner } from '../documents/certificate-review';
import { InstallCard } from '../install/install-app';
import { useSession } from '../session-provider';
import { BusinessHome } from './business-home';
import { CoachHome } from './coach-home';
import { DeskHome } from './desk-home';

const copy = ptBR.ops.home;
const academy = ptBR.ops.academy;

type Layout = 'business' | 'coach' | 'desk' | 'basic';

function greeting(tz: string): string {
  const h = Number(new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: '2-digit', hourCycle: 'h23' }).format(new Date()));
  return h < 12 ? copy.greeting.morning : h < 18 ? copy.greeting.afternoon : copy.greeting.night;
}

/** Início: cada função abre o painel do seu dia (Dono/Gestor, Professor, Recepção). */
export function HomeView() {
  const { user, activeUnitId } = useSession();
  const { refreshTick } = useAdminShell();
  const [editing, setEditing] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const homeLoader = useCallback((s?: AbortSignal) => homeApi.get(s), []);
  const home = useApiResource(homeLoader, [refreshTick], true);
  const canCash = hasPermission(user, PERMISSIONS.FINANCE_WRITE);
  const cashLoader = useCallback((s?: AbortSignal) => financeApi.myCash(s), []);
  const cash = useApiResource(cashLoader, [refreshTick], canCash);
  const canUnits = hasPermission(user, PERMISSIONS.UNITS_READ);
  const unitsLoader = useCallback((s?: AbortSignal) => unitsApi.list(s), []);
  const units = useApiResource(unitsLoader, [refreshTick], canUnits);

  const tz = home.data?.timezone ?? user?.organization.timezone ?? 'America/Sao_Paulo';
  const first = (user?.displayName || user?.fullName || '').split(/\s+/)[0] ?? '';
  const dateLine = new Intl.DateTimeFormat('pt-BR', { timeZone: tz, weekday: 'long', day: 'numeric', month: 'long' }).format(new Date());
  const unit: Unit | undefined = units.data?.find((u) => u.id === activeUnitId) ?? units.data?.find((u) => u.isDefault) ?? units.data?.[0];
  const academyName = user?.organization.branding.brandName || user?.organization.name || ptBR.brand.name;
  const address = unit ? [unit.address.addressLine1, [unit.address.city, unit.address.state].filter(Boolean).join(' - ')].filter(Boolean).join(', ') : '';

  const d = home.data;
  const code = user?.role.code;
  const layout: Layout = !d ? 'basic'
    : code === 'RECEPTIONIST' && d.desk ? 'desk'
      : code === 'INSTRUCTOR' && d.coach ? 'coach'
        : d.business ? 'business' : d.coach ? 'coach' : d.desk ? 'desk' : 'basic';

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-col gap-2 pt-2">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="text-[14px] text-[var(--shapeiro-ink-muted)]">{dateLine.charAt(0).toUpperCase() + dateLine.slice(1)}</span>
          {user?.role.name && <span className="rounded-full border border-[var(--shapeiro-border)] bg-[var(--shapeiro-card)] px-3 py-1 text-[12px] font-medium text-[var(--shapeiro-ink-soft)]" data-testid="home-role">{user.role.name}</span>}
        </div>
        <h1 className="font-display text-[40px] font-semibold leading-[1.05] tracking-[-0.015em] text-[var(--shapeiro-ink)]" data-testid="home-greeting">
          {greeting(tz)}, <span className="font-normal">{first}</span>
        </h1>
      </header>

      <InstallCard where="painel" className="lg:hidden" />
      {notice && <AdminNoticeCard message={notice} onDismiss={() => setNotice(null)} />}
      <PendingCertificatesBanner />
      {home.error && <AdminErrorState error={home.error} onRetry={() => void home.reload()} />}
      {!d && !home.error && <AdminLoadingState />}

      {d && layout === 'desk' && d.desk && <DeskHome checkIns={d.checkIns} desk={d.desk} cash={cash.data ?? null} tz={tz} />}
      {d && layout === 'coach' && d.coach && <CoachHome coach={d.coach} checkIns={d.checkIns} />}
      {d && layout === 'business' && d.business && <BusinessHome business={d.business} coach={d.coach} desk={d.desk} checkIns={d.checkIns} today={d.today} tz={tz} />}

      <section className="flex flex-wrap items-center gap-3 rounded-[22px] border border-[var(--shapeiro-border)] bg-[var(--shapeiro-card)] px-4 py-3" data-testid="academy-card">
        <span className="grid h-9 w-9 place-items-center rounded-full bg-[var(--shapeiro-field)] text-[var(--shapeiro-ink)]"><BuildingIcon size={16} /></span>
        <div className="min-w-0 flex-1">
          <p className="text-[14px] font-semibold text-[var(--shapeiro-ink)]">{academyName}</p>
          <p className="truncate text-[12px] text-[var(--shapeiro-ink-muted)]">{[address || academy.noAddress, unit?.phone, unit?.email].filter(Boolean).join(' · ')}</p>
        </div>
        {unit && hasPermission(user, PERMISSIONS.UNITS_UPDATE) && (
          <Button variant="ghost" size="sm" leftIcon={<PencilIcon size={14} />} onClick={() => setEditing(true)} data-testid="edit-academy-contact">{academy.editContact}</Button>
        )}
      </section>

      {unit && hasPermission(user, PERMISSIONS.UNITS_UPDATE) && (
        <AcademyContactDrawer open={editing} unit={unit} onClose={() => setEditing(false)}
          onSaved={() => { setEditing(false); setNotice(academy.saved); void units.reload(); }} />
      )}
    </div>
  );
}
