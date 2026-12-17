import { test, expect, type Page, type Route } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

const origin = "https://storefront.local.test";
const photoPath = resolve(
  "apps/gastronomy-portal/public/portal-assets/mesa.webp",
);
const catalog = {
  products: [
    {
      productRef: "tagliatelle-ragu",
      name: "Tagliatelle al ragú",
      category: "Especiales",
      takeawayPriceMinor: 850000,
      deliveryPriceMinor: 990000,
    },
    {
      productRef: "noquis-casa",
      name: "Ñoquis de la casa",
      category: "Pastas",
      takeawayPriceMinor: 720000,
      deliveryPriceMinor: 840000,
    },
    {
      productRef: "ensalada-verde",
      name: "Ensalada verde",
      category: "Ensaladas",
      takeawayPriceMinor: 500000,
      deliveryPriceMinor: 600000,
    },
  ],
};
const nineCategoryCatalog = {
  products: [
    ...catalog.products,
    {
      productRef: "sopas",
      name: "Sopa del día",
      category: "Sopas",
      takeawayPriceMinor: 400000,
      deliveryPriceMinor: 450000,
    },
    {
      productRef: "postres",
      name: "Postre casero",
      category: "Postres",
      takeawayPriceMinor: 350000,
      deliveryPriceMinor: 390000,
    },
    {
      productRef: "bebidas",
      name: "Limonada",
      category: "Bebidas",
      takeawayPriceMinor: 250000,
      deliveryPriceMinor: 300000,
    },
    {
      productRef: "cafes",
      name: "Café de especialidad",
      category: "Cafetería",
      takeawayPriceMinor: 280000,
      deliveryPriceMinor: 320000,
    },
    {
      productRef: "sandwiches",
      name: "Sándwich de la casa",
      category: "Sándwiches",
      takeawayPriceMinor: 620000,
      deliveryPriceMinor: 700000,
    },
    {
      productRef: "brunch",
      name: "Brunch de temporada",
      category: "Brunch",
      takeawayPriceMinor: 900000,
      deliveryPriceMinor: 1000000,
    },
  ],
};

async function openCarta(
  page: Page,
  branding = true,
  fixture = catalog,
  displayName = branding ? "Bonis" : "Casa Oliva",
) {
  const { renderTenantStorefront } =
    await import("../../apps/orders-service/dist/storefront-page.js");
  const html = renderTenantStorefront(
    {
      display_name: displayName,
      tagline: "Hecho al momento, sin vueltas.",
      accent: "#1f6f50",
      design_mode: "STANDARD",
      template_key: null,
      has_banner: branding,
      has_logo: branding,
    },
    true,
  );
  const image = await readFile(photoPath);
  await page.route("**/*", async (route: Route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== origin || request.method() !== "GET")
      return route.abort();
    if (url.pathname === "/")
      return route.fulfill({
        status: 200,
        contentType: "text/html; charset=utf-8",
        body: html,
      });
    if (url.pathname === "/api/catalog")
      return route.fulfill({
        status: 200,
        contentType: "application/json; charset=utf-8",
        body: JSON.stringify({
          published: true,
          snapshot: fixture,
          productPhotos: [
            { productRef: "tagliatelle-ragu", version: "a".repeat(64) },
          ],
        }),
      });
    if (url.pathname === "/media/logo.jpg")
      return route.fulfill({
        status: 200,
        contentType: "image/svg+xml",
        body: `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256"><rect width="256" height="256" rx="128" fill="#1f6f50"/><text x="128" y="160" text-anchor="middle" font-family="Georgia" font-size="120" fill="white">B</text></svg>`,
      });
    if (
      url.pathname === "/media/banner.jpg" ||
      url.pathname.startsWith("/media/products/")
    )
      return route.fulfill({
        status: 200,
        contentType: "image/webp",
        body: image,
      });
    return route.abort();
  });
  await page.goto(origin);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(displayName);
  await expect(
    page.locator("#menu").getByText("Tagliatelle al ragú"),
  ).toBeVisible();
}

