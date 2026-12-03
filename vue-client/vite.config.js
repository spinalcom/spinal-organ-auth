import { defineConfig, loadEnv } from "vite";
import vue from "@vitejs/plugin-vue";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  const apiTarget = env.VITE_API_TARGET || "http://127.0.0.1:8066";
  const apiOrigin = new URL(apiTarget).origin;
  const proxyToApi = () => ({
    target: apiTarget,
    changeOrigin: true,
    configure(proxy) {
      proxy.on("proxyReq", (proxyRequest) => {
        // The API deliberately ignores auth cookies sent from an untrusted
        // Origin. During development the browser origin is Vite (:8081), so
        // align it with the proxied Host (:8066) to preserve same-origin auth.
        proxyRequest.setHeader("origin", apiOrigin);
      });
    }
  });

  return {
    plugins: [vue()],
    server: {
      port: 8081,
      proxy: {
        "/users": proxyToApi(),
        "/applications": proxyToApi(),
        "/platforms": proxyToApi(),
        "/logs": proxyToApi(),
        "/codes": proxyToApi(),
        "/loginserver": proxyToApi(),
        "/tokens": proxyToApi(),
        "/oauth": proxyToApi()
      }
    },
    build: {
      outDir: "dist",
      emptyOutDir: true
    }
  };
});
