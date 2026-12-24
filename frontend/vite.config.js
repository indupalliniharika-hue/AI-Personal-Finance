import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  const proxyTarget = (env.VITE_PROXY_TARGET || "http://127.0.0.1:8000").replace(/\/+$/, "");

  return {
    plugins: [react()],
    server: {
      port: 5173,
      proxy: {
        "/api": {
          target: proxyTarget,
          changeOrigin: true,
          timeout: 60000,
          proxyTimeout: 60000,
          rewrite: (path) => path.replace(/^\/api/, ""),
          configure: (proxy) => {
            proxy.on("error", (err, req, res) => {
              const code = err?.code || "PROXY_ERROR";
              const targetPath = (req?.url || "").replace(/^\/api/, "") || "/";
              // Never return a blank HTTP 500 that hides why the proxy failed.
              if (res && !res.headersSent && typeof res.writeHead === "function") {
                res.writeHead(502, { "Content-Type": "application/json" });
                res.end(
                  JSON.stringify({
                    proxy_error: true,
                    code,
                    requested_url: req?.url || "",
                    target: `${proxyTarget}${targetPath}`,
                    detail: `Vite dev proxy could not reach FastAPI at ${proxyTarget}${targetPath} (${code}). Confirm uvicorn is listening on ${proxyTarget}.`,
                  })
                );
              }
            });
          },
        },
      },
    },
  };
});
