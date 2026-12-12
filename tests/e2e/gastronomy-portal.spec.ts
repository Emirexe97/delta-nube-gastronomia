import { test, expect, type Page } from "@playwright/test";
import { extname, resolve } from "node:path";
import { readFile } from "node:fs/promises";

// Exercise the static files in a real browser without contacting public DNS or
// the license authority. Actual edge fall-through is covered by edge.test.mjs.
const origin = "https://gastronomia.example.test";
const files: Record<string, string> = {
  "/": "index.html",
  "/ayuda/": "ayuda/index.html",
  "/carta-de-ejemplo/": "carta-de-ejemplo/index.html",
  "/portal-assets/site.css": "portal-assets/site.css",
  "/portal-assets/pos-salon.webp": "portal-assets/pos-salon.webp",
  "/portal-assets/pos-pedido.webp": "portal-assets/pos-pedido.webp",
  "/portal-assets/pos-caja.webp": "portal-assets/pos-caja.webp",
  "/portal-assets/inter-latin-variable.woff2":
    "portal-assets/inter-latin-variable.woff2",
  "/portal-assets/simbolo.png": "portal-assets/simbolo.png",
  "/portal-assets/marca.png": "portal-assets/marca.png",
  "/registro/": "../../licensing-service/public/registro/index.html",
  "/descargas/": "../../licensing-service/public/descargas/index.html",
  "/recuperar/": "../../licensing-service/public/recuperar/index.html",
  "/public-assets/account.css":
    "../../licensing-service/public/public-assets/account.css",
  "/public-assets/account.js":
    "../../licensing-service/public/public-assets/account.js",
};
const types: Record<string, string> = {
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".png": "image/png",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
};
async function servePortal(page: Page) {
  const unexpected: string[] = [],
    loaded: string[] = [];
  await page.context().route("**/*", async (route) => {
    const request = route.request(),
      url = new URL(request.url()),
      file = files[url.pathname];
    if (url.origin === origin && request.method() === "GET") {
      if (url.pathname === "/public/api/config")
        return route.fulfill({
          json: { registrationEnabled: true, downloads: {} },
        });
      if (file) {
        loaded.push(url.pathname);
        return route.fulfill({
          contentType: types[extname(file)],
          body: await readFile(resolve("apps/gastronomy-portal/public", file)),
        });
      }
    }
    unexpected.push(request.method() + " " + request.url());
    return route.abort();
  });
  return { unexpected, loaded };
}

async function expectPortalIcon(page: Page) {
  await expect(page.locator('link[rel="icon"]')).toHaveAttribute(
    "href",
    "/portal-assets/simbolo.png?v=2",
  );
}

for (const width of [320, 375, 390, 1280]) {
  test(`portada, carta ilustrativa y ayuda sin registro (${width}px)`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width, height: 850 });
    const { unexpected, loaded } = await servePortal(page);
    const fits = async () =>
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width);
    await page.goto(origin);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "Una carta online. Menos vueltas.",
    );
    await expectPortalIcon(page);
    const symbol = page.locator('.brand img[src="/portal-assets/simbolo.png"]');
    const wordmark = page.locator('.brand img[src="/portal-assets/marca.png"]');
    await expect(symbol).toHaveCount(1);
    await expect(wordmark).toHaveCount(1);
    await expect(
      page.locator('.brand img[src$=".jpg"], .brand img[src$=".jpeg"]'),
    ).toHaveCount(0);
    for (const image of [symbol, wordmark]) {
      await expect
        .poll(() =>
          image.evaluate(
            (img: HTMLImageElement) => img.complete && img.naturalWidth > 0,
          ),
        )
        .toBe(true);
    }
    await expect
      .poll(() => page.evaluate(() => document.fonts.check("16px Inter")))
      .toBe(true);
    const alignment = await page.evaluate(() => {
      const mark = document
        .querySelector('.brand img[src="/portal-assets/simbolo.png"]')!
        .getBoundingClientRect();
      const logo = document
        .querySelector('.brand img[src="/portal-assets/marca.png"]')!
        .getBoundingClientRect();
      return {
        markRight: mark.right,
        logoLeft: logo.left,
        centers: Math.abs(
          (mark.top + mark.bottom) / 2 - (logo.top + logo.bottom) / 2,
        ),
      };
    });
    expect(alignment.markRight).toBeLessThanOrEqual(alignment.logoLeft);
    expect(alignment.centers).toBeLessThanOrEqual(2);
    await expect(
      page.getByRole("navigation", { name: "Navegación principal" }),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: "Delta Nube Gastronomía, inicio" }),
    ).toBeVisible();
    const captureImages = page.locator('img[src*="/portal-assets/pos-"]');
    for (let index = 0; index < (await captureImages.count()); index++) {
      const image = captureImages.nth(index);
      await image.scrollIntoViewIfNeeded();
      await expect
        .poll(() =>
          image.evaluate(
            (img: HTMLImageElement) => img.complete && img.naturalWidth > 0,
          ),
        )
        .toBe(true);
    }
    await page.evaluate(() => window.scrollTo(0, 0));
    await fits();
    if (width === 1280)
      await testInfo.attach("portada", {
        body: await page.screenshot(),
        contentType: "image/png",
      });
    await page.getByRole("link", { name: /Conocer la demo/ }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "La Esquina Verde",
    );
    await expectPortalIcon(page);
    await expect(page.getByText(/precios ilustrativos/i)).toBeVisible();
    await expect(page.locator("form, input, script")).toHaveCount(0);
    await fits();
    await page.getByRole("link", { name: "Ver ayuda operativa" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "Configurá y compartí tu página web.",
    );
    await expectPortalIcon(page);
    await expect(page.getByText("Descargar QR", { exact: true })).toBeVisible();
    await fits();
    await page
      .getByRole("link", { name: "Delta Nube Gastronomía, inicio" })
      .click();
    await page
      .getByRole("link", { name: "Ya uso el sistema: necesito ayuda" })
      .click();
    await expect(page).toHaveURL(origin + "/ayuda/");
    for (const photo of [
      "/portal-assets/pos-salon.webp",
      "/portal-assets/pos-pedido.webp",
      "/portal-assets/pos-caja.webp",
    ])
      expect(loaded).toContain(photo);
    expect(unexpected).toEqual([]);
  });
}

