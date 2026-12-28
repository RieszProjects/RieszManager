import { defineConfig } from "vite";
import { resolve } from "node:path";
import react from "@vitejs/plugin-react";
import { cpSync } from "node:fs";

export default defineConfig({
  resolve: { alias: { "@": resolve(".shared") } },
  plugins: [
    react(),
    {
      name: "manager-push",
      enforce: "pre",
      // The shared update banner imports this optional hook. Never install the
      // original PWA's navigation fallback or precache in this build.
      resolveId(id) {
        if (id === "virtual:pwa-register") return "\0" + id;
      },
      load(id) {
        if (id === "\0virtual:pwa-register") return "export const registerSW = () => async () => {}";
      },
    },
    {
      name: "manager-assets",
      writeBundle({ dir }) {
        if (!dir) return;
        for (const name of ["mascot", "icons", "doll", "favicon.png", "pcm-worklet.js", "push-sw.js"]) {
          cpSync("../frontend/public/" + name, resolve(dir, name), { recursive: true });
        }
      },
    },
  ],
  build: {
    target: "es2022",
    chunkSizeWarningLimit: 1500,
    rollupOptions: { input: { office: resolve("index.html"), screen: resolve("screen.html") } },
  },
});
