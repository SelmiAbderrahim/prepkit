import type { Config } from "tailwindcss";

const config: Config = {
  darkMode: ["class"],
  content: [
    "./src/app/**/*.{ts,tsx}",
    "./src/components/**/*.{ts,tsx}",
    "./src/lib/**/*.{ts,tsx}",
  ],
  theme: {
    container: {
      center: true,
      padding: "1rem",
      screens: { "2xl": "1400px" },
    },
    extend: {
      colors: {
        background: "hsl(var(--background))",
        foreground: "hsl(var(--foreground))",
        muted: {
          DEFAULT: "hsl(var(--muted))",
          foreground: "hsl(var(--muted-foreground))",
        },
        border: "hsl(var(--border))",
        input: "hsl(var(--input))",
        ring: "hsl(var(--ring))",
        primary: {
          DEFAULT: "hsl(var(--primary))",
          foreground: "hsl(var(--primary-foreground))",
        },
        card: {
          DEFAULT: "hsl(var(--card))",
          foreground: "hsl(var(--card-foreground))",
        },
        pk: {
          canvas: "hsl(var(--pk-canvas) / <alpha-value>)",
          surface: "hsl(var(--pk-surface) / <alpha-value>)",
          sunken: "hsl(var(--pk-sunken) / <alpha-value>)",
          raised: "hsl(var(--pk-raised) / <alpha-value>)",
          ink: "hsl(var(--pk-ink) / <alpha-value>)",
          "ink-muted": "hsl(var(--pk-ink-muted) / <alpha-value>)",
          "ink-faint": "hsl(var(--pk-ink-faint) / <alpha-value>)",
          line: "hsl(var(--pk-line) / <alpha-value>)",
          "line-strong": "hsl(var(--pk-line-strong) / <alpha-value>)",
          accent: "hsl(var(--pk-accent) / <alpha-value>)",
          "accent-hover": "hsl(var(--pk-accent-hover) / <alpha-value>)",
          "accent-ink": "hsl(var(--pk-accent-ink) / <alpha-value>)",
          "accent-soft": "hsl(var(--pk-accent-soft) / <alpha-value>)",
          "accent-text": "hsl(var(--pk-accent-text) / <alpha-value>)",
          focus: "hsl(var(--pk-focus) / <alpha-value>)",
          success: "hsl(var(--pk-success) / <alpha-value>)",
          "success-soft": "hsl(var(--pk-success-soft) / <alpha-value>)",
          warning: "hsl(var(--pk-warning) / <alpha-value>)",
          "warning-soft": "hsl(var(--pk-warning-soft) / <alpha-value>)",
          danger: "hsl(var(--pk-danger) / <alpha-value>)",
          "danger-soft": "hsl(var(--pk-danger-soft) / <alpha-value>)",
          info: "hsl(var(--pk-info) / <alpha-value>)",
          "info-soft": "hsl(var(--pk-info-soft) / <alpha-value>)",
          overlay: "hsl(var(--pk-overlay) / <alpha-value>)",
        },
      },
      borderRadius: {
        lg: "var(--radius)",
        md: "calc(var(--radius) - 2px)",
        sm: "calc(var(--radius) - 4px)",
        "pk-sm": "var(--pk-radius-sm)",
        pk: "var(--pk-radius)",
        "pk-lg": "var(--pk-radius-lg)",
        "pk-xl": "var(--pk-radius-xl)",
      },
      boxShadow: {
        "pk-sm": "var(--pk-shadow-sm)",
        "pk-md": "var(--pk-shadow-md)",
        "pk-lg": "var(--pk-shadow-lg)",
      },
      // Marketing type scale, ratio 1.25 on a 16px base.
      fontSize: {
        "pk-xs": ["0.8rem", { lineHeight: "1.25rem" }],
        "pk-lead": ["1.25rem", { lineHeight: "1.75rem" }],
        "pk-h3": ["1.5625rem", { lineHeight: "1.2" }],
        "pk-h2-sm": ["2.441rem", { lineHeight: "1.05" }],
        "pk-h2": ["3.052rem", { lineHeight: "1.05" }],
        "pk-hero": ["clamp(3rem, 1.5rem + 3.9vw, 5.5rem)", { lineHeight: "1" }],
      },
      spacing: {
        18: "4.5rem",
        30: "7.5rem",
      },
      transitionTimingFunction: {
        "pk-out": "var(--pk-ease-out)",
      },
      maxWidth: {
        "pk-content": "72rem",
        "pk-wide": "76rem",
        "pk-prose": "40rem",
        /** Default page column (880px) and data-heavy pages (1100px). */
        "pk-page": "55rem",
        "pk-data": "68.75rem",
      },
      fontFamily: {
        sans: ["var(--font-ui)", "system-ui", "sans-serif"],
        pk: ["var(--pk-font-sans)"],
        "pk-mono": ["var(--pk-font-mono)"],
      },
    },
  },
  plugins: [require("tailwindcss-animate")],
};

export default config;
