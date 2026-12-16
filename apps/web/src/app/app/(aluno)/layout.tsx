import type { ReactNode } from 'react';
import { MemberShell } from '../../../components/member-app/member-shell';

export default function MemberAreaLayout({ children }: { children: ReactNode }) {
  return <MemberShell>{children}</MemberShell>;
}
