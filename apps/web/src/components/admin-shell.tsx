'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import type { ReactNode } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { PERMISSIONS } from '@shapeiro/contracts';
import type { ModuleKey, PermissionKey } from '@shapeiro/contracts';
import {
  ActivityIcon,
  BadgeCheckIcon,
  LockIcon,
  ChartIcon,
  ReceiptIcon,
  ChatIcon,
  BandCard,
  BuildingIcon,
  Button,
  ChevronLeftIcon,
  ChevronRightIcon,
  DoorIcon,
  DumbbellIcon,
  ClipboardIcon,
  ErrorState,
  TimerIcon,
  CalendarIcon,
  HomeIcon,
  IdCardIcon,
  InboxIcon,
  InnerCard,
  LogOutIcon,
  MenuIcon,
  SearchIcon,
  SettingsIcon,
  SkeletonBlock,
  UsersIcon,
  XIcon,
} from '@shapeiro/ui';
import { ptBR } from '../i18n';
import { API_BASE_URL, ShapeiroApiError } from '../lib/api-client';
import { WA_READ_EVENT, whatsappApi } from '../lib/api-crm';
import { CHAT_READ_EVENT, teamChatApi } from '../lib/api-ops';
import { getInitials } from '../lib/format';
import { hasPermission } from '../lib/permissions';
import { CommandPalette } from './command-palette';
import { ChangePasswordDrawer } from './admin/change-password-drawer';
import { useSession } from './session-provider';
import { ThemeSwitch } from './theme-switch';
import { ShapeiroMark } from './brand/shapeiro-mark';

export interface AdminNavItem {
  id: 'overview' | 'organization' | 'modules' | 'users' | 'roles' | 'audit'
    | 'checkin' | 'members' | 'plans' | 'approvals' | 'rules' | 'exercises' | 'workouts' | 'crossfit' | 'assessments'
    | 'cash' | 'charges' | 'report' | 'agenda' | 'chat' | 'pedagio' | 'whatsapp';
  href: string;
  group: 'operation' | 'reception' | 'training' | 'business' | 'team' | 'governance';
  label: string;
  description: string;
  /** null: qualquer pessoa da equipe vê (ex.: Início). */
  permission: PermissionKey | null;
  /** Área de treino: professor só vê a área das especialidades dele (ADR-024). */
  area?: 'workouts' | 'crossfit';
  /** Só aparece com o módulo ligado (ex.: CrossFit vem desligado). */
  module?: ModuleKey;
  icon: ReactNode;
  badge?: string;
  /** Páginas irmãs (abas) que também acendem este item, ex.: Financeiro → Fechamentos. */
  also?: string[];
}

export const ADMIN_ROUTES = {
  overview: '/admin',
  organization: '/admin/organizacao',
  modules: '/admin/modulos',
  users: '/admin/usuarios',
  roles: '/admin/perfis',
  audit: '/admin/auditoria',
  checkin: '/admin/checkin',
  members: '/admin/alunos',
  sell: '/admin/alunos/novo',
  plans: '/admin/planos',
  approvals: '/admin/aprovacoes',
  rules: '/admin/regras',
  exercises: '/admin/exercicios',
  workouts: '/admin/treinos',
  assessments: '/admin/avaliacoes',
  agenda: '/admin/agenda',
  crossfit: '/admin/crossfit',
  cash: '/admin/caixa',
  charges: '/admin/mensalidades',
  report: '/admin/relatorio',
  chat: '/admin/equipe',
  pedagio: '/admin/pedagio',
  whatsapp: '/admin/conversas',
} as const;

interface AdminShellContextValue {
  refreshTick: number;
  triggerDataRefresh: () => void;
}

const AdminShellContext = createContext<AdminShellContextValue | null>(null);

export function useAdminShell(): AdminShellContextValue {
  const ctx = useContext(AdminShellContext);
  if (!ctx) {
    throw new Error('useAdminShell deve ser usado dentro de AdminShell');
  }
  return ctx;
}

