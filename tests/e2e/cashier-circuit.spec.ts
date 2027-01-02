import { expect, test, type ElectronApplication } from "@playwright/test";
import { createServer } from "node:http";
import { randomBytes } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { launchConfiguredPos } from "./pos-fixture";
import { decodeWebSiteQr } from "../../apps/desktop-shell/test/verify-website-qr.mjs";

async function fakeTablePrinters(electron: ElectronApplication) {
  type Capture = { device: string; reprint: boolean; total: boolean };
  type Spool = { tickets: Capture[] };
  await electron.evaluate(({ app, BrowserWindow }) => {
    const tickets: Capture[] = [];
    (app as unknown as Spool).tickets = tickets;
    const install = (win: Electron.BrowserWindow) => {
      win.webContents.getPrintersAsync = async () => ["Cocina QA", "Cuentas QA"].map(name => ({
        name, displayName: name, isDefault: false, status: 0, options: {}, description: "Simulada",
      }));
      win.webContents.print = (options, finish) => {
        const html = decodeURIComponent(win.webContents.getURL().split(",").slice(1).join(","));
        tickets.push({ device: options?.deviceName ?? "", reprint: html.includes("REIMPRESIÓN"), total: html.includes(">TOTAL<") });
        finish?.(true, "");
      };
    };
    app.on("browser-window-created", (_, win) => install(win));
    BrowserWindow.getAllWindows().forEach(install);
  });
  return () => electron.evaluate(({ app }) => (app as unknown as Spool).tickets);
}

