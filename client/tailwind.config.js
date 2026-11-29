/**
 * Every scale points at the design tokens of src/tokens.css: change a value there, not here.
 * The scales replace Tailwind's defaults (not extend them), so a class outside the design system
 * (`text-base`, `rounded-2xl`, `shadow-xl`, `z-50`, `text-red-600`…) is not generated at all.
 * @type {import('tailwindcss').Config}
 */
const rgb = (name) => `rgb(var(--${name}) / <alpha-value>)`;
const size = (name) => [`var(--text-${name})`, { lineHeight: `var(--leading-${name})` }];

module.exports = {
  content: ['./src/**/*.{html,ts}'],
  darkMode: 'class',
  theme: {
    colors: {
      transparent: 'transparent',
      current: 'currentColor',
      inherit: 'inherit',
      white: rgb('white'),
      black: rgb('black'),
      // Surfaces
      app: rgb('c-app'),
      surface: rgb('c-surface'),
      canvas: rgb('c-canvas'),
      sunken: rgb('c-sunken'),
      tint: rgb('c-tint'),
      strong: rgb('c-strong'),
      control: { DEFAULT: rgb('c-control'), hover: rgb('c-control-hover'), border: rgb('c-control-border') },
      field: rgb('c-field'),
      // Text
      fg: { DEFAULT: rgb('c-fg'), strong: rgb('c-fg-strong'), secondary: rgb('c-fg-secondary'), subtle: rgb('c-fg-subtle') },
      // Lines
      line: rgb('c-line'),
      // Accent and status
      accent: { DEFAULT: rgb('c-accent'), hover: rgb('c-accent-hover'), text: rgb('c-accent-text'), on: rgb('c-on-accent') },
      danger: { DEFAULT: rgb('c-danger'), solid: rgb('c-danger-solid'), 'solid-hover': rgb('c-danger-solid-hover') },
      warning: rgb('c-warning'),
      success: rgb('c-success'),
      focus: rgb('c-focus'),
      backdrop: rgb('c-backdrop'),
    },
    fontFamily: {
      sans: 'var(--font-sans)',
      mono: 'var(--font-mono)',
    },
    fontSize: {
      '2xs': size('2xs'),
      xs: size('xs'),
      sm: size('sm'),
      md: size('md'),
      lg: size('lg'),
      xl: size('xl'),
    },
    fontWeight: {
      normal: 'var(--weight-regular)',
      medium: 'var(--weight-medium)',
      semibold: 'var(--weight-semibold)',
      bold: 'var(--weight-bold)',
    },
    borderRadius: {
      none: '0',
      sm: 'var(--radius-sm)',
      DEFAULT: 'var(--radius-sm)',
      md: 'var(--radius-md)',
      lg: 'var(--radius-lg)',
      xl: 'var(--radius-xl)',
      full: 'var(--radius-full)',
    },
    boxShadow: {
      none: 'none',
      sm: 'var(--shadow-sm)',
      md: 'var(--shadow-md)',
      lg: 'var(--shadow-lg)',
    },
    zIndex: {
      0: '0',
      sticky: 'var(--z-sticky)',
      dropdown: 'var(--z-dropdown)',
      drawer: 'var(--z-drawer)',
      modal: 'var(--z-modal)',
      tour: 'var(--z-tour)',
      toast: 'var(--z-toast)',
      tooltip: 'var(--z-tooltip)',
    },
    transitionDuration: {
      DEFAULT: 'var(--duration-fast)',
      fast: 'var(--duration-fast)',
      base: 'var(--duration-base)',
      slow: 'var(--duration-slow)',
    },
    transitionTimingFunction: {
      DEFAULT: 'var(--ease-standard)',
      standard: 'var(--ease-standard)',
      out: 'var(--ease-out)',
      in: 'var(--ease-in)',
    },
    extend: {
      // The 4 px steps of the spacing tokens (the other Tailwind steps are the same 4 px grid: 0.5 = 2 px, 1.5 = 6 px…).
      spacing: {
        1: 'var(--space-1)',
        2: 'var(--space-2)',
        3: 'var(--space-3)',
        4: 'var(--space-4)',
        6: 'var(--space-6)',
        8: 'var(--space-8)',
        12: 'var(--space-12)',
      },
    },
  },
  plugins: [],
};
