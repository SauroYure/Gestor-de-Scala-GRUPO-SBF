import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', '-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'Roboto', 'sans-serif'],
        heading: ['Space Grotesk', 'sans-serif'],
        mono: ['JetBrains Mono', 'monospace'],
      },
      colors: {
        brand: {
          bg: '#050608',
          card: '#0D1117',
          cardSecondary: '#11161D',
          border: '#252B35',
          red: '#E31B23',
          redDark: '#B91C1C',
          green: '#00C781',
          blue: '#1683FF',
          yellow: '#FFC400',
          text: '#F5F7FA',
          muted: '#9CA3AF',
        }
      }
    },
  },
  plugins: [],
};
export default config;