for (const width of [320, 390, 1280])
  test(`la portada conecta registro, descargas y recuperación sin red externa (${width}px)`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 850 });
    const { unexpected, loaded } = await servePortal(page);
    const fits = async () =>
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width);
    const assertPortalHeader = async (currentPath: string) => {
      await expectPortalIcon(page);
      const brand = page.locator("header .brand");
      await expect(brand).toHaveAttribute("href", "/");
      await expect(brand).not.toHaveAttribute("aria-current", "page");
      await expect(
        brand.locator('img[src="/portal-assets/simbolo.png"]'),
      ).toHaveCount(1);
      await expect(
        brand.locator('img[src="/portal-assets/marca.png"]'),
      ).toHaveCount(1);
      for (const logo of [
        brand.locator('img[src="/portal-assets/simbolo.png"]'),
        brand.locator('img[src="/portal-assets/marca.png"]'),
      ])
        await expect
          .poll(() =>
            logo.evaluate(
              (img: HTMLImageElement) => img.complete && img.naturalWidth > 0,
            ),
          )
          .toBe(true);
      await expect(
        page.getByRole("navigation", { name: "Navegación principal" }),
      ).toBeVisible();
      await expect(
        page.locator(`header a[href="${currentPath}"][aria-current="page"]`),
      ).toHaveCount(1);
    };

    await page.goto(origin);
    await expect(
      page.locator('header .brand[aria-current="page"]'),
    ).toBeVisible();
    await page.getByRole("link", { name: "Crear cuenta", exact: true }).click();
    await expect(
      page.getByRole("heading", { name: "Probá gratis 20 días" }),
    ).toBeVisible();
    await assertPortalHeader("/registro/");
    await fits();
    await page.getByRole("link", { name: "¿Olvidaste tu contraseña?" }).click();
    await expect(
      page.getByRole("heading", { name: "Restablecer contraseña" }),
    ).toBeVisible();
    await assertPortalHeader("/recuperar/");
    await fits();
    await page.getByRole("link", { name: "Crear cuenta" }).first().click();
    await expect(
      page.getByRole("heading", { name: "Probá gratis 20 días" }),
    ).toBeVisible();
    await page.getByRole("link", { name: "Descargar el programa" }).click();
    await expect(
      page.getByRole("heading", { name: "Descargá el programa." }),
    ).toBeVisible();
    await assertPortalHeader("/descargas/");
    await expect(
      page.getByRole("link", { name: "Solicitar asistencia oficial" }),
    ).toBeVisible();
    await fits();
    await page.getByRole("link", { name: "Recuperar contraseña" }).click();
    await expect(
      page.getByRole("heading", { name: "Restablecer contraseña" }),
    ).toBeVisible();
    await page.locator("header .brand").click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "Una carta online. Menos vueltas.",
    );
    await expect(
      page.locator('header .brand[aria-current="page"]'),
    ).toBeVisible();
    await fits();
    expect(loaded).toContain("/public-assets/account.css");
    expect(loaded).toContain("/public-assets/account.js");
    expect(loaded).toContain("/portal-assets/simbolo.png");
    expect(loaded).toContain("/portal-assets/marca.png");
    expect(unexpected).toEqual([]);
  });
