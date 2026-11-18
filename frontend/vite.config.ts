import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "node:path";
import tailwindcss from "@tailwindcss/vite";

const apiProxy = { target: "http://localhost:4301", changeOrigin: true };

export default defineConfig({
  plugins: [react(), tailwindcss()],
  base: "/",
  resolve: {
    alias: { "@": path.resolve(import.meta.dirname, "./src") },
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
