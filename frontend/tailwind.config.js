/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,jsx}"],
  theme: {
    extend: {
      fontFamily: {
        sans: ["Inter", "system-ui", "-apple-system", "Segoe UI", "Roboto", "sans-serif"],
      },
      colors: {
        navy: {
          950: "#071426",
          900: "#0B1F3A",
          800: "#102A43",
          700: "#163A5F",
          600: "#1E4E79",
          500: "#2B6599",
          100: "#DCE8F4",
          50: "#F0F5FA",
        },
        teal: {
          700: "#0F766E",
          600: "#0D9488",
          500: "#14B8A6",
          400: "#2DD4BF",
          100: "#CCFBF1",
          50: "#F0FDFA",
        },
        brand: {
          50: "#F0FDFA",
          100: "#CCFBF1",
          200: "#99F6E4",
          500: "#0D9488",
          600: "#0B1F3A",
          700: "#102A43",
          800: "#071426",
        },
      },
      boxShadow: {
        card: "0 1px 2px rgba(11, 31, 58, 0.04), 0 4px 16px -4px rgba(11, 31, 58, 0.06)",
        "card-hover": "0 4px 10px rgba(11, 31, 58, 0.06), 0 12px 28px -8px rgba(11, 31, 58, 0.12)",
      },
    },
  },
  plugins: [],
};
