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
      }
    },
  },
  plugins: [],
}
