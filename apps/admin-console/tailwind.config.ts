import type { Config } from 'tailwindcss';

const config: Config = {
  content: [
    './src/pages/**/*.{js,ts,jsx,tsx,mdx}',
    './src/components/**/*.{js,ts,jsx,tsx,mdx}',
    './src/app/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  theme: {
    extend: {
      colors: {
        // Neutral admin console palette with semantic operations colors for scanability.
        background: '#F7F7F7',
        surface: '#FFFFFF',
        card: '#F1F1F1',
        primary: '#2563EB',
        success: '#15803D',
        warning: '#B45309',
        error: '#DC2626',
        'text-primary': '#111111',
        'text-secondary': '#3F3F46',
        'text-muted': '#71717A',
        'status-open': '#2563EB',
        'status-waiting-user': '#B45309',
        'status-waiting-admin': '#DC2626',
        'status-closed': '#71717A',
        // Chat bubbles
        'admin-bubble': '#111111',
        'user-bubble': '#F1F1F1',
        // Feedback categories
        'cat-bug': '#DC2626',
        'cat-feature': '#2563EB',
        'cat-improvement': '#15803D',
        'cat-general': '#3F3F46',
      },
      fontFamily: {
        sans: ['-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'Roboto', 'sans-serif'],
      },
    },
  },
  plugins: [],
};

export default config;
