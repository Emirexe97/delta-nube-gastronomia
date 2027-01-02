import { chromium, test, expect, type Browser, type Page } from "@playwright/test";
import { createServer, type Server } from "node:http";
import { basename, dirname, extname, join, resolve, sep } from "node:path";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { execFileSync } from "node:child_process";

let buildRoot = "";
let temporaryBuildRoot = "";
const types: Record<string, string> = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2" };
let server: Server;
let origin = "";
let failDemoApi = false;
let browser: Browser;
let page: Page;

async function cleanupBuild() {
  if (!temporaryBuildRoot) return;
  const safeRoot = resolve(temporaryBuildRoot);
  if (dirname(safeRoot) !== resolve(tmpdir()) || !basename(safeRoot).startsWith("gastronomy-demo-renderer-")) {
    throw new Error("Refusing to remove an unowned demo renderer build directory");
  }
  await rm(safeRoot, { recursive: true, force: true });
  temporaryBuildRoot = "";
}

test.beforeAll(async () => {
  temporaryBuildRoot = await mkdtemp(join(tmpdir(), "gastronomy-demo-renderer-"));
  buildRoot = join(temporaryBuildRoot, "site");
  const webRoot = resolve("apps/gastronomy-web");
  const viteBin = resolve(webRoot, "node_modules/vite/bin/vite.js");
  try {
    execFileSync(process.execPath, [viteBin, "build", "--mode", "demo", "--outDir", buildRoot], {
      cwd: webRoot,
      stdio: "ignore",
      timeout: 180_000,
    });
  } catch (error) {
    await cleanupBuild();
    throw error;
  }
});

test.afterAll(async () => cleanupBuild());

test.beforeEach(async () => {
  failDemoApi = false;
  const chromePath = process.env.CHROME_PATH ?? "C:/Program Files/Google/Chrome/Application/chrome.exe";
  browser = await chromium.launch({ headless: true, ...(existsSync(chromePath) ? { executablePath: chromePath } : {}) });
  page = await browser.newPage();
  server = createServer(async (request, response) => {
    const pathname = decodeURIComponent(new URL(request.url ?? "/", "http://127.0.0.1").pathname);
    if (failDemoApi && /demo-api-.*\.js$/.test(pathname)) {
      response.writeHead(503).end("simulated demo chunk failure");
      return;
    }
    const file = resolve(buildRoot, pathname === "/" ? "index.html" : pathname.replace(/^\/+/, ""));
    if (file !== buildRoot && !file.startsWith(buildRoot + sep)) {
      response.writeHead(400).end();
      return;
    }
    try {
      if (!(await stat(file)).isFile()) throw new Error("missing file");
      response.writeHead(200, { "content-type": types[extname(file)] ?? "application/octet-stream", "cache-control": "no-store" });
      response.end(await readFile(file));
    } catch { response.writeHead(404).end("not found"); }
  });
  await new Promise<void>(resolveListen => server.listen(0, "127.0.0.1", resolveListen));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Demo server failed to bind");
  origin = `http://127.0.0.1:${address.port}`;
});

test.afterEach(async () => {
  try { await browser?.close(); } finally {
    if (server?.listening) await new Promise<void>((resolveClose, reject) => server.close(error => error ? reject(error) : resolveClose()));
  }
});

async function openDemoSection(name: string, width = 1100, height = 680) {
  await page.setViewportSize({ width, height });
  await page.goto(origin);
  await expect(page.getByRole("heading", { level: 1, name: "Resumen" })).toBeVisible();
  const skip = page.getByRole("button", { name: "Omitir por ahora", exact: true });
  if (await skip.isVisible()) await skip.click();
  await page.getByRole("link", { name, exact: true }).click();
}

