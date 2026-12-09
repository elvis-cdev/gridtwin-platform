import type { Config } from "tailwindcss";
const config: Config = {
  content: ["./src/**/*.{js,ts,jsx,tsx,mdx}"],
  theme: { extend: { colors: { ink: "#17253b", muted: "#718096", canvas: "#f5f7fa", line: "#e7ebf0", brand: "#2563eb" }, boxShadow: { panel: "0 1px 2px rgba(16,24,40,.04), 0 4px 14px rgba(16,24,40,.035)" } } },
  plugins: []
};
export default config;
