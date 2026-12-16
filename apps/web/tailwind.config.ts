import type { Config } from 'tailwindcss';

const config: Config = {
  darkMode: ['class', '[data-theme="dark"]'],
  content: [
    './src/**/*.{js,ts,jsx,tsx,mdx}',
    '../../packages/ui/src/**/*.{js,ts,jsx,tsx}',
  ],
  theme: {
    extend: {
      colors: {
        paper: 'var(--shapeiro-paper)',
        tray: 'var(--shapeiro-tray)',
        card: 'var(--shapeiro-card)',
        field: 'var(--shapeiro-field)',
        hover: 'var(--shapeiro-hover)',
        sidebar: 'var(--shapeiro-sidebar)',
        ink: 'var(--shapeiro-ink)',
        'ink-soft': 'var(--shapeiro-ink-soft)',
        'ink-muted': 'var(--shapeiro-ink-muted)',
        line: 'var(--shapeiro-border)',
        'line-strong': 'var(--shapeiro-border-strong)',
        accent: 'var(--shapeiro-accent)',
        brand: 'var(--shapeiro-brand-primary)',
        positive: 'var(--shapeiro-positive)',
        warning: 'var(--shapeiro-warning)',
      },
      borderRadius: {
        tray: 'var(--shapeiro-radius-tray)',
        card: 'var(--shapeiro-radius-card)',
        control: 'var(--shapeiro-radius-control)',
      },
      fontFamily: {
        display: ['var(--shapeiro-font-display)'],
        sans: ['var(--shapeiro-font-sans)'],
      },
    },
  },
  plugins: [],
};

export default config;
