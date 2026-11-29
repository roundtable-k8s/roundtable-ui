/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        // Secondary text. Tailwind's gray-500 (#6b7280) is 3:1 on the slate
        // panels; this keeps it dimmer than gray-400 but at 4.5:1 (WCAG AA)
        // on slate-800, which the layout check's contrast rule requires.
        gray: { 500: '#8b929e' },
        roundtable: {
          gold: '#D4AF37',
          crimson: '#DC143C',
          navy: '#0A1628',
          slate: '#1E293B',
          steel: '#334155',
        },
      },
    },
  },
  plugins: [],
}
