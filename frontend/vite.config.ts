import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "path";
import tailwindcss from "@tailwindcss/vite";

const apiProxy = { target: "http://localhost:4301", changeOrigin: true };

export default defineConfig({
  plugins: [react(), tailwindcss()],
  base: "/",
  // The repo-root .env is the single config source for every package (see the API's
  // main.ts); read the VITE_* keys (e.g. VITE_SENTRY_DSN) from there too.
  envDir: path.resolve(__dirname, ".."),
  resolve: {
    alias: { "@": path.resolve(__dirname, "./src") },
  },
  server: {
    host: "0.0.0.0",
    port: 4300,
    // Dev server only: it may be reached through a port-forward hostname, so accept any host.
    allowedHosts: true,
    proxy: {
      "/api": apiProxy,
      // The OAuth authorization server mounts at the API's origin root, not under /api.
      "/.well-known": apiProxy,
      "/register": apiProxy,
      "/authorize": apiProxy,
      "/token": apiProxy,
      "/revoke": apiProxy,
      "/docs": apiProxy,
      // Local Dex issuer (compose profile `oidc`), same-origin so OIDC redirects work through port forwards.
      "/dex": { target: "http://localhost:5556", changeOrigin: true },
    },
  },
  build: { outDir: "dist", sourcemap: true },
});
