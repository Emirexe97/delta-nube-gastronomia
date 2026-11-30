// Capture current POS renderer screens using the synthetic Vite demo API.
// Usage: pnpm --filter @gastronomy/web dev:demo --port 5178 --strictPort
//        node scripts/capture-portal-pos.mjs
// The demo server must be local; this script never uses real profiles or network assets.
import { chromium } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const baseUrl = process.env.POS_DEMO_URL ?? "http://127.0.0.1:5178";
const origin = new URL(baseUrl);
if (origin.protocol !== "http:" || !["localhost", "127.0.0.1", "[::1]"].includes(origin.hostname)) {
  throw new Error("Usá la URL local del renderer en modo demo.");
}
const assets = resolve("apps/gastronomy-portal/public/portal-assets");
const scratch = mkdtempSync(join(tmpdir(), "pos-portal-capture-"));
const browser = await chromium.launch({ headless: true });

async function capture(route, filename, setup = async () => {}) {
  const context = await browser.newContext({ viewport: { width: 1366, height: 768 }, deviceScaleFactor: 1 });
  await context.route("**/*", (route) => new URL(route.request().url()).origin === origin.origin ? route.continue() : route.abort());
  const page = await context.newPage();
  await page.goto(`${baseUrl}/#/${route}`, { waitUntil: "networkidle" });
  await page.getByRole("button", { name: /Modo demostración/ }).waitFor();
  const skipTutorial = page.getByRole("button", { name: "Omitir por ahora" });
  if (await skipTutorial.isVisible()) await skipTutorial.click();
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  await setup(page);
  await page.evaluate(() => document.fonts.ready);
  const png = join(scratch, `${filename}.png`);
  const webp = join(assets, `${filename}.webp`);
  await page.screenshot({ path: png, fullPage: false, animations: "disabled" });
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-i", png, "-frames:v", "1", "-c:v", "libwebp", "-quality", "80", "-method", "6", webp]);
  const info = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
  console.log(`${webp} — ${info.width}x${info.height}, ${statSync(webp).size} bytes`);
  await context.close();
}

try {
  await capture("salon", "pos-salon", async (page) => {
    await page.getByRole("tab", { name: "Plano" }).click();
  });
  await capture("pedidos", "pos-pedido");
  await capture("caja", "pos-caja");
} finally {
  await browser.close();
  rmSync(scratch, { recursive: true, force: true });
}