export function AdminShell({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const { status, user, error, logout, ensureHydrated, refreshSession } = useSession();

  const [collapsed, setCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [refreshTick, setRefreshTick] = useState(0);
  const [logoutError, setLogoutError] = useState<string | null>(null);
  const [logoutPending, setLogoutPending] = useState(false);
  const [passwordOpen, setPasswordOpen] = useState(false);
  const [passwordNotice, setPasswordNotice] = useState<string | null>(null);
  const [chatUnread, setChatUnread] = useState(0);
  const [waUnread, setWaUnread] = useState(0);
  const onChatPage = pathname === ADMIN_ROUTES.chat;
  const canWhatsapp = Boolean(user && hasPermission(user, PERMISSIONS.CRM_READ) && user.enabledModules.includes('crm'));

  useEffect(() => {
    void ensureHydrated();
  }, [ensureHydrated]);

  useEffect(() => {
    if (status === 'unauthenticated') {
      router.replace('/login?next=/admin');
    }
  }, [status, router]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setPaletteOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Badge do chat da equipe: consulta leve a cada 30 s; na própria conversa, zera.
  useEffect(() => {
    if (status !== 'authenticated') return;
    if (onChatPage) { setChatUnread(0); return; }
    const controller = new AbortController();
    const check = () => {
      if (document.visibilityState !== 'visible') return;
      teamChatApi.unread(controller.signal).then(setChatUnread).catch(() => undefined);
    };
    check();
    const timer = window.setInterval(check, 30_000);
    const onRead = () => setChatUnread(0);
    window.addEventListener(CHAT_READ_EVENT, onRead);
    document.addEventListener('visibilitychange', check);
    return () => {
      controller.abort(); window.clearInterval(timer);
      window.removeEventListener(CHAT_READ_EVENT, onRead); document.removeEventListener('visibilitychange', check);
    };
  }, [status, onChatPage]);

  // Conversas do WhatsApp sem resposta: 15 s, porque tem cliente esperando do outro lado.
  useEffect(() => {
    if (status !== 'authenticated' || !canWhatsapp) { setWaUnread(0); return; }
    const controller = new AbortController();
    const check = () => {
      if (document.visibilityState !== 'visible') return;
      whatsappApi.unread(controller.signal).then(setWaUnread).catch(() => undefined);
    };
    check();
    const timer = window.setInterval(check, 15_000);
    window.addEventListener(WA_READ_EVENT, check);
    document.addEventListener('visibilitychange', check);
    return () => {
      controller.abort(); window.clearInterval(timer);
      window.removeEventListener(WA_READ_EVENT, check); document.removeEventListener('visibilitychange', check);
    };
  }, [status, canWhatsapp]);

  const triggerDataRefresh = useCallback(() => {
    setRefreshTick((prev) => prev + 1);
  }, []);

  const handleLogout = useCallback(async () => {
    setLogoutPending(true);
    setLogoutError(null);
    try {
      await logout();
      router.replace('/login');
    } catch (err) {
      setLogoutError(
        err instanceof ShapeiroApiError && err.message ? err.message : ptBR.errors.logoutFailedDescription,
      );
    } finally {
      setLogoutPending(false);
    }
  }, [logout, router]);

  const contextValue = useMemo<AdminShellContextValue>(
    () => ({ refreshTick, triggerDataRefresh }),
    [refreshTick, triggerDataRefresh],
  );

  if (status === 'loading' || status === 'unauthenticated') {
    return (
      <div className="min-h-screen bg-[var(--shapeiro-paper)] p-4 sm:p-6">
        <div className="mx-auto flex max-w-[1440px] flex-col gap-5">
          <div className="flex items-center justify-between gap-4 border-b border-[var(--shapeiro-border)] pb-4">
            <SkeletonBlock className="h-9 w-48" rounded="pill" />
            <div className="flex items-center gap-3">
              <SkeletonBlock className="h-9 w-44" rounded="pill" />
              <SkeletonBlock className="h-9 w-20" rounded="pill" />
            </div>
          </div>
          <BandCard>
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1.55fr_1fr]">
              <SkeletonBlock className="h-44 w-full" rounded="card" />
              <SkeletonBlock className="h-44 w-full" rounded="card" />
            </div>
          </BandCard>
        </div>
      </div>
    );
  }

  if (status === 'offline' || !user) {
    return (
      <div className="min-h-screen bg-[var(--shapeiro-paper)] text-[var(--shapeiro-ink)]">
        <header className="sticky top-0 z-20 border-b border-[var(--shapeiro-border)] bg-[var(--shapeiro-paper)] px-4 py-3 sm:px-8">
          <div className="mx-auto flex max-w-[1200px] items-center justify-between gap-4">
            <Link href="/" className="flex items-center gap-3">
              <ShapeiroMark className="h-9 w-9 shrink-0 text-[var(--shapeiro-accent)]" />
              <span>
                <span className="block font-display text-[17px] font-bold leading-none tracking-[-0.01em]">
                  {ptBR.brand.name}
                </span>
                <span className="block text-[12px] text-[var(--shapeiro-ink-muted)]">
                  {ptBR.brand.portalAdmin}
                </span>
              </span>
            </Link>
            <ThemeSwitch />
          </div>
        </header>

        <main className="mx-auto flex max-w-[820px] flex-col gap-5 px-4 py-10 sm:px-8">
          <BandCard
            title={ptBR.brand.portalAdmin}
            subtitle={`${ptBR.home.endpointLabel}: ${API_BASE_URL}`}
            icon={<BuildingIcon size={18} />}
          >
            <ErrorState
              title={ptBR.errors.offlineTitle}
              description={error?.message ?? ptBR.errors.offlineDescription}
              code={error?.code}
              requestId={error?.requestId}
              retryLabel={ptBR.common.retry}
              onRetry={() => {
                void refreshSession();
              }}
              extraAction={
                <Link
                  href="/login"
                  className="inline-flex h-8 items-center justify-center rounded-full border border-[var(--shapeiro-border)] bg-[var(--shapeiro-card)] px-3 text-[12px] font-medium text-[var(--shapeiro-ink)] transition-[background-color,border-color] duration-150 hover:border-[var(--shapeiro-border-strong)] hover:bg-[var(--shapeiro-hover)]"
                >
                  {ptBR.common.openLogin}
                </Link>
              }
            />
          </BandCard>
        </main>
      </div>
    );
  }

  const brandName = user.organization.branding.brandName || user.organization.name;
  const userName = user.displayName || user.fullName;

  // Equipe: abre na primeira aba que a pessoa pode ver (Pessoas, Perfis ou Histórico)
  const teamTab = ([[PERMISSIONS.USERS_READ, ADMIN_ROUTES.users], [PERMISSIONS.ROLES_READ, ADMIN_ROUTES.roles], [PERMISSIONS.AUDIT_READ, ADMIN_ROUTES.audit]] as const)
    .find(([perm]) => hasPermission(user, perm)) ?? [PERMISSIONS.USERS_READ, ADMIN_ROUTES.users];
  const teamPermission: PermissionKey = teamTab[0];
  const teamHref: string = teamTab[1];

  const navItems: AdminNavItem[] = (
    [
      {
        id: 'overview',
        href: ADMIN_ROUTES.overview,
        group: 'operation',
        label: ptBR.admin.nav.overview,
        description: ptBR.admin.navDescriptions.overview,
        permission: null,
        icon: <HomeIcon size={16} />,
      },
      {
        id: 'chat',
        href: ADMIN_ROUTES.chat,
        group: 'operation',
        label: ptBR.admin.nav.chat,
        description: ptBR.admin.navDescriptions.chat,
        permission: null,
        icon: <ChatIcon size={16} />,
        badge: chatUnread > 0 ? String(chatUnread) : undefined,
      },
      {
        id: 'checkin',
        href: ADMIN_ROUTES.checkin,
        group: 'reception',
        label: ptBR.admin.nav.checkin,
        description: ptBR.admin.navDescriptions.checkin,
        permission: PERMISSIONS.ACCESS_CHECKIN,
        icon: <DoorIcon size={16} />,
      },
      {
        id: 'whatsapp',
        href: ADMIN_ROUTES.whatsapp,
        group: 'reception',
        label: ptBR.admin.nav.whatsapp,
        description: ptBR.admin.navDescriptions.whatsapp,
        permission: PERMISSIONS.CRM_READ,
        module: 'crm',
        icon: <InboxIcon size={16} />,
        badge: waUnread > 0 ? String(waUnread) : undefined,
      },
      {
        id: 'members',
        href: ADMIN_ROUTES.members,
        group: 'reception',
        label: ptBR.admin.nav.members,
        description: ptBR.admin.navDescriptions.members,
        permission: PERMISSIONS.MEMBERS_READ,
        icon: <IdCardIcon size={16} />,
      },
      {
        id: 'agenda',
        href: ADMIN_ROUTES.agenda,
        group: 'reception',
        label: ptBR.admin.nav.agenda,
        description: ptBR.admin.navDescriptions.agenda,
        permission: PERMISSIONS.SCHEDULE_READ,
        module: 'schedule',
        icon: <CalendarIcon size={16} />,
      },
      {
        id: 'report',
        href: hasPermission(user, PERMISSIONS.FINANCE_READ) ? ADMIN_ROUTES.report : ADMIN_ROUTES.approvals,
        group: 'business',
        label: ptBR.admin.nav.report,
        description: ptBR.admin.navDescriptions.report,
        permission: hasPermission(user, PERMISSIONS.FINANCE_READ) ? PERMISSIONS.FINANCE_READ : PERMISSIONS.SUBSCRIPTIONS_DISCOUNT_APPROVE,
        icon: <ChartIcon size={16} />,
        also: [ADMIN_ROUTES.report, ADMIN_ROUTES.cash, ADMIN_ROUTES.approvals],
      },
      {
        id: 'plans',
        href: ADMIN_ROUTES.plans,
        group: 'business',
        label: ptBR.admin.nav.plans,
        description: ptBR.admin.navDescriptions.plans,
        permission: PERMISSIONS.PLANS_WRITE,
        icon: <ClipboardIcon size={16} />,
      },
      {
        id: 'charges',
        href: ADMIN_ROUTES.charges,
        group: 'reception',
        label: ptBR.admin.nav.charges,
        description: ptBR.admin.navDescriptions.charges,
        permission: PERMISSIONS.FINANCE_WRITE,
        icon: <ReceiptIcon size={16} />,
      },
      {
        id: 'exercises',
        href: ADMIN_ROUTES.exercises,
        group: 'training',
        label: ptBR.admin.nav.exercises,
        description: ptBR.admin.navDescriptions.exercises,
        permission: PERMISSIONS.WORKOUTS_READ,
        module: 'workouts',
        area: 'workouts',
        icon: <DumbbellIcon size={16} />,
      },
      {
        id: 'workouts',
        href: ADMIN_ROUTES.workouts,
        group: 'training',
        label: ptBR.admin.nav.workouts,
        description: ptBR.admin.navDescriptions.workouts,
        permission: PERMISSIONS.WORKOUTS_READ,
        module: 'workouts',
        area: 'workouts',
        icon: <ClipboardIcon size={16} />,
      },
      {
        id: 'assessments',
        href: ADMIN_ROUTES.assessments,
        group: 'training',
        label: ptBR.admin.nav.assessments,
        description: ptBR.admin.navDescriptions.assessments,
        permission: PERMISSIONS.ASSESSMENTS_WRITE,
        module: 'assessments',
        icon: <ActivityIcon size={16} />,
      },
      {
        id: 'crossfit',
        href: ADMIN_ROUTES.crossfit,
        group: 'training',
        label: ptBR.admin.nav.crossfit,
        description: ptBR.admin.navDescriptions.crossfit,
        permission: PERMISSIONS.WORKOUTS_READ,
        module: 'crossfit',
        area: 'crossfit',
        icon: <TimerIcon size={16} />,
      },
      {
        id: 'organization',
        href: ADMIN_ROUTES.organization,
        group: 'governance',
        label: ptBR.admin.nav.organization,
        description: ptBR.admin.navDescriptions.organization,
        permission: PERMISSIONS.ORGANIZATION_READ,
        icon: <SettingsIcon size={16} />,
        also: [ADMIN_ROUTES.rules, ADMIN_ROUTES.modules],
      },
      {
        id: 'users',
        href: teamHref,
        group: 'governance',
        label: ptBR.admin.nav.users,
        description: ptBR.admin.navDescriptions.users,
        permission: teamPermission,
        also: [ADMIN_ROUTES.users, ADMIN_ROUTES.roles, ADMIN_ROUTES.audit],
        icon: <UsersIcon size={16} />,
      },
      {
        id: 'pedagio',
        href: ADMIN_ROUTES.pedagio,
        group: 'governance',
        label: ptBR.admin.nav.pedagio,
        description: ptBR.admin.navDescriptions.pedagio,
        permission: PERMISSIONS.ORGANIZATION_READ,
        icon: <BadgeCheckIcon size={16} />,
      },
    ] satisfies AdminNavItem[]
  ).filter((item: AdminNavItem) => (item.permission === null || hasPermission(user, item.permission))
    && (!item.module || user.enabledModules.includes(item.module))
    && (!item.area || user.trainingAreas[item.area]));

  const matches = (href: string) =>
    href === ADMIN_ROUTES.overview ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);
  const isActiveItem = (item: AdminNavItem) => matches(item.href) || (item.also ?? []).some(matches);


  const renderNavContent = (isCompact: boolean, closeOnSelect = false) => (
    <>
      <div className="flex items-center gap-3 px-2 pb-5 pt-1">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-[13px] bg-[var(--shapeiro-rail-hover)] ring-1 ring-[var(--shapeiro-rail-line)]">
          <ShapeiroMark className="h-7 w-7 text-[var(--shapeiro-accent)]" />
        </span>
        {!isCompact && (
          <div className="min-w-0">
            <p className="truncate font-display text-[18px] font-bold leading-tight text-[var(--shapeiro-rail-ink)]">
              {brandName}
            </p>
            <p className="truncate text-[12px] text-[var(--shapeiro-rail-muted)]">
              {ptBR.brand.portalAdmin}
            </p>
          </div>
        )}
      </div>

      <nav className="shapeiro-scroll shapeiro-scroll-fade -mr-1.5 flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto pb-10 pl-0.5 pr-1.5 pt-1" aria-label="Navegação principal">
        {(['operation', 'reception', 'training', 'business', 'team', 'governance'] as const)
          .filter((groupKey) => navItems.some((item) => item.group === groupKey))
          .map((groupKey, idx) => (
          <div
            key={groupKey}
            className={idx > 0 ? (isCompact ? 'border-t border-[var(--shapeiro-rail-line)] pt-2.5' : 'pt-1') : undefined}
          >
            {!isCompact && (
              <p className="flex items-center gap-1.5 px-2.5 pb-1.5 font-display text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--shapeiro-rail-muted)]">
                <span aria-hidden="true" className="text-[var(--shapeiro-accent)]">{'//'}</span>
                {ptBR.shell.navGroups[groupKey]}
              </p>
            )}
            <div className="flex flex-col gap-0.5">
              {navItems
                .filter((item) => item.group === groupKey)
                .map((item) => {
                  const isActive = isActiveItem(item);
                  return (
                    <Link
                      key={item.id}
                      href={item.href}
                      title={isCompact ? item.label : undefined}
                      aria-current={isActive ? 'page' : undefined}
                      data-routes={[item.href, ...(item.also ?? [])].join(' ')}
                      onClick={() => {
                        if (closeOnSelect) setMobileMenuOpen(false);
                      }}
                      className={`relative flex w-full items-center justify-between gap-2.5 rounded-[12px] px-2.5 py-[8px] text-[14.5px] font-medium transition-[background-color,color] duration-150 ${isActive
                        ? 'bg-[var(--shapeiro-rail-active)] text-[var(--shapeiro-rail-ink)]'
                        : 'text-[var(--shapeiro-rail-muted)] hover:bg-[var(--shapeiro-rail-hover)] hover:text-[var(--shapeiro-rail-ink)]'}`}
                      style={{ justifyContent: isCompact ? 'center' : 'space-between' }}
                    >
                      {isActive && <span aria-hidden="true" className="absolute inset-y-2 left-0 w-[3px] rounded-full bg-[var(--shapeiro-accent)]" />}
                      <span className="flex min-w-0 items-center gap-2.5">
                        <span className={`shrink-0 ${isActive ? 'text-[var(--shapeiro-accent)]' : ''}`}>{item.icon}</span>
                        {!isCompact && <span className="truncate">{item.label}</span>}
                      </span>
                      {!isCompact && item.badge && (
                        <span className="inline-flex h-5 min-w-[22px] items-center justify-center rounded-full bg-[var(--shapeiro-accent)] px-1.5 text-[12px] font-semibold tabular-nums text-white">
                          {item.badge}
                        </span>
                      )}
                    </Link>
                  );
                })}
            </div>
          </div>
        ))}
      </nav>

      <div className="mt-2 border-t border-[var(--shapeiro-rail-line)] pt-3">
        <div
          className="flex items-center gap-2.5 rounded-[16px] bg-[var(--shapeiro-rail-hover)] p-2"
          style={{ justifyContent: isCompact ? 'center' : 'flex-start' }}
        >
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[var(--shapeiro-accent)] font-display text-[13px] font-bold text-white">
            {getInitials(userName)}
          </span>
          {!isCompact && (
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13.5px] font-semibold text-[var(--shapeiro-rail-ink)]">
                {userName}
              </p>
              <p className="truncate text-[12px] text-[var(--shapeiro-rail-muted)]">
                {user.role.name}
              </p>
            </div>
          )}
        </div>
      </div>
    </>
  );

  return (
    <AdminShellContext.Provider value={contextValue}>
      <div className="flex min-h-screen bg-[var(--shapeiro-paper)] text-[var(--shapeiro-ink)]">
        {/* Sidebar Desktop */}
        <aside
          className="sticky top-0 z-30 hidden h-screen shrink-0 py-3 pl-3 transition-[width] duration-150 lg:flex print:!hidden"
          style={{ width: collapsed ? 84 : 252 }}
        >
          <div className="relative flex h-full w-full flex-col rounded-[24px] border border-[var(--shapeiro-rail-line)] bg-[var(--shapeiro-rail)] px-2.5 py-3.5 shadow-[var(--shapeiro-shadow-card)]">
            <button
              type="button"
              onClick={() => setCollapsed((prev) => !prev)}
              aria-label={
                collapsed ? ptBR.shell.expandSidebar : ptBR.shell.collapseSidebar
              }
              className="absolute -right-3 top-1/2 z-40 grid h-11 w-6 -translate-y-1/2 place-items-center rounded-full border border-[var(--shapeiro-border)] bg-[var(--shapeiro-card)] text-[var(--shapeiro-ink-muted)] transition-[color,border-color] duration-150 hover:border-[var(--shapeiro-border-strong)] hover:text-[var(--shapeiro-ink)]"
            >
              {collapsed ? <ChevronRightIcon size={14} /> : <ChevronLeftIcon size={14} />}
            </button>
            {renderNavContent(collapsed)}
          </div>
        </aside>

        {/* Mobile Nav Drawer */}
        {mobileMenuOpen && (
          <div
            className="shapeiro-anim-fade fixed inset-0 z-50 flex bg-[var(--shapeiro-overlay)] lg:hidden"
            role="dialog"
            aria-modal="true"
            aria-label={ptBR.shell.openMenu}
            onMouseDown={(event) => {
              if (event.target === event.currentTarget) {
                setMobileMenuOpen(false);
              }
            }}
          >
            <div className="flex h-full w-[280px] flex-col border-r border-[var(--shapeiro-rail-line)] bg-[var(--shapeiro-rail)] p-4 shadow-[var(--shapeiro-shadow-menu)]">
              <div className="mb-2 flex justify-end">
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  aria-label={ptBR.common.close}
                  className="grid h-8 w-8 place-items-center rounded-full bg-[var(--shapeiro-rail-hover)] text-[var(--shapeiro-rail-ink)]"
                >
                  <XIcon size={15} />
                </button>
              </div>
              {renderNavContent(false, true)}
            </div>
          </div>
        )}

        {/* Área Principal */}
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-20 flex items-center justify-between gap-3 border-b border-[var(--shapeiro-border)] bg-[var(--shapeiro-paper)] px-4 py-3 sm:px-7 print:hidden">
            <div className="flex min-w-0 items-center gap-2.5">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                aria-label={ptBR.shell.openMenu}
                className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-[var(--shapeiro-border)] bg-[var(--shapeiro-card)] text-[var(--shapeiro-ink)] lg:hidden"
              >
                <MenuIcon size={17} />
              </button>

              <span className="truncate font-display text-[15px] font-semibold tracking-[-0.01em] text-[var(--shapeiro-ink)]" data-testid="academy-name">
                {brandName}
              </span>
            </div>

            <div className="flex shrink-0 items-center gap-2.5">
              <button
                type="button"
                onClick={() => setPaletteOpen(true)}
                aria-label={ptBR.shell.searchButtonLabel}
                data-testid="command-palette-trigger"
                className="inline-flex h-9 items-center gap-2 rounded-full border border-[var(--shapeiro-border)] bg-[var(--shapeiro-card)] px-3 text-[13px] text-[var(--shapeiro-ink-muted)] transition-[border-color,color] duration-150 hover:border-[var(--shapeiro-border-strong)] hover:text-[var(--shapeiro-ink)] sm:w-[220px] sm:justify-between"
              >
                <span className="flex items-center gap-2">
                  <SearchIcon size={14} />
                  <span className="hidden sm:inline">{ptBR.shell.searchButtonLabel}</span>
                </span>
                <kbd className="hidden rounded-[7px] border border-[var(--shapeiro-border)] bg-[var(--shapeiro-field)] px-1.5 py-0.5 text-[11px] font-semibold text-[var(--shapeiro-ink-muted)] sm:inline">
                  ⌘K
                </kbd>
              </button>

              <button type="button" onClick={() => setPasswordOpen(true)} aria-label={ptBR.shell.password.open} title={ptBR.shell.password.open}
                data-testid="open-password"
                className="grid h-9 w-9 place-items-center rounded-full border border-[var(--shapeiro-border)] bg-[var(--shapeiro-card)] text-[var(--shapeiro-ink-muted)] transition-[border-color,color] duration-150 hover:border-[var(--shapeiro-border-strong)] hover:text-[var(--shapeiro-ink)]">
                <LockIcon size={14} />
              </button>

              <ThemeSwitch />

              <Button
                variant="secondary"
                size="sm"
                leftIcon={<LogOutIcon size={14} />}
                onClick={() => {
                  void handleLogout();
                }}
                disabled={logoutPending}
                data-testid="logout-button"
              >
                <span className="hidden sm:inline">{ptBR.common.logout}</span>
              </Button>
            </div>
          </header>

          {logoutError && (
            <div
              role="alert"
              data-testid="logout-error"
              className="mx-4 mt-4 flex flex-wrap items-center justify-between gap-3 rounded-[var(--shapeiro-radius-control)] border border-[var(--shapeiro-border)] bg-[var(--shapeiro-card)] px-4 py-3 text-[13px] text-[var(--shapeiro-ink)] sm:mx-7"
            >
              <div className="min-w-0">
                <p className="font-semibold">{ptBR.errors.logoutFailedTitle}</p>
                <p className="text-[var(--shapeiro-ink-soft)]">{logoutError}</p>
              </div>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  void handleLogout();
                }}
                disabled={logoutPending}
              >
                {ptBR.common.retry}
              </Button>
            </div>
          )}

          <main className="mx-auto flex w-full max-w-[1600px] flex-1 flex-col gap-5 px-4 py-5 sm:px-7 sm:py-6 print:p-0">
            {passwordNotice && <AdminNoticeCard message={passwordNotice} onDismiss={() => setPasswordNotice(null)} />}
            {children}
          </main>
        </div>

        <ChangePasswordDrawer open={passwordOpen} onClose={() => setPasswordOpen(false)}
          onChanged={() => { setPasswordOpen(false); setPasswordNotice(ptBR.shell.password.done); }} />

        <CommandPalette
          open={paletteOpen}
          onClose={() => setPaletteOpen(false)}
          navItems={navItems}
          onNavigate={(href) => router.push(href)}
          onRefreshData={triggerDataRefresh}
        />
      </div>
    </AdminShellContext.Provider>
  );
}

export function AdminNoticeCard({
  message,
  onDismiss,
}: {
  message: string;
  onDismiss: () => void;
}) {
  return (
    <InnerCard padding="sm" className="shapeiro-anim-rise flex items-center justify-between gap-3">
      <p className="text-[13px] font-medium text-[var(--shapeiro-positive)]">{message}</p>
      <button
        type="button"
        onClick={onDismiss}
        aria-label={ptBR.common.close}
        className="grid h-7 w-7 place-items-center rounded-full bg-[var(--shapeiro-field)] text-[var(--shapeiro-ink-muted)] hover:text-[var(--shapeiro-ink)]"
      >
        <XIcon size={14} />
      </button>
    </InnerCard>
  );
}
