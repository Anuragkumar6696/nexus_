import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        nexus: {
          bg: "#0a0e14",
          panel: "#111822",
          border: "#1e2a3a",
          text: "#c6d5e4",
          muted: "#6b7a8d",
          accent: "#3b82f6",
        },
        status: {
          healthy: "#10b981",
          degraded: "#f59e0b",
          failed: "#ef4444",
          quarantined: "#a855f7",
          pending: "#6b7280",
          processing: "#3b82f6",
          retrying: "#f59e0b",
          completed: "#10b981",
          dead: "#ef4444",
          active: "#10b981",
        },
      },
      fontFamily: {
        mono: ['ui-monospace', 'SFMono-Regular', 'Menlo', 'Monaco', 'Consolas', 'monospace'],
      },
    },
  },
  plugins: [],
};
export default config;
