// The dev page server: Vite serves the page from frontend/ and proxies /api to the backend, as in the main project.
// Used by the root dev launcher (dev.ts) and by the tests; `npm run dev -w frontend` runs the same config alone.
import { fileURLToPath } from "node:url";
import { createServer, type ProxyOptions, type ViteDevServer } from "vite";

const root = fileURLToPath(new URL(".", import.meta.url));

/**
 * `/api` (including event streams) to the backend on `backendPort`, at the address it binds (`--host`): loopback for the
 * wildcards `0.0.0.0` and `::`, brackets for IPv6. The backend accepts streams only from its own localhost origins and
 * `--public-origin`, so the page server's own origin (`http://` + the request's Host) is rewritten to
 * `http://127.0.0.1:<port>`, which it always accepts; any other Origin is forwarded unchanged and still rejected there.
 */
export function apiProxy(backendPort: number, backendHost = "127.0.0.1"): Record<string, ProxyOptions> {
  const address =
    backendHost === "0.0.0.0" || backendHost === "::" ? "127.0.0.1" : backendHost.includes(":") ? `[${backendHost}]` : backendHost;
  const target = `http://${address}:${backendPort}`;
  const accepted = `http://127.0.0.1:${backendPort}`;
  return {
    "/api": {
      target,
      configure: (proxy) => {
        proxy.on("proxyReq", (proxyReq, req) => {
          const { origin, host } = req.headers;
          if (origin && host && origin === `http://${host}`) proxyReq.setHeader("origin", accepted);
        });
      },
    },
  };
}

export type PageServer = { url: string; vite: ViteDevServer; close: () => Promise<void> };

/**
 * Starts Vite on `port` (the next free port if taken) with `/api` proxied to the backend on `backendPort`. `watch: false`
 * (tests) makes the file watcher ignore every path, so there is no hot reload: Vite otherwise keeps adding watchers for
 * a page it just served after `close()` returns, which keeps a test process alive. (`server.watch: null` does not work
 * here: merging with `vite.config.ts` drops null values.)
 */
export async function startPage({
  backendPort,
  backendHost,
  port = 5173,
  watch = true,
}: {
  backendPort: number;
  backendHost?: string;
  port?: number;
  watch?: boolean;
}): Promise<PageServer> {
  const vite = await createServer({
    root,
    // Keep the backend's startup lines on screen; Vite would otherwise clear the terminal.
    clearScreen: false,
    server: {
      port,
      strictPort: false,
      proxy: apiProxy(backendPort, backendHost),
      ...(watch ? {} : { watch: { ignored: () => true } }),
    },
  });
  await vite.listen();
  const url = (vite.resolvedUrls?.local[0] ?? `http://127.0.0.1:${port}/`).replace(/\/$/, "");
  return { url, vite, close: () => vite.close() };
}
