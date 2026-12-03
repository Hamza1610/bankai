/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        app: {
          bg: 'rgb(var(--bg-app-rgb) / <alpha-value>)',
          surface: 'rgb(var(--bg-surface-rgb) / <alpha-value>)',
          sidebar: 'rgb(var(--bg-sidebar-rgb) / <alpha-value>)',
          elevated: 'rgb(var(--bg-surface-elevated-rgb) / <alpha-value>)',
          editor: 'rgb(var(--bg-editor-rgb) / <alpha-value>)',
          highlight: 'rgb(var(--bg-highlight-rgb) / <alpha-value>)',
          border: 'rgb(var(--border-subtle-rgb) / <alpha-value>)',
          borderFocus: 'rgb(var(--border-focus-rgb) / <alpha-value>)',
        },
        text: {
          primary: 'rgb(var(--text-primary-rgb) / <alpha-value>)',
          secondary: 'rgb(var(--text-secondary-rgb) / <alpha-value>)',
          muted: 'rgb(var(--text-muted-rgb) / <alpha-value>)',
        },
        accent: {
          blue: '#3b82f6',
          cyan: '#38bdf8',
          success: '#10b981',
          warning: '#f59e0b',
          error: '#ef4444',
          info: '#6366f1',
        }
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'sans-serif'],
        mono: ['JetBrains Mono', 'Fira Code', 'monospace'],
      },
      fontSize: {
        'xs': ['0.875rem', { lineHeight: '1.25rem' }],   /* 14px (prev 12px) */
        'sm': ['1rem', { lineHeight: '1.5rem' }],         /* 16px (prev 14px) */
        'base': ['1.125rem', { lineHeight: '1.75rem' }],  /* 18px (prev 16px) */
        'lg': ['1.25rem', { lineHeight: '1.75rem' }],     /* 20px (prev 18px) */
        'xl': ['1.45rem', { lineHeight: '2rem' }],        /* 23px (prev 20px) */
        '2xl': ['1.75rem', { lineHeight: '2.25rem' }],    /* 28px (prev 24px) */
        '3xl': ['2.25rem', { lineHeight: '2.5rem' }],     /* 36px (prev 30px) */
        '4xl': ['2.75rem', { lineHeight: '3rem' }],       /* 44px (prev 36px) */
        '5xl': ['3.5rem', { lineHeight: '1.1' }],         /* 56px (prev 48px) */
      }
    },
  },
  plugins: [],
}
