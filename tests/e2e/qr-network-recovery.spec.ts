import {
  expect,
  test,
  type ElectronApplication,
  type Page,
} from "@playwright/test";
import { once } from "node:events";
import { mkdtemp, realpath, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { launchConfiguredPos } from "./pos-fixture";

// The provider lives outside the POS so an Electron restart does not erase
// a committed order. It never receives a bearer token or real payment data.
function localProvider() {
  const id = "ORDQAOUTAGE01";
  const posId = "QARECOVERY";
  const store = {
    offline: false,
    canceled: false,
    creates: [] as { key: string; body: string }[],
    cancels: [] as string[],
    reads: 0,
    failedReads: 0,
  };
  const server = createServer((req, res) => {
    const json = (value: unknown) => {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(value));
    };
    let body = "";
    req.setEncoding("utf8");
    req.on("data", (chunk) => {
      body += chunk;
    });
    req.on("end", () => {
      const route = req.method + " " + req.url;
      const key = String(req.headers["x-idempotency-key"] ?? "");
      if (store.offline) {
        if (route === "GET /v1/orders/" + id) store.failedReads++;
        return res.destroy();
      }
      if (route === "GET /users/me")
        return json({ id: 123, tags: ["test_user"], site_id: "MLA" });
      if (route === "GET /v2/pos?external_id=" + posId)
        return json({
          data: [{ user_id: 123, external_id: posId, status: "active" }],
        });
      if (route === "POST /v1/orders") {
        store.creates.push({ key, body });
        if (store.creates.length === 1) {
          // Commit succeeded but the terminal never received the ID.
          store.offline = true;
          return res.destroy();
        }
      } else if (route === "POST /v1/orders/" + id + "/cancel") {
        store.cancels.push(key);
        store.canceled = true;
        store.offline = true;
        return res.destroy();
      } else if (route === "GET /v1/orders/" + id) {
        store.reads++;
      } else {
        res.writeHead(404).end();
        return;
      }
      const first = store.creates[0];
      if (
        !first ||
        (req.method === "POST" && (key !== first.key || body !== first.body))
      ) {
        res.writeHead(409).end();
        return;
      }
      const order = JSON.parse(first.body);
      const status = store.canceled ? "canceled" : "created";
      json({
        ...order,
        id,
        user_id: 123,
        currency: "ARS",
        country_code: "ARG",
        live_mode: false,
        status,
        status_detail: status,
        transactions: {
          payments: [
            {
              id: "PAYQAOUTAGE01",
              amount: order.total_amount,
              status,
              status_detail: store.canceled
                ? "canceled_by_api"
                : "ready_to_process",
            },
          ],
        },
        type_response: store.canceled
          ? {}
          : { qr_data: "SOLO PARA PRUEBA LOCAL DE RECUPERACION" },
      });
    });
  });
  return { server, store, id, posId };
}

