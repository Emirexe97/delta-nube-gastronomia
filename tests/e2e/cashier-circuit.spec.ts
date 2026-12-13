import { expect, test, type ElectronApplication } from "@playwright/test";
import { createServer } from "node:http";
import { randomBytes } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { launchConfiguredPos } from "./pos-fixture";
import { decodeWebSiteQr } from "../../apps/desktop-shell/test/verify-website-qr.mjs";

test("Pedidos: dos borradores, QR, traspaso a un celular y confirmación en la caja local", async ({
  page: mobile,
}, info) => {
  test.setTimeout(120_000);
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
    await pos.evaluate(async () => {
      if (!(await window.gastronomy.bootstrap()).cashSession)
        await window.gastronomy.openCashSession({ openingAmountMinor: 0 });
    });
    await pos.reload();
    await pos.getByRole("link", { name: "Pedidos", exact: true }).click();
    await pos.getByRole("button", { name: "Modo Cajero móvil" }).click();
    const qrDialog = pos.getByRole("dialog", {
      name: "Vincular teléfono de caja",
    });
    await expect(qrDialog).toBeVisible();
    await qrDialog.getByRole("button", { name: "Generar QR" }).click();
    const qr = qrDialog.locator("img");
    await expect(qr).toBeVisible();
    const url = decodeWebSiteQr(
      Buffer.from((await qr.getAttribute("src"))!.split(",")[1]!, "base64"),
    );
    expect(url).toContain(origin + "/cashier#");
    await pos.keyboard.press("Escape");
    await mobile.setViewportSize({ width: 390, height: 844 });
    await mobile.goto(url!);
    await mobile.locator("#pin").fill("748259");
    await mobile.locator("#pairSubmit").click();
    await expect(mobile.locator("#app")).toBeVisible({ timeout: 15000 });
    await pos.keyboard.press("F3");
    const initial = pos.getByRole("dialog", {
      name: "Nuevo pedido para retirar",
    });
    await initial
      .getByLabel("Nombre del cliente *", { exact: true })
      .fill("Cristina");
    await initial
      .getByRole("button", { name: "Dejar en espera", exact: true })
      .click();
    await expect(pos.getByRole("tab", { name: /Cristina/ })).toBeVisible();
    await pos.getByRole("tab", { name: /Cristina/ }).click();
    const productsFirst = () =>
      pos.getByRole("button", { name: "Cargar productos primero" }).click();
    const editor = pos.getByRole("dialog", { name: /Pedido #/ });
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
    await editor.getByLabel("Canal de ingreso").selectOption("WHATSAPP");
    await editor
      .locator(".intake-actions")
      .getByRole("button", { name: "Envío", exact: true })
      .click();
    await productsFirst();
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
