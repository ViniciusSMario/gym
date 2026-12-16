import type { Metadata } from 'next';
import { OnboardingView } from '../../components/ops/onboarding-view';
import { ptBR } from '../../i18n';

export const metadata: Metadata = {
  title: `${ptBR.ops.onboarding.title} — ${ptBR.brand.name}`,
};

export default function Page() {
  return <OnboardingView />;
}
