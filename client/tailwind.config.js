/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx,ts,tsx}'],
  theme: {
    extend: {
      colors: {
        navy: {
          950: '#030714',
          900: '#061029',
          850: '#09183a',
          800: '#0d2252',
          700: '#14306e',
        },
        electric: {
          300: '#8cf0ff',
          400: '#29d8ff',
          500: '#00aaff',
          600: '#0077e6',
        },
        storm: {
          orange: '#ff5e00',
          amber: '#ff9900',
          yellow: '#ffe01b',
        },
      },
      fontFamily: {
        title: ['"Exo 2"', 'Orbitron', 'sans-serif'],
        display: ['Orbitron', 'Space Grotesk', 'sans-serif'],
        heading: ['Space Grotesk', 'Inter', 'sans-serif'],
        sans: ['Inter', 'system-ui', 'sans-serif'],
        mono: ['JetBrains Mono', 'ui-monospace', 'monospace'],
      },
      boxShadow: {
        'neon-blue': '0 0 28px rgba(0, 170, 255, 0.42)',
        'neon-orange': '0 0 28px rgba(255, 94, 0, 0.42)',
        'neon-card': '0 12px 44px rgba(0, 0, 0, 0.52), inset 0 1px 0 rgba(41, 216, 255, 0.22)',
      },
      backgroundImage: {
        'circuit-grid':
          'linear-gradient(rgba(0, 180, 255, 0.06) 1px, transparent 1px), linear-gradient(90deg, rgba(0, 180, 255, 0.06) 1px, transparent 1px)',
      },
    },
  },
  plugins: [],
};
