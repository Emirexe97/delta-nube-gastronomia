import { test, expect, type Route } from "@playwright/test";

const origin = "https://compositions.local.test";

async function openStorefront(
  page: import("@playwright/test").Page,
  products: unknown[],
) {
  const { renderTenantStorefront } =
    await import("../../apps/orders-service/dist/storefront-page.js");
  const html = renderTenantStorefront(
    {
      display_name: "La Comanda",
      tagline: "Pizza y algo más",
      accent: "#1f6f50",
      design_mode: "STANDARD",
      template_key: null,
    },
    true,
  );
  let submitted: any;
  await page.route("**/*", async (route: Route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname === "/")
      return route.fulfill({
        status: 200,
        contentType: "text/html; charset=utf-8",
        body: html,
      });
    if (url.pathname === "/api/catalog")
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          published: true,
          snapshot: {
            products,
            policy: {
              paused: false,
              pauseOffline: false,
              weeklyHours: [],
              upsells: [],
              delivery: null,
            },
          },
        }),
      });
    if (url.pathname === "/api/checkout" && request.method() === "POST") {
      submitted = JSON.parse(request.postData() || "{}");
      return route.fulfill({
        status: 201,
        contentType: "application/json",
        body: JSON.stringify({ order: { reference: "WEB-ABC" } }),
      });
    }
    return route.abort();
  });
  await page.goto(origin);
  await expect(page.getByRole("heading", { name: "La Comanda" })).toBeVisible();
  await expect(page.locator("#menu")).not.toContainText("Cargando carta");
  return () => submitted;
}

const product = (
  productRef: string,
  name: string,
  extra: Record<string, unknown> = {},
) => ({
  productRef,
  name,
  category: "Pizzas",
  takeawayPriceMinor: 600000,
  deliveryPriceMinor: 700000,
  ...extra,
});

test("mitad y mitad limita por grupo, calcula por canal y conserva su configuración", async ({
  page,
}) => {
  const products = [
    product("napo", "Napolitana", {
      half: { groupRef: "pizzas", pricing: "HALF_PLUS_HALF" },
      takeawayPriceMinor: 600000,
      deliveryPriceMinor: 700000,
    }),
    product("fugazza", "Fugazza", {
      half: { groupRef: "pizzas", pricing: "HALF_PLUS_HALF" },
      takeawayPriceMinor: 900001,
      deliveryPriceMinor: 1000000,
    }),
    product("empanada", "Empanada", {
      half: { groupRef: "empanadas", pricing: "MOST_EXPENSIVE" },
      takeawayPriceMinor: 200000,
      deliveryPriceMinor: 250000,
    }),
  ];
  const readSubmitted = await openStorefront(page, products);
  await page.getByRole("button", { name: "Agregar Napolitana" }).click();
  await expect(page.getByLabel("Segunda mitad")).toBeVisible();
  await expect(page.getByLabel("Segunda mitad").locator("option")).toHaveCount(
    2,
  );
  await page.getByLabel("Segunda mitad").selectOption("fugazza");
  await expect(page.locator(".composition-preview")).toContainText(
    "$ 7.500,01",
  );
  await page.getByRole("button", { name: "Agregar al pedido" }).click();
  await expect(page.locator("#cart")).toContainText("Napolitana / Fugazza");
  await page.getByRole("button", { name: /Continuar con mis datos/ }).click();
  await page.getByLabel("Nombre").fill("Cliente mitad");
  await page.getByLabel("Teléfono").fill("1122334455");
  await page.getByRole("button", { name: "Enviar solicitud" }).click();
  await expect(page.locator("#success")).toContainText("WEB-ABC");
  expect(readSubmitted().items).toEqual([
    expect.objectContaining({
      productRef: "napo",
      name: "Napolitana",
      secondHalfRef: "fugazza",
      unitPriceMinor: 750001,
    }),
  ]);
});

