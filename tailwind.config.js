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
          bg: '#171c26',
          surface: '#1f2430',
          elevated: '#252b3a',
          editor: '#14171f',
          highlight: '#4066b3',
          border: '#2b3245',
          borderFocus: '#4e5d78',
        },
        text: {
          primary: '#f8f9fa',
          secondary: '#a0a8b9',
          muted: '#878fa1',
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
