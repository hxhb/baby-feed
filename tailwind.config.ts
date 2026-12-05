import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./app/**/*.{js,ts,jsx,tsx,mdx}",
    "./pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./components/**/*.{js,ts,jsx,tsx,mdx}",
    "./lib/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        background: "var(--background)",
        foreground: "var(--foreground)",
        brand: {
          50: '#fff5ef',
          100: '#ffe7da',
          200: '#ffcab0',
          500: '#f27457',
          600: '#de5b3f',
        },
        accent: {
          breast: '#ec4899',
          formula: '#0ea5e9',
          ad: '#f97316',
          health: '#10b981',
          sleep: '#8b5cf6',
          diaper: '#f59e0b',
        },
      },
      borderRadius: {
        'card': '22px',
        'button': '16px',
        'element': '12px',
      },
      boxShadow: {
        'card': '0 2px 14px rgba(176, 114, 72, 0.08)',
        'elevated': '0 6px 20px rgba(242, 116, 87, 0.28)',
        'pressed': '0 1px 4px rgba(176, 114, 72, 0.12)',
        'nav': '0 -4px 22px rgba(130, 82, 50, 0.08)',
      },
    },
  },
  plugins: [],
};
export default config;
