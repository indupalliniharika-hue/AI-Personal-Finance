/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,jsx}"],
  theme: {
    extend: {
      colors: {
        brand: {
          50: "#eff6ff",
          100: "#dbeafe",
          200: "#bfdbfe",
          500: "#2e5da8",
          600: "#1c407a",
          700: "#153260",
          800: "#0f2447",
        },
      },
    },
  },
  plugins: [],
};
