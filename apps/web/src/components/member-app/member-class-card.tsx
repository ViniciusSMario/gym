'use client';

import type { ReactNode } from 'react';
import type { MemberClass } from '@shapeiro/contracts';
import { InnerCard } from '@shapeiro/ui';
import { ptBR } from '../../i18n';
import { fillTemplate } from '../../lib/i18n-format';
import { addDaysTo } from '../../lib/ops-format';

const copy = ptBR.memberApp.classes;

const weekdayIndex = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();

/** "Hoje", "Amanhã" ou "sexta, 26/12". */
export function classDayLabel(date: string, today: string): string {
  if (date === today) return copy.today;
  if (date === addDaysTo(today, 1)) return copy.tomorrow;
  return `${copy.weekdays[weekdayIndex(date)]}, ${date.slice(8, 10)}/${date.slice(5, 7)}`;
}
export const classWeekdayShort = (date: string) => copy.weekdaysShort[weekdayIndex(date)]!;

function spotsText(c: MemberClass): string | null {
  if (c.canceled) return null;
  if (!c.requiresBooking) return copy.noBooking;
  if (c.spotsLeft === null) return null;
  return c.spotsLeft === 0 ? copy.full : fillTemplate(copy.spots, { count: c.spotsLeft });
}

/** Uma aula: horário à esquerda, o que é e com quem no meio, a ação embaixo. */
export function MemberClassCard({ item, day, children, testId = 'member-class' }: { item: MemberClass; day?: string; children?: ReactNode; testId?: string }) {
  const spots = spotsText(item);
  return (
    <InnerCard padding="none" className={`flex overflow-hidden ${item.canceled ? 'opacity-70' : ''}`} data-testid={testId}>
      <span aria-hidden="true" className="w-1.5 shrink-0" style={{ background: item.modality.colorHex ?? 'var(--shapeiro-brand-primary)' }} />
      <div className="flex min-w-0 flex-1 flex-col gap-3 p-4">
        <div className="flex items-start gap-4">
          <div className="w-12 shrink-0 [font-family:var(--shapeiro-font-numeric)] tabular-nums">
            <p className="text-[18px] font-bold leading-tight text-[var(--shapeiro-ink)]">{item.startTime}</p>
            <p className="text-[12px] text-[var(--shapeiro-ink-muted)]">{item.endTime}</p>
          </div>
          <div className="min-w-0 flex-1">
            {day && <p className="text-[12px] font-medium text-[var(--shapeiro-ink-muted)]">{day}</p>}
            <p className={`font-display text-[16px] font-semibold leading-snug text-[var(--shapeiro-ink)] ${item.canceled ? 'line-through' : ''}`}>{item.modality.name}</p>
            <p className="text-[13px] text-[var(--shapeiro-ink-muted)]">
              {[item.substitute ? fillTemplate(copy.substitute, { name: item.instructorName }) : item.instructorName, item.room].filter(Boolean).join(' · ')}
            </p>
            {item.canceled && <p className="mt-1 text-[13px] text-[var(--shapeiro-accent)]">{fillTemplate(copy.canceled, { reason: item.cancelReason ?? '' })}</p>}
            {spots && <p className={`mt-1 text-[13px] tabular-nums ${item.requiresBooking && item.spotsLeft !== null && item.spotsLeft <= 3 ? 'font-medium text-[var(--shapeiro-warning)]' : 'text-[var(--shapeiro-ink-soft)]'}`}>{spots}</p>}
          </div>
        </div>
        {children}
      </div>
    </InnerCard>
  );
}