async function openPayment(page: Page) {
  await page.reload();
  await page.getByRole("link", { name: "Pedidos", exact: true }).click();
  await page
    .getByRole("row")
    .filter({ hasText: "Prueba de desconexión" })
    .click();
  await expect(
    page.getByRole("dialog", { name: /Pedido #\d+ · Para retirar/ }),
  ).toBeVisible();
  await page.keyboard.press("F8");
  const dialog = page.getByRole("dialog", { name: "Cobrar pedido" });
  await expect(dialog).toBeVisible();
  return dialog;
}

test("QR: recupera tras reiniciar sin conexión y concilia una cancelación sin respuesta", async () => {
  test.setTimeout(150000);
  const base = await realpath(tmpdir());
  const profile = await mkdtemp(join(base, "gastronomy-qr-network-"));
  const { server, store, id, posId } = localProvider();
  let electron: ElectronApplication | undefined;
  try {
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const addr = server.address();
    if (!addr || typeof addr === "string")
      throw Error("Falta el puerto local de prueba.");
    const launch = async () => {
      electron = await launchConfiguredPos({
        args: [
          "apps/desktop-shell",
          "--disable-background-networking",
          "--user-data-dir=" + profile,
        ],
        env: {
          ...Object.fromEntries(
            Object.entries(process.env).filter(
              (p): p is [string, string] =>
                !/^(GASTRONOMY_|MP_|MERCADO_?PAGO|ELECTRON_RUN_AS_NODE)/i.test(
                  p[0],
                ) && typeof p[1] === "string",
            ),
          ),
          GASTRONOMY_E2E_BACKGROUND: "1",
          GASTRONOMY_WEB_PROVISION_URL: "http://127.0.0.1:1",
          GASTRONOMY_WAITER_PROVISION_URL: "http://127.0.0.1:1",
        },
      });
      await electron.evaluate(
        ({ app }, { profile, port }) => {
          if (app.isPackaged || app.getPath("userData") !== profile)
            throw Error("No es un perfil de prueba");
          const transport = globalThis.fetch;
          globalThis.fetch = async (input, init) => {
            const url = new URL(String(input));
            const headers = new Headers(init?.headers);
            if (
              url.origin !== "https://api.mercadopago.com" ||
              headers.get("authorization") !== "Bearer TEST-" + "Z".repeat(32)
            )
              throw Error("Solicitud no permitida en QA");
            headers.delete("authorization");
            return transport(
              "http://127.0.0.1:" + port + url.pathname + url.search,
              { ...init, headers, redirect: "error" },
            );
          };
        },
        { profile, port: addr.port },
      );
      return electron.firstWindow();
    };
    let page = await launch();
    const order = await page.evaluate(async (posId) => {
      const api = window.gastronomy;
      await api.configureQr!({
        enabled: true,
        test: true,
        posId,
        token: "TEST-" + "Z".repeat(32),
      });
      await api.openCashSession({ openingAmountMinor: 0 });
      const o = await api.createOrder({
        type: "TAKEAWAY",
        customerName: "Prueba de desconexión",
        customerPhone: "0000000000",
      });
      await api.addOrderItem({
        orderId: o.id,
        productId: "starter-muzza-grande",
      });
      return api.confirmOrder({ orderId: o.id });
    }, posId);
    const current = () =>
      page.evaluate(async (orderId) => {
        const q = await window.gastronomy.activeQr!({ orderId });
        return q ? { state: q.state, id: q.id, remoteId: q.remoteId } : null;
      }, order.id);
    const blockManualPayment = async () => {
      await expect(
        page.evaluate(
          ({ orderId, amountMinor }) =>
            window.gastronomy.payOrder({
              orderId,
              payments: [{ methodCode: "CASH", amountMinor }],
            }),
          { orderId: order.id, amountMinor: order.totalMinor },
        ),
      ).rejects.toThrow(/QR pendiente/);
    };
    let dialog = await openPayment(page);
    const check = () =>
      dialog.getByRole("button", { name: "Consultar estado" });
    const image = () => dialog.getByRole("img", { name: /QR de Mercado Pago/ });
    const blocked = async () => {
      await expect(
        dialog.getByText("Cobro pendiente de verificación"),
      ).toBeVisible();
      await expect(image()).toHaveCount(0);
      await expect(
        dialog.getByRole("button", { name: /Generar QR|Usar Efectivo/ }),
      ).toHaveCount(0);
      await blockManualPayment();
    };
    await dialog.getByRole("button", { name: "Generar QR de prueba" }).click();
    await blocked();
    expect(store.creates).toHaveLength(1);
    const first = store.creates[0]!;
    expect(first.key).toBeTruthy();
    expect(JSON.parse(first.body).external_reference).toBe(first.key);
    const creating = { state: "CREATING", id: first.key, remoteId: null };
    expect(await current()).toEqual(creating);
    await electron!.close();
    page = await launch();
    dialog = await openPayment(page);
    await blocked();
    expect(await current()).toEqual(creating);
    expect(store.creates).toHaveLength(1);
    store.offline = false;
    await check().click();
    await expect(image()).toBeVisible();
    expect(store.creates).toEqual([first, first]);
    expect(store.reads).toBeGreaterThan(0);
    const pending = { state: "PENDING", id: first.key, remoteId: id };
    expect(await current()).toEqual(pending);

    // Cut a status query while the QR is shown. Never fall back to the cached image.
    store.offline = true;
    await expect(dialog.getByRole("alert")).toContainText("no confirmó", {
      timeout: 15000,
    });
    await blocked();
    expect(await current()).toEqual(pending);
    expect(store.failedReads).toBeGreaterThan(0);
    const beforeRestart = store.failedReads;
    await electron!.close();
    page = await launch();
    dialog = await openPayment(page);
    await blocked();
    expect(store.failedReads).toBeGreaterThan(beforeRestart);
    expect(await current()).toEqual(pending);
    store.offline = false;
    await check().click();
    await expect(image()).toBeVisible();
    expect(await current()).toEqual(pending);

    // The cancellation reached the provider, but its response and the GET were lost.
    const failedReads = store.failedReads;
    await dialog.getByRole("button", { name: "Cancelar QR" }).click();
    await dialog
      .getByRole("button", { name: "Confirmar cancelación del QR" })
      .click();
    await expect(dialog.getByRole("alert")).toContainText("no confirmó");
    await blocked();
    expect(store.failedReads).toBeGreaterThan(failedReads);
    expect(store.canceled).toBe(true);
    expect(await current()).toEqual(pending);
    await expect(check()).toBeVisible();
    await expect(
      dialog.getByRole("button", {
        name: /Confirmar cancelación del QR|Cancelar QR/,
      }),
    ).toHaveCount(0);
    const reads = store.reads;
    store.offline = false;
    await check().click();
    await expect(dialog.getByText("QR cancelado")).toBeVisible();
    expect(store.reads).toBeGreaterThan(reads);
    expect(store.cancels).toHaveLength(1);
    expect(store.cancels[0]).toBeTruthy();
    expect(store.creates).toEqual([first, first]);
    expect(await current()).toBeNull();
    await dialog
      .getByRole("button", { name: "Volver a medios de pago" })
      .click();
    await expect(
      dialog.getByRole("button", { name: "Usar Efectivo" }),
    ).toBeEnabled();
    const after = await page.evaluate(async (orderId) => {
      const o = await window.gastronomy.getOrder({ orderId });
      return {
        paid: o.paidMinor,
        payments: o.payments.length,
        cash: (await window.gastronomy.bootstrap()).cashSession
          ?.expectedAmountMinor,
      };
    }, order.id);
    expect(after).toEqual({ paid: 0, payments: 0, cash: 0 });
  } finally {
    try {
      await electron?.close();
    } finally {
      server.close();
      server.closeAllConnections();
      if (
        dirname(profile) !== base ||
        !/^gastronomy-qr-network-[a-zA-Z0-9]{6}$/.test(basename(profile)) ||
        (await realpath(profile)) !== profile
      )
        throw Error("Perfil de prueba inesperado");
      await rm(profile, {
        recursive: true,
        force: true,
        maxRetries: 5,
        retryDelay: 250,
      });
    }
  }
});
