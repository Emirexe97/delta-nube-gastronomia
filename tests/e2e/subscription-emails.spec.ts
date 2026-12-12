import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";

test("correos de Mi cuenta: portal y logo local, sin recursos remotos ni desbordes", async ({ page }, testInfo) => {
  const { renderSubscriptionEmail } = await import("../../apps/licensing-service/dist/subscription-email-template.js");
  const logo = await readFile("apps/licensing-service/dist/public/portal-assets/simbolo.png");
  const requests: string[] = [];
  await page.route("**/*", route => { requests.push(route.request().url()); return route.abort(); });
  const businessName = "Café de la Plaza";
  const term = { businessName, paidThrough: "2026-12-18T15:00:00Z", transferPublished: true };
  const samples = [
    ["aviso-prueba", { ...term, trial: true, kind: "REMINDER", days: 7 }],
    ["aviso-suscripcion", { ...term, trial: false, kind: "REMINDER", days: 1 }],
    ["fin-prueba", { ...term, trial: true, kind: "EXPIRED" }],
    ["gracia", { ...term, trial: false, kind: "EXPIRED" }],
    ["pago", { businessName, kind: "PAYMENT", amountCents: 1490050, paidAt: "2026-12-11T15:00:00Z",
      paidThrough: "2027-01-19T02:59:59.999Z", suspended: false }],
  ] as const;
  for (const [name, event] of samples) {
    const mail = renderSubscriptionEmail(event);
    // Browsers cannot resolve MIME CIDs; substitute the actual staged image only for this preview.
    await page.setContent(mail.html.replace("cid:gastronomia-logo", "data:image/png;base64," + logo.toString("base64")));
    await expect(page.getByRole("heading")).toHaveText(mail.subject.split(" — ")[0]);
    await expect(page.getByRole("link")).toHaveAttribute("href", "https://deltanubeweb.com/gastronomia/#contacto");
    expect(await page.locator("img").evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
    for (const width of [760, 390, 320]) {
      await page.setViewportSize({ width, height: 720 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      if (width !== 320)
        await page.screenshot({ path: testInfo.outputPath(name + "-" + width + ".png"), fullPage: true });
    }
  }
  expect(requests).toEqual([]);
});
