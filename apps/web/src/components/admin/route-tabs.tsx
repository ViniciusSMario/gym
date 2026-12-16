'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ModuleKey, PermissionKey } from '@shapeiro/contracts';
import { hasPermission } from '../../lib/permissions';
import { useSession } from '../session-provider';

export interface RouteTab {
  href: string;
  label: string;
  permission?: PermissionKey;
  module?: ModuleKey;
  testId: string;
}

/**
 * Abas entre páginas irmãs (Financeiro, Academia, Equipe): um item no menu, várias páginas dentro.
 * Só aparecem as abas que a pessoa pode abrir; com uma aba só, a barra some.
 */
export function RouteTabs({ tabs }: { tabs: RouteTab[] }) {
  const pathname = usePathname();
  const { user } = useSession();
  const visible = tabs.filter((t) => (!t.permission || hasPermission(user, t.permission)) && (!t.module || user?.enabledModules.includes(t.module)));
  if (visible.length < 2) return null;
  return (
    <nav aria-label="Seções" className="-mt-1">
      <div role="tablist" className="inline-flex flex-wrap gap-1 rounded-full border border-[var(--shapeiro-border)] bg-[var(--shapeiro-field)] p-1">
        {visible.map((t) => {
          const active = pathname === t.href;
          return (
            <Link key={t.href} href={t.href} role="tab" aria-selected={active} data-testid={t.testId}
              className={`inline-flex h-9 items-center rounded-full px-4 text-[13px] font-medium transition-colors ${active
                ? 'bg-[var(--shapeiro-ink)] text-[var(--shapeiro-card)]'
                : 'text-[var(--shapeiro-ink-soft)] hover:bg-[var(--shapeiro-hover)]'}`}>
              {t.label}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
