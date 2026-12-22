import type { Metadata } from 'next';
import { OnboardingView } from '../../components/ops/onboarding-view';
import { ptBR } from '../../i18n';

export const metadata: Metadata = {
  title: ptBR.ops.onboarding.title,
};

export default function Page() {
  return <OnboardingView />;
}