test.describe("carta pública editorial", () => {
  test("mantiene navegación y filtros en móvil estrecho (320px)", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 800 });
    await openCarta(page);
    const search = page.locator("#catalogSearch");
    await search.fill("pastas");
    await expect(
      page.locator("#menu").getByText("Ñoquis de la casa"),
    ).toBeVisible();
    await expect(
      page.locator("#menu").getByText("Tagliatelle al ragú"),
    ).toBeHidden();
    await page.getByRole("button", { name: "Limpiar" }).click();
    await expect(search).toBeFocused();
    await expect(page.getByRole("button", { name: "Todos" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });

  test("expone novena categoría y conserva filtros, búsqueda y foco al cambiar canal", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openCarta(page, true, nineCategoryCatalog);
    await expect(page.locator("#categoryJump")).toBeVisible();
    await page.locator("#categoryJump").selectOption("category-8");
    await expect(page.locator("#menu").getByText("Sopa del día")).toBeVisible();
    const search = page.locator("#catalogSearch");
    await search.fill("sopa");
    await expect(page.locator("#menu").getByText("Sopa del día")).toBeVisible();
    const channel = page.getByLabel("¿Cómo lo recibís?");
    await channel.focus();
    await channel.selectOption("DELIVERY");
    await expect(page.locator("#categoryJump")).toHaveValue("category-8");
    await expect(search).toHaveValue("sopa");
    await expect(channel).toBeFocused();
    await page.getByRole("button", { name: "Todos" }).click();
    await expect(page.locator("#categoryJump")).toHaveValue("");
    await expect(page.getByRole("button", { name: "Todos" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });

  for (const width of [320, 390]) {
    test(`no desborda el viewport móvil (${width}px)`, async ({ page }) => {
      await page.setViewportSize({ width, height: 844 });
      await openCarta(
        page,
        false,
        catalog,
        "Casa Oliva · Cocina de estación y pastas artesanales para compartir",
      );
      await expect
        .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
        .toBeLessThanOrEqual(width);
      const add = page.getByRole("button", {
        name: "Agregar Tagliatelle al ragú",
      });
      await add.scrollIntoViewIfNeeded();
      await expect(add).toBeInViewport({ ratio: 1 });
    });
  }

  test("el acceso móvil muestra cantidad y total y lleva al pedido", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openCarta(page, true, nineCategoryCatalog);
    const jump = page.locator("#cartJump");
    await expect(jump).toBeHidden();
    const add = page.getByRole("button", {
      name: "Agregar Tagliatelle al ragú",
    });
    await add.click();
    await add.click();
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    await expect(jump).toBeInViewport({ ratio: 1 });
    await expect(jump).toContainText("Ver mi pedido · 2");
    await expect(jump).toContainText("17.000");
    await jump.click();
    await expect(page.locator("#cartTitle")).toBeInViewport();
    await expect(page.locator("#cartTitle")).toBeFocused();
  });

  test("busca sin tildes, combina categoría, limpia y conserva carrito/precio", async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openCarta(page);
    const search = page.locator("#catalogSearch");
    await search.fill("noquis");
    await expect(page.getByText("Ñoquis de la casa")).toBeVisible();
    await expect(
      page.locator("#menu").getByText("Tagliatelle al ragú"),
    ).toBeHidden();
    await page.getByRole("button", { name: "Limpiar" }).click();
    await expect(search).toBeFocused();
    await page.getByRole("button", { name: "Especiales" }).click();
    await search.fill("ragu");
    await expect(
      page.locator("#menu").getByText("Tagliatelle al ragú"),
    ).toBeVisible();
    await expect(
      page.locator("#menu").getByText("Ñoquis de la casa"),
    ).toBeHidden();
    await page
      .getByRole("button", { name: "Agregar Tagliatelle al ragú" })
      .click();
    await expect(
      page.getByRole("heading", { name: "Tu pedido" }),
    ).toBeVisible();
    await expect(page.locator("#total")).toContainText("8.500");
    await page.getByLabel("¿Cómo lo recibís?").selectOption("DELIVERY");
    await page.getByRole("button", { name: /Continuar con mis datos/ }).click();
    await expect(page.getByLabel("Dirección de entrega")).toBeVisible();
    await page.getByRole("button", { name: /Volver al pedido/ }).click();
    await expect(page.locator("#total")).toContainText("9.900");
    await search.fill("zzzz-no-existe");
    await expect(
      page.getByText("No encontramos opciones con esos filtros."),
    ).toBeVisible();
    await expect(
      page.locator("#menu").getByText("Tagliatelle al ragú"),
    ).toBeHidden();
    await expect(page.locator(".cart-title")).toHaveText("Tagliatelle al ragú");
    await expect(page.locator("#total")).toContainText("9.900");
    await page.getByRole("button", { name: "Limpiar" }).click();
    await expect(search).toBeFocused();
    await expect(
      page.locator("#menu").getByText("Tagliatelle al ragú"),
    ).toBeVisible();
    await page.screenshot({
      path: testInfo.outputPath("carta-editorial-movil.png"),
      fullPage: true,
    });
  });

  test("el carrito ofrece sugerencias únicas y respeta stock y notas por producto", async ({ page }) => {
    const stocked = {
      products: catalog.products.map(product => ({ ...product, availableQuantity: product.productRef === "tagliatelle-ragu" ? 2 : product.productRef === "noquis-casa" ? 0 : 4 })),
      policy: { paused: false, weeklyHours: [], pauseOffline: false, upsells: [{ category: "Especiales", productRefs: ["ensalada-verde", "tagliatelle-ragu", "missing"] }], delivery: null },
    };
    await openCarta(page, true, stocked);
    await expect(page.getByRole("button", { name: "Agregar Ñoquis de la casa" })).toBeDisabled();
    await page.getByRole("button", { name: "Agregar Tagliatelle al ragú" }).click();
    const suggestion = page.locator("#suggestions").getByRole("button", { name: /Ensalada verde/ });
    await expect(suggestion).toBeVisible();
    await suggestion.click();
    await expect(page.locator(".cart-title")).toHaveCount(2);
    await expect(suggestion).toHaveCount(0);
    await page.getByRole("textbox", { name: "Nota para Tagliatelle al ragú" }).fill("Sin cebolla");
    await page.getByRole("button", { name: /Continuar con mis datos/ }).click();
    await page.getByRole("button", { name: /Volver al pedido/ }).click();
    await page.getByRole("button", { name: "Agregar Tagliatelle al ragú" }).click();
    await expect(page.locator(".quantity").first()).toContainText("2");
    await expect(page.getByRole("textbox", { name: "Nota para Tagliatelle al ragú" })).toHaveValue("Sin cebolla");
    await page.getByRole("button", { name: "Agregar Tagliatelle al ragú" }).click();
    await expect(page.locator(".quantity").first()).toContainText("2");
  });

  test("un corte al enviar conserva la selección y reabre sin aceptar precios idénticos", async ({page}, info) => {
    await openCarta(page);
    let open = false;
    let sent = 0;
    await page.route("**/api/catalog", route => route.fulfill({
      json: {
        published: true, accepting: open, reason: open ? "" : "Volvemos a abrir hoy a las 19:00 (hora argentina).",
        snapshot: { ...catalog, policy: {
          paused: false, pauseOffline: false, upsells: [], delivery: null,
          weeklyHours: [{day:5,open:"12:00",close:"15:00"},{day:5,open:"19:00",close:"02:00"}],
          dateExceptions: [{date:"2026-12-25", hours:[]}],
        } },
      },
    }));
    await page.route("**/api/checkout", route => {
      sent++;
      return route.fulfill({status:409, json:{error:"catalog_changed"}});
    });
    await page.getByRole("button", { name: "Agregar Tagliatelle al ragú" }).click();
    await page.getByRole("textbox", {name:"Nota para Tagliatelle al ragú"}).fill("Sin cebolla");
    await page.locator("#continueCheckout").click();
    await page.locator("#customerName").fill("Cliente de prueba");
    await page.locator("#customerPhone").fill("1112345678");
    const send = page.locator("#submit");
    await send.click();
    const notice = page.locator("#catalogNotice");
    await expect(notice).toContainText("19:00");
    await expect(notice).not.toContainText("Aceptar nuevos precios");
    await expect(send).toBeDisabled();
    await notice.screenshot({path:info.outputPath("corte-tienda.png")});
    open = true;
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(notice).toBeHidden();
    await expect(send).toBeEnabled();
    await expect(page.locator("#customerName")).toHaveValue("Cliente de prueba");
    await expect(page.locator('#cart input[aria-label="Nota para Tagliatelle al ragú"]')).toHaveValue("Sin cebolla");
    expect(sent).toBe(1);
  });

  test("revalida la carta sin descargarla otra vez y aplica una pausa posterior", async ({page}) => {
    await openCarta(page);
    const requests: (string | undefined)[] = [];
    const tag = 'W/"menu-piloto-v1"';
    await page.route("**/api/catalog", async route => {
      const previous = route.request().headers()["if-none-match"];
      requests.push(previous);
      if (requests.length === 2 && previous === tag)
        return route.fulfill({status:304, headers:{etag:tag, "cache-control":"no-store"}});
      const paused = requests.length >= 3;
      return route.fulfill({
        headers: {etag:paused ? 'W/"menu-piloto-v2"' : tag, "cache-control":"no-store"},
        json: {published:true, snapshot:catalog, accepting:!paused, reason:paused?"Pausa de prueba":""},
      });
    });
    const refresh = async () => {
      const response = page.waitForResponse("**/api/catalog");
      await page.evaluate(() => window.dispatchEvent(new Event("focus")));
      const result = await response;
      // A 304 has no body and Chromium may not signal a body completion.
      if (result.status() !== 304) await result.finished();
      return result.status();
    };
    expect(await refresh()).toBe(200);
    const add = page.getByRole("button", {name:"Agregar Tagliatelle al ragú"});
    await add.click();
    expect(await refresh()).toBe(304);
    await expect(page.locator("#continueCheckout")).toBeEnabled();
    expect(await refresh()).toBe(200);
    await expect(page.locator("#catalogNotice")).toContainText("Pausa de prueba");
    await expect(page.locator("#continueCheckout")).toBeDisabled();
    await expect(page.locator(".cart-title")).toHaveText("Tagliatelle al ragú");
    expect(requests).toEqual([undefined,tag,tag]);
  });

  test("actualiza pausa, disponibilidad y precios con el carrito abierto sin perder las notas", async ({ page }) => {
    const fixture = structuredClone(catalog);
    await openCarta(page, true, fixture);
    await page.getByRole("button", { name: "Agregar Tagliatelle al ragú" }).click();
    const note = page.getByLabel("Nota para Tagliatelle al ragú");
    await note.fill("Sin sal");
    const advance = page.locator("#continueCheckout");
    const notice = page.locator("#catalogNotice");
    const refresh = async () => {
      const response = page.waitForResponse("**/api/catalog");
      await page.evaluate(() => window.dispatchEvent(new Event("focus")));
      await (await response).finished();
    };
    await refresh();
    await expect(note).toBeFocused();
    Object.assign(fixture, { policy: { paused: true, pauseOffline: false, weeklyHours: [], delivery: null, upsells: [] } });
    await refresh();
    await expect(advance).toBeDisabled();
    await expect(notice).toContainText("Pedidos pausados");
    Object.assign(fixture, { policy: undefined });
    await refresh();
    await expect(advance).toBeEnabled();
    fixture.products[0]!.takeawayPriceMinor = 900000;
    await refresh();
    await expect(notice).toContainText("La carta cambió");
    await expect(advance).toBeDisabled();
    await notice.getByRole("button", {name: /Aceptar nuevos precios/}).click();
    await expect(page.locator("#total")).toContainText("9.000");
    await expect(note).toHaveValue("Sin sal");
    fixture.products.shift();
    await refresh();
    await notice.getByRole("button", {name: /Aceptar nuevos precios/}).click();
    await expect(page.locator("#cart")).toContainText("Todavía no agregaste productos");
    await expect(advance).toBeDisabled();
  });

  test("cotiza al mover el mapa y muestra el importe que confirmó la caja", async ({ page }) => {
    const originPoint = { latitude: -34.6037, longitude: -58.3816 };
    const fixture = {
      ...catalog,
      policy: { paused: false, pauseOffline: false, weeklyHours: [], upsells: [],
        delivery: { ...originPoint, radiusMeters: 5000, includedMeters: 1000, perKmMinor: 50000,
          baseFeeMinor: 150000, minimumMinor: 200000, freeFromMinor: null } },
    };
    const trackingToken = "10000000-2000-4000-8000-000000000000";
    await page.setViewportSize({width: 390, height: 844});
    await openCarta(page, true, fixture);
    let received: any;
    await page.route("**/api/checkout", async route => {
      received = route.request().postDataJSON();
      await route.fulfill({ json: { order: { reference: "DNG123" }, trackingToken } });
    });
    await page.route("**/api/order-status", async route => {
      expect(route.request().headers()["x-order-tracking"]).toBe(trackingToken);
      await route.fulfill({ json: { status: "CONFIRMED", totalMinor: 1140000 } });
    });
    await page.getByLabel("¿Cómo lo recibís?").selectOption("DELIVERY");
    await page.getByRole("button", { name: "Agregar Tagliatelle al ragú" }).click();
    await page.getByRole("button", { name: /Continuar con mis datos/ }).click();
    await page.locator("#customerName").fill("Cliente ficticio");
    await page.locator("#customerPhone").fill("1112345678");
    await page.getByLabel("Dirección de entrega").fill("Domicilio ficticio 123");
    const send = page.locator("#submit");
    await expect(send).toBeDisabled();
    await page.getByRole("button", { name: "Elegir en mapa" }).click();
    await page.getByRole("button", { name: "Elegir centro" }).click();
    await expect(page.locator("#checkoutTotal")).toContainText("11.400");
    const viewport = page.locator('[aria-label^="Mapa de entrega"]');
    await viewport.press("ArrowDown");
    await expect(send).toBeDisabled();
    await viewport.press("Enter");
    await expect(send).toBeEnabled();
    await page.getByText("Ingresar coordenadas").click();
    const coords = page.getByLabel("Latitud y longitud del punto de entrega");
    await coords.fill("0, 0");
    await expect(page.getByText(/Fuera del radio de/)).toBeVisible();
    await expect(send).toBeDisabled();
    await coords.fill("-34.615, -58.3816");
    await expect(page.locator("#checkoutTotal")).toContainText("11.900");
    await coords.fill("");
    await page.getByRole("button", { name: "Elegir centro" }).click();
    await send.click();
    await expect(page.locator("#success")).toContainText("Pedido confirmado por el local");
    await expect(page.locator("#success")).toContainText("11.400");
    expect(received.fulfillment.location).toEqual(originPoint);
    expect(received.deliveryFeeMinor).toBe(150000);
  });

  test("renderiza portada con banner/logo y carta de texto sin branding", async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openCarta(page, true);
    await expect(page.locator('img[src="/media/banner.jpg"]')).toHaveCount(1);
    await expect(page.locator('img[src="/media/logo.jpg"]')).toHaveCount(1);
    await page.screenshot({
      path: testInfo.outputPath("carta-editorial-escritorio.png"),
      fullPage: true,
    });

    await page.unroute("**/*");
    await openCarta(
      page,
      false,
      catalog,
      "Casa Oliva · Cocina de estación y pastas artesanales para compartir",
    );
    await expect(page.locator('img[src="/media/banner.jpg"]')).toHaveCount(0);
    await expect(page.locator('img[src="/media/logo.jpg"]')).toHaveCount(0);
    await expect(page.locator(".dn-product--text-only")).toHaveCount(2);
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
      .toBeLessThanOrEqual(1440);
    const add = page.getByRole("button", {
      name: "Agregar Tagliatelle al ragú",
    });
    const box = await add.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.x + box!.width).toBeLessThanOrEqual(1440);
  });
});
