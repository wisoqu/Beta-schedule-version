import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import path from "path";
import { defineConfig } from "vite";

// Конфигурация Vite: сборка фронтенда и проксирование /api и /ics на Express-сервер при разработке.
export default defineConfig(() => {
  const base = process.env.APP_BASE_PATH ?? "/";
  const apiPort = process.env.API_PORT ?? "3000";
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
      proxy: {
        "/api": `http://127.0.0.1:${apiPort}`,
        "/ics": `http://127.0.0.1:${apiPort}`,
      },
    },
    preview: {
      host: "0.0.0.0",
      port: 4173,
      allowedHosts: true as const,
    },
  };
});
