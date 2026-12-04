import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import path from "path";
import { defineConfig } from "vite";

// Static SPA build: the beta board runs entirely in the browser and stores the
// timetable in localStorage, so the production bundle is a plain static site.
// `base` is configurable because the board may later be mounted under a path
// (for example /schedule) on the same domain as the Interactive Calendar.
export default defineConfig(() => {
  const base = process.env.APP_BASE_PATH ?? "/";
  return {
    base,
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: {
        "@": path.resolve(__dirname, "."),
      },
    },
    server: {
      host: "0.0.0.0",
      port: 5173,
      allowedHosts: true as const,
      proxy: { "/api": "http://127.0.0.1:3000" },
    },
    preview: {
      host: "0.0.0.0",
      port: 4173,
      allowedHosts: true as const,
    },
  };
});
