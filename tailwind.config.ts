import type { Config } from "tailwindcss";

const config: Config = {
  darkMode: ["class"],
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        brand: {
          50: "#eefdf6",
          100: "#d6f8e7",
          200: "#aef0cf",
          300: "#7de3b1",
          400: "#45cf8a",
          500: "#1fb96d",
          600: "#139a59",
          700: "#137a48",
          800: "#14613c",
          900: "#125033"
        }
      },
      boxShadow: {
        soft: "0 10px 30px rgba(15, 23, 42, 0.08)"
      },
      borderRadius: {
        xl2: "1.25rem"
      }
    }
  },
  plugins: []
};

export default config;
