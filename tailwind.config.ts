import type { Config } from 'tailwindcss'

const cssVar = (name: string) => `rgb(var(${name}) / <alpha-value>)`

export default {
  content: ['./index.html', './src/**/*.{vue,js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        surface: {
          0: cssVar('--color-surface-0'),
          1: cssVar('--color-surface-1'),
          2: cssVar('--color-surface-2'),
          3: cssVar('--color-surface-3'),
          4: cssVar('--color-surface-4'),
          5: cssVar('--color-surface-5'),
        },
        line: cssVar('--color-line'),
        text: {
          primary: cssVar('--color-text-primary'),
          secondary: cssVar('--color-text-secondary'),
          muted: cssVar('--color-text-muted'),
          inverse: cssVar('--color-text-inverse'),
        },
        accent: {
          DEFAULT: cssVar('--color-accent'),
          hover: cssVar('--color-accent-hover'),
          muted: cssVar('--color-accent-muted'),
          subtle: cssVar('--color-accent-subtle'),
        },
        success: {
          DEFAULT: cssVar('--color-success'),
          subtle: cssVar('--color-success-subtle'),
        },
        warning: {
          DEFAULT: cssVar('--color-warning'),
          subtle: cssVar('--color-warning-subtle'),
        },
        danger: {
          DEFAULT: cssVar('--color-danger'),
          subtle: cssVar('--color-danger-subtle'),
        },
      },
      fontFamily: {
        sans: [
          '-apple-system',
          'BlinkMacSystemFont',
          '"SF Pro Text"',
          '"Segoe UI"',
          '"PingFang SC"',
          '"Noto Sans SC"',
          'Helvetica',
          'Arial',
          'sans-serif',
        ],
        mono: [
          '"SF Mono"',
          '"JetBrains Mono"',
          '"Fira Code"',
          '"Cascadia Code"',
          'Consolas',
          'monospace',
        ],
      },
      fontSize: {
        meta: ['12px', { lineHeight: '16px' }],
        caption: ['13px', { lineHeight: '18px' }],
        body: ['15px', { lineHeight: '24px' }],
        title: ['20px', { lineHeight: '26px' }],
        display: ['24px', { lineHeight: '30px' }],
        '2xs': ['12px', { lineHeight: '16px' }],
        xs: ['13px', { lineHeight: '18px' }],
        sm: ['15px', { lineHeight: '24px' }],
        base: ['16px', { lineHeight: '26px' }],
        lg: ['20px', { lineHeight: '26px' }],
        xl: ['24px', { lineHeight: '30px' }],
        '2xl': ['28px', { lineHeight: '34px' }],
        '3xl': ['32px', { lineHeight: '38px' }],
      },
      borderRadius: {
        ios: '20px',
        'ios-lg': '28px',
      },
      boxShadow: {
        ios: 'var(--shadow-ios)',
        'ios-lg': 'var(--shadow-ios-lg)',
        'ios-pill': 'var(--shadow-ios-pill)',
      },
      animation: {
        'fade-in': 'fadeIn 150ms ease-out',
        'fade-in-up': 'fadeInUp 200ms ease-out',
        'fade-in-down': 'fadeInDown 200ms ease-out',
        'slide-in-left': 'slideInLeft 200ms ease-out',
        'slide-in-right': 'slideInRight 250ms ease-out',
        'scale-in': 'scaleIn 200ms cubic-bezier(0.16, 1, 0.3, 1)',
        'spin-slow': 'spin 2s linear infinite',
      },
      keyframes: {
        fadeIn: {
          from: { opacity: '0' },
          to: { opacity: '1' },
        },
        fadeInUp: {
          from: { opacity: '0', transform: 'translateY(8px)' },
          to: { opacity: '1', transform: 'translateY(0)' },
        },
        fadeInDown: {
          from: { opacity: '0', transform: 'translateY(-8px)' },
          to: { opacity: '1', transform: 'translateY(0)' },
        },
        slideInLeft: {
          from: { transform: 'translateX(-100%)' },
          to: { transform: 'translateX(0)' },
        },
        slideInRight: {
          from: { transform: 'translateX(100%)' },
          to: { transform: 'translateX(0)' },
        },
        scaleIn: {
          from: { opacity: '0', transform: 'scale(0.95)' },
          to: { opacity: '1', transform: 'scale(1)' },
        },
      },
      transitionTimingFunction: {
        spring: 'cubic-bezier(0.16, 1, 0.3, 1)',
      },
    },
  },
  plugins: [],
} satisfies Config
