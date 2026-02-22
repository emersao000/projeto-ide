/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        surface:  '#ffffff',
        panel:    '#f8f8f9',
        hover:    '#f1f1f3',
        active:   '#e8e8ec',
        line:     '#e4e4e7',
        'line-2': '#d1d1d6',
        ink:      '#0f0f11',
        'ink-2':  '#52525c',
        'ink-3':  '#a1a1aa',
        'ink-4':  '#d4d4d8',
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
        card:  '0 1px 4px rgba(0,0,0,0.06), 0 0 0 1px rgba(0,0,0,0.04)',
        modal: '0 8px 32px rgba(0,0,0,0.12), 0 0 0 1px rgba(0,0,0,0.06)',
      },
    },
  },
  plugins: [],
}
