import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { apiProxy } from "./dev-server.ts";

// `npm run dev` at the root starts the page server with the backend's actual port; alone, /api goes to 3001.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: { outDir: "dist" },
  // No CORS: the page reaches /api through this proxy on its own origin, as the backend serves it directly. Port 5174, as
  // dev-server.ts uses (the next free one if taken), instead of Vite's default 5173.
  server: { host: "127.0.0.1", port: 5174, cors: false, proxy: apiProxy(3001) },
});
