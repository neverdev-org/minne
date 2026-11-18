import path from "node:path";
import { defineConfig } from "vitest/config";

// Separate from vite.config.ts so tests skip the Tailwind plugin and the dev-server proxy.
export default defineConfig({
  resolve: {
    alias: { "@": path.resolve(import.meta.dirname, "./src") },
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.{ts,tsx}"],
  },
});
