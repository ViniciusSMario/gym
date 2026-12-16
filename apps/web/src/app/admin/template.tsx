'use client';

import { useLayoutEffect, useState, type ReactNode } from 'react';
import { WELCOME_FLAG } from '../../lib/motion';

/**
 * Remonta a cada troca de página do painel (ADR-022): a página nova entra com fade curto.
 * Logo depois do login, os blocos chegam em sequência — uma vez só por entrada no sistema.
 */
export default function AdminTemplate({ children }: { children: ReactNode }) {
  const [welcome, setWelcome] = useState(false);
  useLayoutEffect(() => {
    if (window.sessionStorage.getItem(WELCOME_FLAG)) {
      window.sessionStorage.removeItem(WELCOME_FLAG);
      setWelcome(true);
    }
  }, []);
  return <div className={`flex flex-col gap-5 ${welcome ? 'shapeiro-stagger' : 'shapeiro-anim-page'}`}>{children}</div>;
}
