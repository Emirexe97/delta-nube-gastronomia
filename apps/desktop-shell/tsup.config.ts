import { defineConfig } from "tsup";

export default defineConfig({
  entry: ["src/main.ts", "src/preload.ts", "src/print-preview-preload.ts"],
  format: ["cjs"],
  platform: "node",
  target: "node20",
  outDir: "dist",
  define: { __DN_WINDOWS_STABLE_PIN__: "null" },
  sourcemap: true,
  clean: true,
  noExternal: [/^@gastronomy\//, /^qrcode(?:\/.*)?$/],
  external: ["electron", "better-sqlite3-multiple-ciphers"],
});