test("combo requiere elegir cada slot, cotiza el precio publicado y permite corregirlo", async ({
  page,
}) => {
  const products = [
    product("combo-pizza", "Combo para compartir", {
      comboSlots: [
        {
          id: "bebida",
          name: "Bebida",
          quantity: 2,
          productRefs: ["agua", "gaseosa"],
        },
        {
          id: "postre",
          name: "Postre",
          quantity: 1,
          productRefs: ["flan", "helado"],
        },
      ],
      takeawayPriceMinor: 1400000,
      deliveryPriceMinor: 1600000,
      availableQuantity: 3,
    }),
    product("agua", "Agua", { category: "Bebidas", availableQuantity: 6 }),
    product("gaseosa", "Gaseosa", {
      category: "Bebidas",
      availableQuantity: 6,
    }),
    product("flan", "Flan", { category: "Postres", availableQuantity: 3 }),
    product("helado", "Helado", { category: "Postres", availableQuantity: 3 }),
  ];
  const readSubmitted = await openStorefront(page, products);
  await page
    .getByRole("button", { name: "Agregar Combo para compartir" })
    .click();
  await expect(page.getByLabel("Bebida · 2 unidades")).toBeVisible();
  await page.getByRole("button", { name: "Agregar al pedido" }).click();
  await expect(page.getByRole("alert")).toContainText("Completá todas");
  await page.getByLabel("Bebida · 2 unidades").selectOption("gaseosa");
  await page.getByLabel("Postre").selectOption("flan");
  await expect(page.locator(".composition-preview")).toContainText(
    "$ 14.000,00",
  );
  await page.getByRole("button", { name: "Agregar al pedido" }).click();
  await expect(page.locator("#cart")).toContainText("2 × Bebida: Gaseosa");
  await page.getByRole("button", { name: /Cambiar opciones/ }).click();
  await page.getByLabel("Postre").selectOption("helado");
  await page.getByRole("button", { name: "Guardar cambios" }).click();
  await expect(page.locator("#cart")).toContainText("Postre: Helado");
  await page.getByRole("button", { name: /Continuar con mis datos/ }).click();
  await page.getByLabel("Nombre").fill("Cliente combo");
  await page.getByLabel("Teléfono").fill("1122334455");
  await page.getByRole("button", { name: "Enviar solicitud" }).click();
  await expect(page.locator("#success")).toContainText("WEB-ABC");
  expect(readSubmitted().items).toEqual([
    expect.objectContaining({
      productRef: "combo-pizza",
      name: "Combo para compartir",
      selections: [
        { slotId: "bebida", productId: "gaseosa" },
        { slotId: "postre", productId: "helado" },
      ],
      unitPriceMinor: 1400000,
    }),
  ]);
});

test("mitades con regla de precio mayor se recalculan al cambiar el canal", async ({
  page,
}) => {
  const products = [
    product("especial-a", "Especial A", {
      half: { groupRef: "especiales", pricing: "MOST_EXPENSIVE" },
      takeawayPriceMinor: 700000,
      deliveryPriceMinor: 800000,
    }),
    product("especial-b", "Especial B", {
      half: { groupRef: "especiales", pricing: "MOST_EXPENSIVE" },
      takeawayPriceMinor: 900000,
      deliveryPriceMinor: 1200000,
    }),
  ];
  await openStorefront(page, products);
  await page.getByLabel("¿Cómo lo recibís?").selectOption("DELIVERY");
  await page.getByRole("button", { name: "Agregar Especial A" }).click();
  await page.getByLabel("Segunda mitad").selectOption("especial-b");
  await expect(page.locator(".composition-preview")).toContainText(
    "$ 12.000,00",
  );
});

test("permite pedir una pizza entera y controla el stock compartido con las mitades", async ({
  page,
}) => {
  const half = { groupRef: "pizzas", pricing: "MOST_EXPENSIVE" };
  await page.setViewportSize({ width: 320, height: 720 });
  await openStorefront(page, [
    product("napo", "Napolitana", { half, availableQuantity: 1 }),
    product("muzza", "Muzzarella", { half, availableQuantity: 1 }),
  ]);
  await page.getByRole("button", { name: "Agregar Napolitana" }).click();
  await page.getByRole("button", { name: /Pedir entera: Napolitana/ }).click();
  await expect(page.locator(".cart-title")).toHaveText("Napolitana");
  await page.getByRole("button", { name: "Agregar Muzzarella" }).click();
  await expect(page.locator(".cart-title")).toHaveText([
    "Napolitana",
    "Muzzarella",
  ]);
  await expect(page.locator("#total")).toContainText("12.000");
});

test("aplica los topes de 99 configuraciones especiales y 100 productos simples", async ({
  page,
}) => {
  const products = [
    product("pizza-a", "Pizza A", {
      half: { groupRef: "pizzas", pricing: "HALF_PLUS_HALF" },
      availableQuantity: 200,
    }),
    product("pizza-b", "Pizza B", {
      half: { groupRef: "pizzas", pricing: "HALF_PLUS_HALF" },
      availableQuantity: 200,
    }),
    product("agua", "Agua", { category: "Bebidas", availableQuantity: 200 }),
  ];
  await openStorefront(page, products);
  await page.getByRole("button", { name: "Agregar Pizza A" }).click();
  await page.getByLabel("Segunda mitad").selectOption("pizza-b");
  await page.getByRole("button", { name: "Agregar al pedido" }).click();
  await page.evaluate(() => {
    for (let i = 0; i < 110; i++)
      document
        .querySelector<HTMLButtonElement>(
          'button[aria-label="Agregar una unidad de Pizza A"]',
        )
        ?.click();
  });
  await expect(page.locator(".quantity").first()).toContainText("99");
  await expect(
    page.locator('button[aria-label="Agregar una unidad de Pizza A"]'),
  ).toBeDisabled();
  await page.getByRole("button", { name: "Agregar Agua" }).click();
  await page.evaluate(() => {
    for (let i = 0; i < 110; i++)
      document
        .querySelector<HTMLButtonElement>(
          'button[aria-label="Agregar una unidad de Agua"]',
        )
        ?.click();
  });
  await expect(page.locator(".quantity").nth(1)).toContainText("100");
  await expect(
    page.locator('button[aria-label="Agregar una unidad de Agua"]'),
  ).toBeDisabled();
});