test("las ayudas secundarias no ocupan espacio ni sustituyen datos de operación", async () => {
  await openDemoSection("Pedidos", 1024, 600);
  const help = page.getByRole("button", { name: "Cómo se ordena la cola" });
  const tip = page.getByRole("tooltip").filter({ hasText: "no se marcan como atrasados" });
  await expect(tip).toBeHidden();
  await help.hover();
  await expect(tip).toContainText("no se marcan como atrasados");
  await expect(tip).toBeInViewport({ ratio: 1 });
  await page.keyboard.press("Escape");
  await expect(tip).toBeHidden();

  await page.getByRole("link", { name: "Resumen", exact: true }).click();
  await page.getByRole("tab", { name: "Ventas", exact: true }).click();
  const hours = page.getByRole("button", { name: "Ayuda: Ritmo de ventas" });
  const hourTip = page.getByRole("tooltip").filter({ hasText: "creación del pedido" });
  await hours.focus();
  await expect(hourTip).toBeVisible();
  await hours.press("Escape");
  await expect(hourTip).toBeHidden();
  await expect(hours).toBeFocused();

  await page.getByRole("link", { name: "Productos", exact: true }).click();
  await page.getByRole("tab", { name: "Ingredientes", exact: true }).click();
  await page.getByRole("button", { name: "Cómo se calcula el costo" }).click();
  const costTip = page.getByRole("tooltip").filter({ hasText: "costo proporcional" });
  await expect(costTip).toBeVisible();
  await page.getByRole("link", { name: "Configuración", exact: true }).click();
  await expect(costTip).toBeHidden();
  await expect(page.getByLabel("Cajas simultáneas")).toHaveCount(0);
  await expect(page.getByText("Los pagos al repartidor se descuentan de caja.")).toBeVisible();
  await page.getByRole("tab", { name: "Copias de seguridad" }).click();
  await expect(page.getByText(/Cerrá la caja para restaurar/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Restaurar copia", exact: true })).toBeDisabled();
  await expect(page.getByTestId("auto-backup-daily")).toHaveCount(0);
});

test("las ayudas se pueden tocar y la demo no muestra datos internos de licencia", async () => {
  await page.close();
  page = await browser.newPage({ hasTouch: true });
  await openDemoSection("Configuración");
  const help = page.getByRole("button", { name: "Ayuda de configuración" });
  await help.tap();
  const tip = page.getByRole("tooltip").filter({ hasText: "Ocultar un módulo no elimina sus datos." });
  await expect(tip).toBeVisible();
  await help.tap();
  await expect(tip).toBeHidden();
  await page.getByRole("tab", { name: "Licencia", exact: true }).tap();
  await expect(page.getByText("La demostración no requiere licencia.")).toBeVisible();
  await expect(page.locator("#settings-license")).not.toContainText(/Modo de desarrollo|demo-local|Vigencia abonada/);
});

test("cierre bloqueado: se ven el motivo y los accesos antes del conteo", async () => {
  await openDemoSection("Caja", 1024, 600);
  for (const name of ["Auditar turno", "Registrar movimiento", "Conciliar y cerrar caja"]) {
    await expect(page.getByRole("button", { name, exact: true })).toBeInViewport({ ratio: 1 });
  }
  await page.getByRole("button", { name: "Conciliar y cerrar caja" }).click();
  const dialog = page.getByRole("dialog", { name: "Conciliar y cerrar caja" });
  const reason = dialog.getByText("No se puede cerrar la caja: hay 2 pedidos abiertos.");
  await expect(reason).toBeInViewport({ ratio: 1 });
  await expect(dialog.getByText("Hay 1 rendición pendiente en este turno")).toBeInViewport({ ratio: 1 });
  await expect(dialog.getByLabel("Total contado en caja")).not.toBeFocused();
  await expect(dialog.getByRole("button", { name: "Revisar cierre" })).toBeDisabled();
  await expect(dialog.getByRole("button", { name: "Ir a Pedidos" })).toBeInViewport({ ratio: 1 });
});

test("Salón: entrar al pedido y cobrar no requiere desplazar la pantalla", async () => {
  await openDemoSection("Salón", 1024, 600);
  const open = page.getByRole("button", { name: "Abrir pedido desde el detalle de la mesa 2", exact: true });
  for (const [width, height] of [[1024, 600], [1366, 768]] as const) {
    await page.setViewportSize({ width, height });
    await expect(open).toBeInViewport({ ratio: 1 });
    await expect(page.getByText("Total de la mesa", { exact: true })).toBeInViewport({ ratio: 1 });
  }
  await page.setViewportSize({ width: 1024, height: 600 });
  await open.click();
  const dialog = page.getByRole("dialog", { name: /Pedido #\d+ · Salón/ });
  await expect(dialog.getByRole("region", { name: "Comensales del pedido" })).toBeInViewport({ ratio: 1 });
  for (const name of [/^Comanda/, /^Cuenta$/, /^Cobrar/, /^Marcar listo/]) {
    await expect(dialog.getByRole("button", { name })).toBeInViewport({ ratio: 1 });
  }
});

test("el alta mantiene las acciones visibles entre envío y retiro", async () => {
  await openDemoSection("Pedidos", 1366, 768);
  await page.getByRole("button", { name: /F4 Envío/ }).click();
  await page.getByRole("button", { name: "Agregar cliente", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Nuevo envío", exact: true });
  const shortcut = dialog.getByRole("button", { name: "Guardar y cargar productos" });
  await expect(dialog).toBeVisible();
  await expect(shortcut).toBeInViewport({ ratio: 1 });
  await page.setViewportSize({ width: 1100, height: 680 });
  await expect(shortcut).toBeInViewport({ ratio: 1 });
  await dialog.getByRole("group", { name: "Modalidad del pedido" }).getByRole("button", { name: "Retiro" }).click();
  await expect(page.getByRole("dialog", { name: "Nuevo pedido para retirar" })).toBeVisible();
  await expect(shortcut).toBeInViewport({ ratio: 1 });
  await shortcut.click();
  const draft = page.getByRole("dialog", { name: /Pedido #\d+ · Para retirar/ });
  await expect(draft).toBeVisible();
  await page.setViewportSize({ width: 1024, height: 600 });
  await draft.locator(".oe-product").filter({ hasText: "Flan casero" }).getByRole("button").first().click();
  await expect(draft.getByText("1 ítem · Guardado")).toBeVisible();
  for (const name of [/^Cliente y envío$/, /^Confirmar pedido$/, /^Confirmar e imprimir/]) {
    await expect(draft.getByRole("button", { name })).toBeInViewport({ ratio: 1 });
  }
  await expect(draft.getByRole("button", { name: /^Cobrar/ })).toHaveCount(0);
  await expect(draft.getByRole("button", { name: /^Confirmar e imprimir/ })).toBeDisabled();
  await expect(draft.getByText("Ingresá el nombre del cliente.")).toBeInViewport({ ratio: 1 });
});

test("Salón: los datos y las acciones de la mesa caben sin desplazamiento horizontal", async () => {
  await openDemoSection("Salón", 1024, 600);
  await page.getByLabel("Lista de servicio", { exact: true }).click();
  const table = page.getByRole("table", { name: "Mesas en lista" });
  const action = table.getByRole("button", { name: /Marcar servido pedido/ });
  for (const [width, height] of [[1024, 600], [1100, 680], [1366, 768]] as const) {
    await page.setViewportSize({ width, height });
    await expect(action).toBeInViewport({ ratio: 1 });
    await expect(table.getByRole("cell", { name: "Mesa 2", exact: true })).toBeInViewport({ ratio: 1 });
    expect(await table.evaluate((el) => el.parentElement!.scrollWidth - el.parentElement!.clientWidth)).toBe(0);
    expect(await table.locator("tbody td").evaluateAll((cells) =>
      cells.filter((cell) => cell.scrollWidth > cell.clientWidth + 1).map((cell) => cell.textContent),
    )).toEqual([]);
  }
});

test("Repartidores: seleccionar, ver el importe y liquidar quedan juntos antes del resumen del equipo", async () => {
  await openDemoSection("Repartidores", 1024, 600);
  const actions = page.getByRole("group", { name: "Liquidación de movimientos" });
  const settle = actions.getByRole("button", { name: /^Liquidar/ });
  const check = page.getByRole("checkbox", { name: /Seleccionar movimiento del pedido/ }).first();
  const toggle = actions.getByRole("button", { name: /Seleccionar .*pendiente|Quitar selección/ });
  await expect(settle).toBeDisabled();
  for (const [width, height] of [[1024, 600], [1100, 680], [1366, 768]] as const) {
    await page.setViewportSize({ width, height });
    await expect(check).toBeInViewport({ ratio: 1 });
    await expect(toggle).toBeInViewport({ ratio: 1 });
    await expect(settle).toBeInViewport({ ratio: 1 });
    const selection = (await toggle.boundingBox())!;
    const action = (await settle.boundingBox())!;
    expect(Math.abs(action.y - selection.y)).toBeLessThan(2);
    expect(Math.abs(action.x - selection.x - selection.width)).toBeLessThanOrEqual(12);
    expect(await page.locator(".rep-ledger-scroll").evaluate(el => el.scrollWidth - el.clientWidth)).toBe(0);
  }
  await page.setViewportSize({ width: 1024, height: 600 });
  await check.check();
  await expect(actions.getByRole("status")).toContainText(/1 seleccionado.*El negocio recibe.*21\.000/);
  await expect(settle).toBeEnabled();
  await settle.click();
  const review = page.getByRole("dialog", { name: "Revisar pago o rendición" });
  await expect(review.getByLabel("PIN de autorización", { exact: true })).toBeInViewport({ ratio: 1 });
  await expect(review.locator(".op-metric").first()).toBeInViewport({ ratio: 1 });
  await expect(review.getByRole("button", { name: "Revisar liquidación" })).toBeInViewport({ ratio: 1 });
  await review.getByRole("button", { name: "Volver", exact: true }).click();
  await expect(check).toBeChecked();
  await toggle.click();
  await expect(check).not.toBeChecked();
});

test("Categorías: se ven las cantidades y las acciones en pantalla compacta", async () => {
  await openDemoSection("Productos", 1024, 600);
  await page.getByRole("tab", { name: "Categorías", exact: true }).click();
  const main = page.getByRole("main");
  await expect(main.getByRole("button", { name: "Nueva categoría" })).toBeInViewport({ ratio: 1 });
  await expect(main.getByRole("cell", { name: /^\d+ de \d+$/ }).first()).toBeInViewport({ ratio: 1 });
  await expect(main.getByRole("button", { name: /^Eliminar categoría / }).first()).toBeInViewport({ ratio: 1 });
  expect(await main.evaluate(el => el.scrollWidth - el.clientWidth)).toBe(0);
});

test("Productos: filtros compactos y precio derivado sin error prematuro", async () => {
  await openDemoSection("Productos");
  const filters = page.locator(".catalog-filters select");
  await expect(filters).toHaveCount(4);
  await expect(page.locator(".catalog-list tr[data-product-id]").first()).toBeInViewport();
  expect(await filters.evaluateAll((nodes) =>
    nodes.map((node) => (node as HTMLSelectElement).selectedOptions[0]?.text),
  )).toEqual(["Todas", "Todos", "Todos", "Todo"]);
  await page.getByRole("button", { name: "Nuevo producto", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Nuevo producto" });
  const derived = dialog.locator(".product-pricing-derived");
  await expect(derived).toContainText("—");
  await expect(derived).not.toContainText("Ingresá un precio válido");
  const price = dialog.getByLabel("Precio Principal", { exact: true });
  await price.fill("abc");
  await expect(derived).toContainText("Ingresá un precio válido");
  await price.fill("1500");
  await expect(derived).toContainText("1.500");
});

test("Configuración: Mozo informa la limitación de la demo y los perfiles usan el ancho disponible", async () => {
  await openDemoSection("Configuración");
  await page.getByRole("tab", { name: "Modo Mozo", exact: true }).click();
  await expect(page.getByText(/En la demostración podés elegir un mozo/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Vincular teléfono", exact: true })).toBeDisabled();
  await page.getByRole("tab", { name: "Impresión", exact: true }).click();
  const kitchen = page.getByRole("region", { name: "Comanda de cocina" });
  const bill = page.getByRole("region", { name: "Cuenta del cliente" });
  await expect(kitchen).toBeVisible();
  await expect(bill).toBeVisible();
  expect((await bill.boundingBox())!.y).toBeGreaterThan((await kitchen.boundingBox())!.y);
  await page.setViewportSize({ width: 1366, height: 768 });
  await expect.poll(async () => Math.abs((await bill.boundingBox())!.y - (await kitchen.boundingBox())!.y)).toBeLessThan(2);
  for (const profile of [kitchen, bill]) {
    const printer = profile.getByRole("combobox", { name: /^Impresora/ });
    const mode = profile.getByRole("combobox", { name: /^Modo/ });
    expect((await printer.boundingBox())!.width).toBeGreaterThan(340);
    expect((await mode.boundingBox())!.width).toBeGreaterThan(165);
  }
  await bill.getByLabel("Copias").scrollIntoViewIfNeeded();
  await expect.poll(() => page.locator(".cfg-head").evaluate((head) => {
    const topBar = head.closest("main")!.querySelector("header")!;
    return Math.abs(head.getBoundingClientRect().top - topBar.getBoundingClientRect().bottom);
  })).toBeLessThan(1);
});

test("cobro compacto conserva la referencia, muestra el vuelto y deja revisar el pedido con impresión pendiente", async () => {
  await openDemoSection("Pedidos", 1024, 600);
  for (const name of [/F3 Para retirar/, /F4 Envío/, /^Abrir pedido$/]) {
    await expect(page.getByRole("button", { name })).toBeInViewport({ ratio: 1 });
  }
  await page.getByRole("button", { name: /Abrir pedido/ }).click();
  await expect(page.getByRole("button", { name: /^Cobrar/ })).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole("button", { name: "Entregar", exact: true })).toBeInViewport({ ratio: 1 });
  await page.getByRole("button", { name: /^Cobrar/ }).click();
  const payment = page.getByRole("dialog", { name: "Cobrar pedido" });
  const method = payment.getByRole("button", { name: "Usar Transferencia" });
  const transfer = payment.getByLabel("Transferencia", { exact: true });
  const cash = payment.getByLabel("Efectivo", { exact: true });
  const reference = payment.getByLabel("Referencia / comprobante");
  const submit = payment.getByRole("button", { name: "Confirmar cobro" });
  await expect(payment.getByRole("button", { name: "Pago mixto" })).toBeInViewport({ ratio: 1 });
  await expect(submit).toBeInViewport({ ratio: 1 });
  await method.click();
  await transfer.fill("10000");
  await reference.fill("OP-123");
  await method.click();
  await expect(transfer).toHaveValue("10000");
  await expect(reference).toHaveValue("OP-123");
  await payment.getByRole("button", { name: "Pago mixto" }).click();
  await expect(transfer).toHaveValue("10000");
  await expect(reference).toHaveValue("OP-123");
  await expect(cash).toHaveValue("");
  await expect(submit).toBeDisabled();
  await cash.fill("22100");
  const summary = payment.locator(".pay-actions .pay-allocation");
  await expect(summary).toHaveText(/Vuelto a entregar.*10\.000.*Efectivo/);
  await expect(summary).toBeInViewport({ ratio: 1 });
  await expect(submit).toBeInViewport({ ratio: 1 });
  await submit.click();
  await expect(payment).toBeHidden();
  await expect(page.locator(".oe-balance")).toHaveText(/Pagado.*22\.100.*Vuelto.*10\.000.*Efectivo.*Saldo.*0/);
  await expect(page.locator(".oe-ticket")).toContainText("Comanda pendiente");
  const list = page.locator(".order-editor-items");
  expect(await list.evaluate((el) => el.clientHeight)).toBeGreaterThanOrEqual(110);
  await list.locator("article").last().scrollIntoViewIfNeeded();
  await expect(list.getByText("Empanada de jamón y queso", { exact: true })).toBeInViewport();
});

test("una tarjeta que aparece bajo el puntero no se agrega con el segundo Enter", async () => {
  await page.goto(origin);
  await expect(page.getByRole("heading", { level: 1, name: "Resumen" })).toBeVisible();
  const skip = page.getByRole("button", { name: "Omitir por ahora", exact: true });
  if (await skip.isVisible()) await skip.click();
  await page.getByRole("link", { name: "Pedidos", exact: true }).click();
  await page.getByRole("button", { name: /Abrir pedido/ }).click();
  const search = page.getByPlaceholder(/Código, nombre, categoría/);
  const items = page.locator(".order-editor-items");
  await search.fill("flan");
  await page.locator(".oe-product").filter({ hasText: "Flan casero" }).hover();
  await search.press("Enter");
  await expect(items).toContainText("Flan casero");
  await expect(search).toHaveValue("");
  await expect(page.locator(".oe-product").first()).toContainText("Muzzarella grande");
  await search.press("Enter");
  await search.fill("flan");
  await search.press("Enter");
  await expect(items.getByLabel("Cantidad de Flan casero")).toHaveValue("2");
  await expect(items).not.toContainText("Muzzarella grande");
  await search.press("ArrowDown");
  await search.press("Enter");
  await expect(items.getByLabel("Cantidad de Muzzarella grande")).toHaveValue("1");
});

test("demo API loads lazily and visible reset restores initial data after reload", async () => {
  const requests: string[] = [];
  page.on("request", request => requests.push(new URL(request.url()).pathname));
  await page.goto(origin);
  await expect(page.getByRole("heading", { level: 1, name: "Resumen" })).toBeVisible();
  expect(requests.some(path => /demo-api-.*\.js$/.test(path))).toBe(true);

  // First-run tutorial is a legitimate onboarding modal that blocks the header.
  // Persisting its documented skip keeps this reset test focused on demo data.
  const tutorial = page.getByRole("dialog", { name: "Primeros pasos en Delta Nube" });
  if (await tutorial.isVisible()) {
    await tutorial.getByRole("button", { name: "Omitir por ahora", exact: true }).click();
    await expect(tutorial).toHaveCount(0);
  }

  await page.evaluate(async () => {
    await window.gastronomy.createCustomer({ name: "Temporal reset demo", phone: "+5491100001234" });
  });
  expect(await page.evaluate(async () => (await window.gastronomy.searchCustomers("Temporal reset demo")).some(customer => customer.name === "Temporal reset demo"))).toBe(true);
  await page.getByRole("button", { name: /Modo demostración.*Restablecer/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Resumen" })).toBeVisible();
  await page.waitForFunction(async () => (await window.gastronomy.searchCustomers("Temporal reset demo")).length === 0);
});

test("demo API chunk failure renders retryable startup guidance instead of a blank window", async () => {
  failDemoApi = true;
  await page.goto(origin);
  await expect(page.getByRole("alert")).toContainText("No se pudo iniciar Gastronomía");
  await expect(page.getByRole("button", { name: "Reintentar" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 1, name: "Resumen" })).toHaveCount(0);
  failDemoApi = false;
  await page.getByRole("button", { name: "Reintentar" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Resumen" })).toBeVisible();
  await expect.poll(() => page.evaluate(async () => (await window.gastronomy.bootstrap()).currentUser.fullName)).not.toBe("");
});

test("la marca abre el portal en otra pestaña sin reemplazar la demo", async () => {
  const portal = "https://gastronomia.deltanubeweb.com/";
  await page.context().route(portal, (route) => route.fulfill({ body: "Portal de Gastronomía" }));
  await page.goto(origin);
  await expect(page.getByRole("heading", { level: 1, name: "Resumen" })).toBeVisible();
  const tutorial = page.getByRole("dialog", { name: "Primeros pasos en Delta Nube" });
  if (await tutorial.isVisible()) {
    await tutorial.getByRole("button", { name: "Omitir por ahora", exact: true }).click();
  }
  const posUrl = page.url();
  const [newTab] = await Promise.all([
    page.context().waitForEvent("page"),
    page.getByRole("link", { name: "Delta Nube Gastronomía" }).click(),
  ]);
  await expect(newTab).toHaveURL(portal);
  await expect(page).toHaveURL(posUrl);
});