test("Cajero: traspaso, mesas y cobros desde dos puestos con un único turno", async ({
  page: mobile,
}, info) => {
  test.setTimeout(220_000);
  const { WaiterRelay } =
    await import("../../apps/orders-service/dist/waiter-relay.js");
  const dir = await mkdtemp(join(tmpdir(), "gastronomy-cashier-"));
  const token = randomBytes(40).toString("base64url");
  let installation: string | undefined;
  let app: ElectronApplication | undefined;
  const server = createServer(async (req, res) => {
    if (req.headers.authorization === "Bearer " + token)
      installation ??= String(req.headers["x-pos-installation"]);
    try {
      if (
        !(await relay.handle(
          req,
          res,
          new URL(req.url!, origin).pathname,
          req.method!,
        ))
      ) {
        res.writeHead(404);
        res.end();
      }
    } catch (e: any) {
      res.writeHead(e.status || 500);
      res.end(JSON.stringify({ error: e.code }));
    }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const origin =
    "http://127.0.0.1:" + (server.address() as { port: number }).port;
  const relay = new WaiterRelay(
    (key: string) =>
      key === token
        ? {
            role: "receive",
            storeId: "fixture",
            receiveInstallationId: installation,
          }
        : undefined,
    origin,
    "",
  );
  try {
    app = await launchConfiguredPos({
      args: ["apps/desktop-shell", "--user-data-dir=" + dir],
      cwd: process.cwd(),
      env: {
        ...process.env,
        GASTRONOMY_WEB_ORDERS_URL: origin,
        GASTRONOMY_WEB_ORDERS_STORE_ID: "fixture",
        GASTRONOMY_WEB_ORDERS_TOKEN: token,
        GASTRONOMY_WAITER_PUBLIC_URL: "",
      },
    });
    const pos = await app.firstWindow();
    await pos.setViewportSize({ width: 1366, height: 768 });
    const collector = await pos.evaluate(async () => {
      if (!(await window.gastronomy.bootstrap()).cashSession)
        await window.gastronomy.openCashSession({ openingAmountMinor: 0 });
      return window.gastronomy.createUser({
        fullName: "Caja auxiliar", roleCode: "CASHIER", pin: "819246", authorizerPin: "748259",
      });
    });
    await pos.reload();
    await pos.getByRole("link", { name: "Pedidos", exact: true }).click();
    await pos.getByRole("button", { name: "Modo Cajero móvil" }).click();
    const qrDialog = pos.getByRole("dialog", {
      name: "Vincular teléfono u otra PC",
    });
    await expect(qrDialog).toBeVisible();
    await qrDialog.getByRole("combobox").selectOption(collector.id);
    const grant = qrDialog.getByRole("checkbox", { name: "Permitir cobros en esta caja" });
    await expect(grant).not.toBeChecked();
    await grant.check();
    await qrDialog.getByRole("button", { name: "Generar QR" }).click();
    const qr = qrDialog.locator("img");
    await expect(qr).toBeVisible();
    const url = decodeWebSiteQr(
      Buffer.from((await qr.getAttribute("src"))!.split(",")[1]!, "base64"),
    );
    expect(url).toContain(origin + "/cashier#");
    // Intercept the clipboard in the disposable renderer, not the user's clipboard.
    await pos.evaluate(() => {
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: { writeText: async (link: string) => { (window as any).testInvite = link; } },
      });
    });
    await qrDialog.getByRole("button", { name: "Copiar enlace para otra PC" }).click();
    const copied = await pos.evaluate(() => (window as any).testInvite as string);
    expect(copied).toBe(url);
    await pos.keyboard.press("Escape");
    await mobile.setViewportSize({ width: 390, height: 844 });
    await mobile.goto(copied);
    await mobile.locator("#pin").fill("819246");
    await mobile.locator("#pairSubmit").click();
    await expect(mobile.locator("#app")).toBeVisible({ timeout: 15000 });
    await pos.keyboard.press("F3");
    await expect(pos.getByLabel("Buscar productos por código, nombre o categoría")).toBeVisible();
    await pos.getByRole("button", { name: "Agregar cliente", exact: true }).click();
    const initial = pos.getByRole("dialog", {
      name: "Nuevo pedido para retirar",
    });
    await initial
      .getByLabel("Nombre del cliente *", { exact: true })
      .fill("Cristina");
    await initial
      .getByRole("button", { name: "Pausar pedido", exact: true })
      .click();
    await expect(pos.getByRole("tab", { name: /Cristina/ })).toBeVisible();
    await pos.getByRole("tab", { name: /Cristina/ }).click();
    const editor = pos.getByRole("dialog", { name: /Pedido #/ });
    await expect(editor.getByLabel("Buscar productos por código, nombre o categoría")).toBeVisible();
    await editor
      .locator('[id^="order-editor-product-"]')
      .filter({ hasText: "Gaseosa 1,5 L" })
      .first()
      .click();
    await expect(editor.getByLabel("Cantidad de Gaseosa 1,5 L")).toHaveValue(
      "1",
    );
    await editor
      .getByRole("button", { name: "Cliente y envío", exact: true })
      .click();
    await editor
      .getByLabel("Nombre del cliente *", { exact: true })
      .fill("Inés");
    await editor.getByLabel("Teléfono *", { exact: true }).fill("1122");
    await editor.getByRole("group", { name: "Canal de ingreso" })
      .getByRole("button", { name: "WhatsApp" }).click();
    await editor
      .locator(".intake-actions")
      .getByRole("button", { name: "Envío", exact: true })
      .click();
    const delivery = pos.getByRole("dialog", { name: "Nuevo envío", exact: true });
    await expect(delivery.getByLabel("Buscar productos por código, nombre o categoría")).toBeVisible();
    await delivery.locator('[id^="order-editor-product-"]').filter({ hasText: "Gaseosa 1,5 L" }).first().click();
    await expect(editor.getByLabel("Cantidad de Gaseosa 1,5 L")).toHaveValue("1");
    await expect(editor.getByRole("tab")).toHaveCount(2);
    await pos.screenshot({ path: info.outputPath("simultaneos.png") });
    await editor.getByRole("tab", { name: /Inés.*WhatsApp/ }).click();
    await expect(editor.getByLabel("Teléfono *", { exact: true })).toHaveValue(
      "1122",
    );
    await editor.getByRole("button", { name: "Traspasar" }).click();
    await pos
      .getByRole("button", { name: "Dejar disponible", exact: true })
      .click();
    await expect(editor).toBeHidden();
    await pos.screenshot({ path: info.outputPath("bandeja.png") });
    await mobile.locator("#refresh").click();
    await mobile
      .getByRole("button", { name: "Tomar pedido" })
      .click({ timeout: 12000 });
    await mobile.locator("#assignCustomer").click();
    await expect(mobile.locator("#customerSummary")).toContainText("Inés");
    await mobile.locator("#editCustomer").click();
    await expect(mobile.locator("#customerName")).toHaveValue("Inés", {
      timeout: 12000,
    });
    await expect(mobile.locator("#draft")).toContainText("Gaseosa");
    await mobile.locator("#customerPhone").fill("1122334455");
    await mobile.locator("#search").fill("muzza");
    await mobile.locator("[data-product]").first().click();
    await mobile.locator("#addItem").click();
    await expect(mobile.locator("#draft .line")).toHaveCount(2, {
      timeout: 20000,
    });
    await mobile.evaluate(() => window.scrollTo(0, 0));
    await mobile.screenshot({
      path: info.outputPath("celular.png"),
      fullPage: true,
    });
    // Lose the reply after the real POS commit. Recovery must use the same
    // command key and must not create another sale or change the other draft.
    const confirmIds: string[] = [];
    mobile.on("request", (request) => {
      if (
        !request.url().endsWith("/v1/waiter/rpc") ||
        request.method() !== "POST"
      )
        return;
      const { params } = request.postDataJSON();
      if (params?.action === "CONFIRM") confirmIds.push(params.requestId);
    });
    let interrupted = false;
    await mobile.route("**/v1/waiter/requests/*", async (route) => {
      if (interrupted) return route.continue();
      const response = await route.fetch();
      const result = await response.json();
      if (result.result?.order?.lifecycleStatus === "CONFIRMED") {
        interrupted = true;
        return route.abort("connectionreset");
      }
      return route.fulfill({ response });
    });
    await mobile.locator("#confirmOnly").click();
    await expect(mobile.locator("#recover")).toBeVisible({ timeout: 20000 });
    await mobile.locator("#recover").click();
    await expect(mobile.locator("#inbox")).toBeVisible({ timeout: 20000 });
    expect(confirmIds).toHaveLength(2);
    expect(confirmIds[1]).toBe(confirmIds[0]);
    await expect(
      pos.getByRole("row").filter({ hasText: "Inés" }),
    ).toBeVisible();
    const data = await pos.evaluate(() => window.gastronomy.bootstrap());
    const drafts = data.orders.filter((o) => o.lifecycleStatus === "DRAFT");
    expect(data.orders).toHaveLength(2);
    expect(drafts).toHaveLength(1);
    expect(drafts[0]?.type).toBe("DELIVERY");
    const done = data.orders.find(
      (o) => o.customerPhoneSnapshot === "1122334455",
    )!;
    expect(done.lifecycleStatus).toBe("CONFIRMED");
    expect(done.items).toHaveLength(2);
    expect(done.paidMinor).toBe(0);
    expect(data.printJobs).toHaveLength(0);

    await test.step("Otra PC carga la mesa y conserva al mozo ante cambios desde caja", async () => {
      const { tableId, waiterId } = await pos.evaluate(async () => {
        const api = window.gastronomy;
        const add = (fullName: string, pin: string) =>
          api.createUser({ fullName, roleCode: "WAITER", pin, authorizerPin: "748259" });
        await add("Mozo Pedro", "571924");
        const waiter = await add("Moza Luz", "581926");
        return { tableId: (await api.ensureTable({ number: 31 })).id, waiterId: waiter.id };
      });
      await mobile.getByRole("button", { name: "Mesas", exact: true }).click();
      await mobile.locator("#table").selectOption(tableId);
      await expect(mobile.locator("#waiter")).toHaveValue("");
      await expect(mobile.locator("#tableActions")).toBeHidden();
      await expect(mobile.locator("#menuPanel")).toBeHidden();
      await mobile.locator("#waiter").selectOption(waiterId);
      await expect(mobile.locator("#customerPanel")).toBeHidden();
      const addDrink = async () => {
        await mobile.locator("#search").fill("gaseosa");
        await mobile.locator("[data-product]").first().click();
        await mobile.locator("#addItem").click();
        await expect(mobile.locator("#draft .line")).toHaveCount(1);
      };
      await addDrink();
      await expect(mobile.locator("#connection")).toHaveText("Conectado");
      await mobile.screenshot({ path: info.outputPath("mesa-telefono.png"), fullPage: true });
      await mobile.getByRole("button", { name: "Abrir mesa", exact: true }).click();
      await expect(mobile.locator("#inbox")).toBeVisible({ timeout: 15000 });
      const readTable = () => pos.evaluate(async (id) =>
        (await window.gastronomy.bootstrap()).orders.filter(o => o.tableId === id), tableId);
      const [tableOrder] = await readTable();
      expect(tableOrder).toMatchObject({
        type: "DINE_IN", waiterUserId: waiterId, lifecycleStatus: "CONFIRMED", paidMinor: 0,
      });
      await mobile.setViewportSize({ width: 1366, height: 768 });
      await mobile.locator("#tabTables").click();
      await mobile.locator("#table").selectOption(tableId);
      await expect(mobile.locator("#waiter")).toHaveValue(waiterId);
      await expect(mobile.locator("#waiter")).toBeDisabled();
      await expect(mobile.locator("#printBill")).toBeDisabled();
      await expect(mobile.locator("#tablePrintHint")).toContainText("impresión directa");
      await addDrink();
      await expect(mobile.locator("#tableActions")).toBeHidden();
      await pos.evaluate(orderId => window.gastronomy.addOrderItem({
        orderId, productId: "starter-muzza-grande", quantity: 1,
      }), tableOrder!.id);
      await mobile.locator("#refreshTables").click();
      await expect(mobile.locator("#tableHint")).toContainText("cambió");
      await expect(mobile.locator("#confirmOnly")).toBeDisabled();
      mobile.once("dialog", dialog => dialog.accept());
      await mobile.locator("#table").selectOption(tableId);
      await mobile.screenshot({ path: info.outputPath("mesa-pc.png"), fullPage: true });
      // Lose the acknowledgment of the round after the POS commits it.
      let lostRound = false;
      await mobile.route("**/v1/waiter/requests/*", async route => {
        if (lostRound) return route.continue();
        const response = await route.fetch();
        const { result } = await response.json();
        if (result?.orderId === tableOrder!.id && result.created) {
          lostRound = true;
          return route.abort("connectionreset");
        }
        return route.fulfill({ response });
      });
      await mobile.getByRole("button", { name: "Agregar a la mesa" }).click();
      await expect(mobile.locator("#recover")).toBeVisible({ timeout: 15000 });
      await mobile.locator("#recover").click();
      await expect(mobile.locator("#inbox")).toBeVisible({ timeout: 15000 });
      await expect(mobile.locator("#connection")).toHaveText("Conectado");
      const updated = await readTable();
      expect(updated).toHaveLength(1);
      expect(updated[0]!.waiterUserId).toBe(waiterId);
      expect(updated[0]!.items.reduce((sum, item) => sum + item.quantity, 0)).toBe(3);
      const tickets = await fakeTablePrinters(app!);
      await pos.evaluate(async orderId => {
        const api = window.gastronomy;
        const { settings } = await api.bootstrap();
        Object.assign(settings.printing.kitchen, { mode: "SYSTEM_DIRECT", deviceName: "Cocina QA", autoPaper: false });
        Object.assign(settings.printing.bill, { mode: "SYSTEM_DIRECT", deviceName: "Cuentas QA", autoPaper: false });
        await api.saveSettings(settings);
        await api.printOrder({ orderId, kind: "KITCHEN_ORDER" });
      }, tableOrder!.id);
      await mobile.locator("#tabTables").click();
      await mobile.locator("#table").selectOption(tableId);
      await test.step("Reimprimir y pedir la cuenta no cobra ni duplica tickets al perder la respuesta", async () => {
        await mobile.setViewportSize({ width: 390, height: 844 });
        await mobile.screenshot({ path: info.outputPath("impresion-mesa-telefono.png") });
        await mobile.getByRole("button", { name: "Reimprimir comanda" }).click();
        await expect(mobile.locator("#tablePrintHint")).toContainText("Comanda impresa", { timeout: 15000 });
        let lostBill = false;
        await mobile.route("**/v1/waiter/requests/*", async route => {
          if (lostBill) return route.fallback();
          const response = await route.fetch();
          const { result } = await response.json();
          if (result?.printKind === "CUSTOMER_BILL" && result.created) {
            lostBill = true;
            return route.abort("connectionreset");
          }
          return route.fulfill({ response });
        });
        await mobile.getByRole("button", { name: "Imprimir cuenta", exact: true }).click();
        await expect(mobile.locator("#message")).toContainText("Impresión sin verificar", { timeout: 15000 });
        await mobile.locator("#recover").click();
        await expect(mobile.locator("#tablePrintHint")).toContainText("Cuenta impresa", { timeout: 15000 });
        await expect(mobile.locator("#table")).toHaveValue(tableId);
        expect(await tickets()).toEqual([
          { device: "Cocina QA", reprint: false, total: false },
          { device: "Cocina QA", reprint: true, total: false },
          { device: "Cuentas QA", reprint: false, total: true },
        ]);
        expect((await readTable())[0]).toMatchObject({ id: tableOrder!.id, paidMinor: 0, payments: [] });
        await mobile.setViewportSize({ width: 1366, height: 768 });
        await mobile.screenshot({ path: info.outputPath("impresion-mesa-pc.png") });
      });
      await mobile.getByRole("button", { name: "Cobrar mesa 31" }).click();
      await expect(mobile.locator("#checkoutTitle")).toContainText("Mesa 31");
      await mobile.locator("#paymentMethod").selectOption("CASH");
      await mobile.locator("#cashReceived").fill("1");
      await expect(mobile.locator("#submitPayment")).toBeDisabled();
      await mobile.locator("#cashReceived").fill(String(updated[0]!.totalMinor / 100 + 500));
      await expect(mobile.locator("#paymentHint")).toContainText("Vuelto:");
      await mobile.screenshot({ path: info.outputPath("cobro-mesa.png") });
      let lostPayment = false;
      await mobile.route("**/v1/waiter/requests/*", async route => {
        if (lostPayment) return route.continue();
        const response = await route.fetch();
        const { result } = await response.json();
        if (result?.payment && result.created) {
          lostPayment = true;
          return route.abort("connectionreset");
        }
        return route.fulfill({ response });
      });
      await mobile.locator("#submitPayment").click();
      await expect(mobile.locator("#message")).toContainText("Cobro sin verificar", { timeout: 15000 });
      await mobile.locator("#recover").click();
      await expect(mobile.locator("#message")).toContainText("Cobro confirmado", { timeout: 15000 });
      const [paidTable] = await readTable();
      expect(paidTable!.payments).toHaveLength(1);
      expect(paidTable!.paidMinor).toBe(updated[0]!.totalMinor);
      expect(paidTable!.changeAmountMinor).toBe(50000);
      expect(paidTable!.waiterUserId).toBe(waiterId);
      await mobile.locator("#tabTables").click();
      await mobile.locator("#table").selectOption(tableId);
      await expect(mobile.locator("#chargeTable")).toBeHidden();
      await expect(mobile.getByRole("button", { name: "Reimprimir cuenta" })).toBeEnabled();
      await mobile.locator("#tabInbox").click();

      // The desktop wins the same order while the browser has checkout open.
      await mobile.locator("#orders [data-action=COLLECT]").first().click();
      await expect(mobile.locator("#checkoutTitle")).toContainText("Inés");
      await mobile.locator("#paymentMethod").selectOption("CASH");
      await pos.evaluate(({ orderId, amountMinor }) => window.gastronomy.payOrder({
        orderId, payments: [{ methodCode: "CASH", amountMinor }],
      }), { orderId: done.id, amountMinor: done.totalMinor });
      await mobile.locator("#submitPayment").click();
      await expect(mobile.locator("#message")).toContainText("ya no tiene saldo", { timeout: 15000 });
      const final = await pos.evaluate(() => window.gastronomy.bootstrap());
      expect(final.orders.find(o => o.id === done.id)!.payments).toHaveLength(1);
      expect(final.cashSession!.id).toBe(data.cashSession!.id);
      expect(final.cashSession!.expectedAmountMinor).toBe(
        data.cashSession!.expectedAmountMinor + done.totalMinor + paidTable!.totalMinor,
      );
    });
    // Earlier loss-injection handlers are specific to the previous steps.
    await mobile.unroute("**/v1/waiter/requests/*");
    await test.step("Segundo puesto: cobro mixto con vuelto y devolución parcial autorizada", async () => {
      const order = await pos.evaluate(async () => {
        const api = window.gastronomy;
        const draft = await api.createOrder({
          type: "TAKEAWAY", customerName: "Mixto QA", customerPhone: "1122334456",
        });
        await api.addOrderItem({ orderId: draft.id, productId: "starter-gaseosa", quantity: 2 });
        return api.confirmOrder({ orderId: draft.id });
      });
      if (await mobile.locator("#cancelPayment").isVisible())
        await mobile.locator("#cancelPayment").click();
      await mobile.locator("#refresh").click();
      await mobile.locator("#orders article").filter({ hasText: "Mixto QA" })
        .locator("[data-action=COLLECT]").click();
      await mobile.locator("#paymentMode").selectOption("MIXED");
      const methods = mobile.locator("#mixedParts [data-part-method]");
      const amounts = mobile.locator("#mixedParts [data-part-amount]");
      await expect(methods).toHaveCount(2);
      await methods.nth(0).selectOption("CASH");
      await methods.nth(1).selectOption("TRANSFER");
      const cashMinor = Math.floor(order.totalMinor / 200) * 100;
      await amounts.nth(0).fill(String(cashMinor / 100));
      await amounts.nth(1).fill(String((order.totalMinor - cashMinor) / 100));
      await mobile.locator("#cashReceived").fill(String(cashMinor / 100 + 500));
      await expect(mobile.locator("#paymentHint")).toContainText("Vuelto");
      await mobile.locator("#checkoutDialog").screenshot({ path: info.outputPath("mixto.png") });
      await mobile.locator("#submitPayment").click();
      await expect(mobile.locator("#message")).toContainText("Cobro confirmado", { timeout: 15000 });
      const paid = await pos.evaluate(id => window.gastronomy.getOrder({ orderId: id }), order.id);
      expect(paid.paidMinor).toBe(order.totalMinor);
      expect(paid.payments).toHaveLength(2);
      expect(paid.changeAmountMinor).toBe(50000);

      const refundRequests: Record<string, unknown>[] = [];
      mobile.on("request", request => {
        if (!request.url().endsWith("/v1/waiter/rpc") || request.method() !== "POST") return;
        const body = request.postDataJSON();
        if (body.method === "cashier.command" && body.params?.action === "REFUND")
          refundRequests.push(body.params);
      });
      await mobile.locator("#refundOpen").click();
      await expect(mobile.locator("#refundDialog")).toBeVisible();
      const selectCashRefund = async () => {
        const option = mobile.locator("#refundPayments option").filter({ hasText: "Mixto QA" })
          .filter({ hasText: paid.payments.find(p => p.methodCode === "CASH")!.methodName });
        await expect(option).toHaveCount(1);
        await mobile.locator("#refundPayments").selectOption((await option.getAttribute("value"))!);
      };
      await selectCashRefund();
      await mobile.locator("#refundAmount").fill("1");
      await mobile.locator("#refundReason").fill("Devolución parcial QA");
      await mobile.locator("#refundDialog").screenshot({ path: info.outputPath("devolucion.png") });
      await mobile.locator("#refundPin").fill("000000");
      await mobile.locator("#refundSubmit").click();
      await expect(mobile.locator("#message")).toContainText(/PIN|incorrecto|rechaz/i, { timeout: 15000 });
      const storage = () => mobile.evaluate(() => JSON.stringify({ ...sessionStorage, ...localStorage }));
      expect(await storage()).not.toContain("000000");
      expect(await storage()).not.toContain("748259");
      const rejected = await pos.evaluate(id => window.gastronomy.getOrder({ orderId: id }), order.id);
      expect(rejected.paidMinor).toBe(order.totalMinor);
      await mobile.locator("#refundOpen").click();
      await expect(mobile.locator("#refundDialog")).toBeVisible();
      await selectCashRefund();
      await mobile.locator("#refundAmount").fill("1");
      await mobile.locator("#refundReason").fill("Devolución parcial QA");

      // Drop the successful acknowledgment after the POS commits; recovery
      // must replay the same request without retaining or resending the PIN.
      let lost = false;
      await mobile.route("**/v1/waiter/requests/*", async route => {
        if (lost) return route.continue();
        const response = await route.fetch();
        const { result } = await response.json();
        if (result?.created && result.orderId === order.id) {
          lost = true;
          return route.abort("connectionreset");
        }
        return route.fulfill({ response });
      });
      await mobile.locator("#refundPin").fill("748259");
      await mobile.locator("#refundSubmit").click();
      await expect(mobile.locator("#recover")).toBeVisible({ timeout: 15000 });
      expect(await storage()).not.toContain("748259");
      await mobile.locator("#recover").click();
      await expect(mobile.locator("#recover")).toBeHidden({ timeout: 15000 });
      expect(refundRequests).toHaveLength(3);
      expect(refundRequests[2]!.requestId).toBe(refundRequests[1]!.requestId);
      expect(refundRequests[2]).not.toHaveProperty("authorizerPin");
      const refunded = await pos.evaluate(id => window.gastronomy.getOrder({ orderId: id }), order.id);
      expect(refunded.paidMinor).toBe(order.totalMinor - 100);
      for (const file of ["gastronomy.sqlite", "gastronomy.sqlite-wal"]) {
        const bytes = await readFile(join(dir, file)).catch((error: NodeJS.ErrnoException) => {
          if (error.code === "ENOENT") return Buffer.alloc(0);
          throw error;
        });
        expect(bytes.includes(Buffer.from("748259"))).toBe(false);
      }
    });
    await test.step("Segundo puesto: QR simulado distingue prueba de acreditación", async () => {
      // No provider credentials or network: the isolated Electron process
      // answers only the expected Mercado Pago requests in memory.
      await app!.evaluate(({ app: electronApp }) => {
        const probe = { approved: false, count: 0, calls: 0 };
        (electronApp as unknown as { qrProbe: typeof probe }).qrProbe = probe;
        let body: { total_amount: string; external_reference: string } | undefined;
        const originalFetch = globalThis.fetch;
        globalThis.fetch = async (input, init) => {
          const url = new URL(input instanceof Request ? input.url : String(input));
          if (["127.0.0.1", "localhost", "[::1]"].includes(url.hostname))
            return originalFetch(input, init);
          if (url.origin !== "https://api.mercadopago.com") throw Error("Red bloqueada en QA");
          probe.calls++;
          if (url.pathname === "/users/me") {
            const auth = new Headers(init?.headers).get("Authorization");
            if (!["Bearer APP_USR-" + "X".repeat(32), "Bearer APP_USR-" + "Q".repeat(32)].includes(auth || ""))
              throw Error("Credencial desconocida");
            return Response.json({ id: 123, site_id: "MLA", tags: auth?.includes("XXX") ? ["test_user"] : ["normal"] });
          }
          if (url.pathname === "/v2/pos" && url.searchParams.get("external_id") === "LOCAL1")
            return Response.json({ data: [{ external_id: "LOCAL1", status: "active", user_id: 123 }] });
          if (url.pathname === "/v1/orders" && init?.method === "POST") {
            const request = JSON.parse(String(init.body));
            const key = new Headers(init.headers).get("X-Idempotency-Key");
            if (!key || request.external_reference !== key || request.config.qr.mode !== "dynamic" ||
              request.config.qr.external_pos_id !== "LOCAL1") throw Error("Solicitud inválida");
            if (body?.external_reference !== key) { probe.count++; probe.approved = false; }
            body = request;
          } else if (!(init?.method === "GET" && url.pathname === "/v1/orders/ORDFIXTURE" + probe.count)) {
            throw Error("Ruta inesperada");
          }
          if (!body) throw Error("Falta la orden");
          const status = probe.approved ? "processed" : "created";
          return Response.json({
            ...body, type: "qr", id: "ORDFIXTURE" + probe.count, user_id: "123", country_code: "ARG", currency: "ARS",
            status, status_detail: probe.approved ? "accredited" : status,
            transactions: { payments: [{
              id: "PAYFIXTURE" + probe.count, amount: body.total_amount, status,
              status_detail: probe.approved ? "accredited" : "ready_to_process",
              ...(probe.approved ? { paid_amount: body.total_amount, reference_id: String(50000 + probe.count) } : {}),
            }] },
            type_response: { qr_data: "SIMULACION LOCAL DE QR SIN DINERO " + probe.count },
          });
        };
      });
      const configure = (testMode: boolean) => pos.evaluate(testMode => window.gastronomy.configureQr!({
        enabled: true, test: testMode, posId: "LOCAL1", confirmLive: !testMode,
        token: "APP_USR-" + (testMode ? "X" : "Q").repeat(32),
      }), testMode);
      const approve = () => app!.evaluate(({ app: electronApp }) => {
        (electronApp as unknown as { qrProbe: { approved: boolean } }).qrProbe.approved = true;
      });
      const order = await pos.evaluate(async () => {
        const api = window.gastronomy;
        const draft = await api.createOrder({ type: "TAKEAWAY", customerName: "QR Cajero QA", customerPhone: "1122334457" });
        await api.addOrderItem({ orderId: draft.id, productId: "starter-gaseosa" });
        return api.confirmOrder({ orderId: draft.id });
      });
      const balance = () => pos.evaluate(async id => (await window.gastronomy.getOrder({ orderId: id })).paidMinor, order.id);
      const open = async () => {
        await mobile.locator("#refresh").click();
        await mobile.locator("#orders article").filter({ hasText: "QR Cajero QA" }).locator("[data-action=COLLECT]").click();
        await mobile.locator("#paymentMode").selectOption("QR");
        await mobile.locator("#qrStart").click();
        await expect(mobile.locator("#qrImage")).toBeVisible({ timeout: 15000 });
      };
      await configure(true);
      await open();
      await expect(mobile.locator("#qrNotice")).toContainText("prueba");
      await approve();
      await mobile.locator("#qrCheck").click();
      await expect(mobile.locator("#qrStatus")).toContainText("Prueba aprobada", { timeout: 15000 });
      expect(await balance()).toBe(0);
      await mobile.locator("#cancelPayment").click();
      await configure(false);
      await open();
      await expect(mobile.locator("#qrNotice")).toContainText("real");
      await expect(mobile.locator("#submitPayment")).toBeHidden();
      await expect(mobile.locator("#paymentMode")).toBeDisabled();
      const active = await pos.evaluate(id => window.gastronomy.activeQr!({ orderId: id }), order.id);
      expect(active?.state).toBe("PENDING");
      await expect(pos.evaluate(({ id, totalMinor }) => window.gastronomy.payOrder({
        orderId: id, payments: [{ methodCode: "CASH", amountMinor: totalMinor }],
      }), { id: order.id, totalMinor: order.totalMinor })).rejects.toThrow(/QR pendiente/);
      // Reopening the checkout must resume the same QR, not create another one.
      await mobile.locator("#cancelPayment").click();
      await mobile.locator("#orders article").filter({ hasText: "QR Cajero QA" }).locator("[data-action=COLLECT]").click();
      await expect(mobile.locator("#qrImage")).toBeVisible({ timeout: 15000 });
      await expect(mobile.locator("#qrStart")).toBeHidden();
      await mobile.locator("#checkoutDialog").screenshot({ path: info.outputPath("qr-simulado.png") });
      await approve();
      await expect(mobile.locator("#qrStatus")).toContainText("Pago confirmado", { timeout: 15000 });
      await expect(mobile.locator("#submitPayment")).toBeHidden();
      expect(await balance()).toBe(order.totalMinor);
      const paid = await pos.evaluate(id => window.gastronomy.getOrder({ orderId: id }), order.id);
      expect(paid.payments).toHaveLength(1);
      expect(paid.payments[0]!.methodCode).toBe("MP_QR");
      expect(paid.payments[0]!.operatorName).toBe("Caja auxiliar");
      expect(await app!.evaluate(({ app }) =>
        (app as unknown as { qrProbe: { count: number } }).qrProbe.count)).toBe(2);
      await expect(mobile.locator("#checkoutDialog")).toBeHidden();
      await expect(mobile.locator("#message")).toContainText("Cobro confirmado · Pedido #" + order.number);
      await expect(mobile.locator("#message")).toContainText("Mercado Pago");
    });
  } finally {
    if (app) {
      await app
        .evaluate(({ BrowserWindow }) =>
          BrowserWindow.getAllWindows().forEach((window) => window.destroy()),
        )
        .catch(() => {});
      await app.close().catch(() => {});
    }
    relay.close();
    server.closeAllConnections();
    server.close();
    await rm(dir, { recursive: true, force: true, maxRetries: 3 });
  }
});
