/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        surface:  '#ffffff',
        panel:    '#f9fafb',
        hover:    '#f3f4f6',
        active:   '#e5e7eb',
        line:     '#e5e7eb',
        'line-2': '#d1d5db',
        ink:      '#0f172a',
        'ink-2':  '#475569',
        'ink-3':  '#94a3b8',
        'ink-4':  '#cbd5e1',
        accent:         '#6366f1',
        'accent-2':     '#4f46e5',
        'accent-bg':    '#eef2ff',
        'accent-border':'#c7d2fe',
      },
      fontFamily: {
        sans: ['Inter', '-apple-system', 'system-ui', 'sans-serif'],
        mono: ["'JetBrains Mono'", 'monospace'],
      },
      boxShadow: {
        xs:    '0 1px 2px rgba(0,0,0,0.05)',
        card:  '0 2px 8px rgba(0,0,0,0.08), 0 0 0 1px rgba(0,0,0,0.04)',
        modal: '0 12px 32px rgba(0,0,0,0.1), 0 0 0 1px rgba(0,0,0,0.06)',
        lg:    '0 4px 12px rgba(0,0,0,0.1)',
      },
      animation: {
        'pulse-slow': 'pulse 3s cubic-bezier(0.4, 0, 0.6, 1) infinite',
      },
    },
  },
  plugins: [],
}
