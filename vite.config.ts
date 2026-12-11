import { defineConfig, Plugin } from "vite";
import react from "@vitejs/plugin-react";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";

const host = process.env.TAURI_DEV_HOST;

function serveLocalOrtWasmPlugin(): Plugin {
  const ortDir = path.resolve(__dirname, "./vendor/ort");

  return {
    name: "bankai-local-ort-wasm",
    resolveId(id, importer) {
      if (importer && importer.includes("kokoro-js") && (id === "fs/promises" || id === "path")) {
        return `\0virtual:kokoro-${id}`;
      }
      return null;
    },
    load(id) {
      if (id === "\0virtual:kokoro-fs/promises" || id === "\0virtual:kokoro-path") {
        return "export default {};";
      }
      return null;
    },
    configureServer(server) {
      server.middlewares.use("/ort", (req, res, next) => {
        const cleanRel = (req.url || "").split("?")[0].replace(/^\/+/, "");
        if (!cleanRel || cleanRel.includes("..")) {
          next();
          return;
        }
        const target = path.join(ortDir, cleanRel);
        if (!fs.existsSync(target) || !fs.statSync(target).isFile()) {
          next();
          return;
        }
        if (cleanRel.endsWith(".mjs") || cleanRel.endsWith(".js")) {
          res.setHeader("Content-Type", "text/javascript; charset=utf-8");
        } else if (cleanRel.endsWith(".wasm")) {
          res.setHeader("Content-Type", "application/wasm");
        }
        fs.createReadStream(target).pipe(res);
      });
    },
    generateBundle() {
      if (!fs.existsSync(ortDir)) return;
      for (const name of fs.readdirSync(ortDir)) {
        const fullPath = path.join(ortDir, name);
        if (!fs.statSync(fullPath).isFile()) continue;
        this.emitFile({
          type: "asset",
          fileName: `ort/${name}`,
          source: fs.readFileSync(fullPath),
        });
      }
    },
  };
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), serveLocalOrtWasmPlugin()],
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host
      ? {
          protocol: "ws",
          host,
          port: 1421,
        }
      : undefined,
    watch: {
      ignored: ["**/src-tauri/**"],
    },
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
      "kokoro-js": path.resolve(__dirname, "./node_modules/kokoro-js/dist/kokoro.js"),
    },
  },
  optimizeDeps: {
    exclude: ["kokoro-js", "@huggingface/transformers"],
  },
  worker: {
    format: "es",
  },
  // @ts-expect-error vitest test config
  test: {
    globals: true,
    environment: "jsdom",
    setupFiles: ["./src/test/setup.ts"],
    css: true,
  },
});
