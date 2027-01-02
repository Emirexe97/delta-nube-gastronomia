import { expect, test, type ElectronApplication } from "@playwright/test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { launchConfiguredPos } from "./pos-fixture";

const prefix = "gastronomy-qr-e2e-";
type Probe = {
  qrTest: {
    attempts: string[];
    state: "pending" | "approved" | "wrong" | "canceled";
    cancels: number;
    getCount: number;
  };
};

test("QR opcional: corte, reconsulta, cancelación, aprobación y conciliación sin red", async ({}, info) => {
  test.setTimeout(105000);
  const profile = await mkdtemp(join(tmpdir(), prefix));
  let electron: ElectronApplication | undefined;
  try {
    const env = Object.fromEntries(
      Object.entries(process.env).filter(
        (item): item is [string, string] =>
          !/^GASTRONOMY_/i.test(item[0]) && typeof item[1] === "string",
      ),
    );
    electron = await launchConfiguredPos({
      args: [
        "apps/desktop-shell",
        "--disable-background-networking",
        "--user-data-dir=" + profile,
      ],
      env: {
        ...env,
        GASTRONOMY_E2E_BACKGROUND: "1",
        GASTRONOMY_WEB_PROVISION_URL: "http://127.0.0.1:1",
        GASTRONOMY_WAITER_PROVISION_URL: "http://127.0.0.1:1",
      },
    });
    const page = await electron.firstWindow();
    await electron.evaluate(({ app }, profile) => {
      if (app.isPackaged || app.getPath("userData") !== profile)
        throw Error("Perfil incorrecto");
      const probe: Probe["qrTest"] = {
        attempts: [],
        state: "pending",
        cancels: 0,
        getCount: 0,
      };
      (app as unknown as Probe).qrTest = probe;
      let body:
        | {
            external_reference: string;
            total_amount: string;
            config: { qr: { external_pos_id: string; mode: string } };
          }
        | undefined;
      let counter = 0;
      globalThis.fetch = async (input, init) => {
        const url = new URL(String(input));
        if (url.origin !== "https://api.mercadopago.com")
          throw Error("Red bloqueada en QA");
        if (url.pathname === "/users/me") {
          const auth = new Headers(init?.headers).get("Authorization");
          if (auth === "Bearer APP_USR-" + "X".repeat(32))
            return Response.json({
              id: 123,
              site_id: "MLA",
              tags: ["test_user"],
            });
          if (auth === "Bearer APP_USR-" + "Q".repeat(32))
            return Response.json({ id: 123, site_id: "MLA", tags: ["normal"] });
          throw Error("Credencial desconocida");
        }
        if (
          url.pathname === "/v2/pos" &&
          url.searchParams.get("external_id") === "LOCAL1"
        )
          return Response.json({
            data: [{ external_id: "LOCAL1", status: "active", user_id: 123 }],
          });
        if (url.pathname === "/v1/orders" && init?.method === "POST") {
          const request = JSON.parse(String(init.body));
          const key = new Headers(init.headers).get("X-Idempotency-Key");
          if (
            !key ||
            request.external_reference !== key ||
            request.config.qr.mode !== "dynamic" ||
            request.config.qr.external_pos_id !== "LOCAL1" ||
            request.transactions.payments[0].amount !== request.total_amount ||
            request.expiration_time !== "PT10M"
          )
            throw Error("Solicitud inválida");
          if (key !== body?.external_reference) {
            counter++;
            probe.state = "pending";
          } else if (JSON.stringify(request) !== JSON.stringify(body))
            throw Error("Cambió el cuerpo");
          probe.attempts.push(key);
          body = request;
          if (probe.attempts.length === 1)
            throw Error("Corte después de crear");
        } else if (url.pathname.endsWith("/cancel")) {
          probe.cancels++;
          // The provider acknowledged the request, but the first read is
          // still pending. Only a later read can release the balance.
          return new Response(null, { status: 204 });
        } else if (
          init?.method === "GET" &&
          url.pathname === "/v1/orders/ORDFIXTURE" + counter
        )
          probe.getCount++;
        else throw Error("Ruta inesperada");
        if (!body) throw Error("Falta la orden");
        const paid = probe.state === "approved" || probe.state === "wrong";
        const status = paid
          ? "processed"
          : probe.state === "canceled"
            ? "canceled"
            : "created";
        return Response.json({
          ...body,
          type: "qr",
          id: "ORDFIXTURE" + counter,
          user_id: "123",
          country_code: "ARG",
          currency: "ARS",
          total_amount: probe.state === "wrong" ? "0.01" : body.total_amount,
          status,
          status_detail: paid ? "accredited" : status,
          transactions: {
            payments: [
              {
                id: "PAYFIXTURE" + counter,
                amount: body.total_amount,
                status,
                status_detail: paid
                  ? "accredited"
                  : status === "created"
                    ? "ready_to_process"
                    : "canceled_by_api",
                ...(paid
                  ? {
                      paid_amount: body.total_amount,
                      reference_id: String(50000 + counter),
                    }
                  : {}),
              },
            ],
          },
          type_response: {
            qr_data: "SIMULACION DE PRUEBA LOCAL NO ES UN PAGO " + counter,
          },
        });
      };
    }, profile);
    const setState = (state: Probe["qrTest"]["state"]) =>
      electron!.evaluate(({ app }, next) => {
        (app as unknown as Probe).qrTest.state = next;
      }, state);
    const stats = () =>
      electron!.evaluate(({ app }) => (app as unknown as Probe).qrTest);
    const apiMode = () =>
      page.evaluate(async () => (await window.gastronomy.bootstrap()).qrMode);
    expect(await apiMode()).toBeUndefined();
    await page
      .getByRole("link", { name: "Configuración", exact: true })
      .click();
    const settings = page.getByRole("dialog", {
      name: "Cobro QR · Mercado Pago",
    });
    await page
      .getByRole("button", { name: "Configurar QR", exact: true })
      .click();
    await settings.getByRole("switch").click();
    await settings.getByLabel("ID externo de caja").fill("LOCAL1");
    await settings.screenshot({ path: info.outputPath("configuracion.png") });
    await expect(
      page.evaluate(() =>
        window.gastronomy.configureQr!({
          enabled: true,
          test: true,
          posId: "LOCAL1",
          token: "APP_USR-" + "Q".repeat(32),
        }),
      ),
    ).rejects.toThrow(/entorno elegido/);
    expect(await apiMode()).toBeUndefined();
    await settings
      .getByLabel("Access Token de Mercado Pago")
      .fill("APP_USR-" + "X".repeat(32));
    await settings.getByRole("button", { name: "Guardar QR" }).click();
    await expect(settings.getByRole("status")).toContainText(
      "Prueba habilitada",
    );
    await expect(
      settings.getByLabel("Access Token de Mercado Pago"),
    ).toHaveValue("");
    expect(await apiMode()).toBe("TEST");
    await page.keyboard.press("Escape");
    await expect(settings).toBeHidden();
    const order = await page.evaluate(async () => {
      const api = window.gastronomy;
      await api.openCashSession({ openingAmountMinor: 0 });
      const o = await api.createOrder({
        type: "TAKEAWAY",
        customerName: "Prueba QR local",
        customerPhone: "11 5555-0111",
      });
      await api.addOrderItem({
        orderId: o.id,
        productId: "starter-muzza-grande",
      });
      return api.confirmOrder({ orderId: o.id });
    });
    const orderId = order.id;
    const balance = () =>
      page.evaluate(
        async (orderId) =>
          (await window.gastronomy.getOrder({ orderId })).paidMinor,
        orderId,
      );
    const payment = page.getByRole("dialog", { name: "Cobrar pedido" });
    const show = async () => {
      await page.reload();
      await page.getByRole("link", { name: "Pedidos", exact: true }).click();
      await page
        .getByRole("row")
        .filter({ hasText: "Prueba QR local" })
        .click();
      const editor = page.getByRole("dialog", {
        name: /Pedido #\d+ · Para retirar/,
      });
      await expect(editor).toBeVisible();
      await page.keyboard.press("F8");
      await expect(payment).toBeVisible();
    };
    await show();
    await payment.getByRole("button", { name: "Generar QR de prueba" }).click();
    await expect(
      payment.getByText("Cobro pendiente de verificación"),
    ).toBeVisible();
    const attempt = (await stats()).attempts[0]!;
    const target = { orderId, intentId: attempt };
    await expect(
      page.evaluate((t) => window.gastronomy.cancelQr!(t), {
        ...target,
        recoverId: "ORDUNRELATED",
      }),
    ).rejects.toThrow(/Consultá/);
    expect((await stats()).cancels).toBe(0);
    await show();
    const check = payment.getByRole("button", { name: "Consultar estado" });
    await check.click();
    const image = payment.getByRole("img", { name: /QR de Mercado Pago/ });
    await expect(image).toBeVisible();
    expect((await stats()).attempts).toEqual([attempt, attempt]);
    await payment.getByRole("button", { name: "Minimizar cobro" }).click();
    await expect(payment).toBeHidden();
    await page.getByRole("navigation", { name: "Operaciones abiertas" })
      .getByRole("button", { name: /Prueba QR local.*Por cobrar/ }).click();
    await expect(image).toBeVisible();
    expect((await stats()).attempts).toEqual([attempt, attempt]);
    expect(await balance()).toBe(0);
    await payment.screenshot({ path: info.outputPath("qr-prueba.png") });
    await setState("approved");
    await expect(payment.getByText(/Prueba aprobada/)).toBeVisible({
      timeout: 15000,
    });
    expect(await balance()).toBe(0);
    await payment
      .getByRole("button", { name: "Volver a medios de pago" })
      .click();
    await payment.getByRole("button", { name: "Generar QR de prueba" }).click();
    await expect(image).toBeVisible();
    await payment.getByRole("button", { name: "Cancelar QR" }).click();
    await payment
      .getByRole("button", { name: "Confirmar cancelación del QR" })
      .click();
    await expect(payment.getByRole("alert")).toContainText(
      "aún no confirmó la cancelación",
    );
    await expect(image).toHaveCount(0);
    await expect(
      payment.getByRole("button", { name: "Cancelar QR" }),
    ).toHaveCount(0);
    await expect(
      payment.getByRole("button", { name: "Usar Efectivo" }),
    ).toHaveCount(0);
    await setState("canceled");
    await check.click();
    await expect(payment.getByText("QR cancelado")).toBeVisible();
    expect((await stats()).cancels).toBe(1);
    expect(await balance()).toBe(0);

    // Fake production-shaped token and responses remain inside the isolated fetch stub.
    await expect(
      page.evaluate(() =>
        window.gastronomy.configureQr!({
          enabled: true,
          test: false,
          posId: "LOCAL1",
        }),
      ),
    ).rejects.toThrow(/dinero real/);
    await expect(
      page.evaluate(() =>
        window.gastronomy.configureQr!({
          enabled: true,
          test: false,
          posId: "LOCAL1",
          confirmLive: true,
          token: "APP_USR-" + "X".repeat(32),
        }),
      ),
    ).rejects.toThrow(/entorno elegido/);
    await page.evaluate(() =>
      window.gastronomy.configureQr!({
        enabled: true,
        test: false,
        posId: "LOCAL1",
        confirmLive: true,
        token: "APP_USR-" + "Q".repeat(32),
      }),
    );
    await show();
    await payment.getByRole("button", { name: /Generar QR por/ }).click();
    await expect(image).toBeVisible();
    await setState("wrong");
    await expect(payment.getByRole("alert")).toContainText("no coincide", {
      timeout: 15000,
    });
    expect(await balance()).toBe(0);
    await setState("approved");
    await check.click();
    await expect(
      payment.getByText("Pago acreditado y registrado"),
    ).toBeVisible();
    expect(await balance()).toBe(order.totalMinor);
    const paid = (await stats()).attempts.at(-1)!;
    const gets = (await stats()).getCount;
    await page.evaluate((t) => window.gastronomy.checkQr!(t), {
      orderId,
      intentId: paid,
    });
    expect((await stats()).getCount).toBe(gets);
    expect(await balance()).toBe(order.totalMinor);
    await page.reload();
    await page
      .getByRole("link", { name: "Configuración", exact: true })
      .click();
    await page.getByRole("button", { name: "Gestionar QR" }).click();
    await expect(
      settings.getByText("Por liquidar", { exact: true }),
    ).toBeVisible();
    const input = settings.getByLabel("Revisar CSV de Liquidaciones");
    const confirm = settings.getByRole("button", {
      name: "Confirmar conciliación",
    });
    const view = settings.getByRole("status");
    const stamp = new Date().toISOString();
    const localRelease = () =>
      page.evaluate(
        async (id) =>
          (await window.gastronomy.qrPanel!()).intents.find((i) => i.id === id)
            ?.releasedAt,
        paid,
      );
    const report = {
      name: "liquidaciones.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(
        [
          "DATE;SOURCE_ID;EXTERNAL_REFERENCE;RECORD_TYPE;DESCRIPTION;NET_CREDIT_AMOUNT;NET_DEBIT_AMOUNT;GROSS_AMOUNT;CURRENCY",
          [
            stamp,
            "50001",
            attempt,
            "release",
            "payment",
            "10",
            "0",
            "12",
            "ARS",
          ].join(";"),
          [
            stamp,
            "50003",
            paid,
            "release",
            "payment",
            (order.totalMinor / 100 - 2).toFixed(2),
            "0",
            (order.totalMinor / 100).toFixed(2),
            "ARS",
          ].join(";"),
          ";;;total;;100;0;100;ARS",
        ].join("\r\n"),
      ),
    };
    await input.setInputFiles({
      ...report,
      buffer: Buffer.concat([
        report.buffer,
        Buffer.from(
          "\r\n" +
            [
              stamp,
              "50003",
              paid,
              "release",
              "payment",
              "0",
              "2",
              "0",
              "ARS",
            ].join(";"),
        ),
      ]),
    });
    await expect(view).toContainText("Para revisar: 1");
    await expect(confirm).toHaveCount(0);
    expect(await localRelease()).toBeNull();
    await input.setInputFiles(report);
    await expect(view).toContainText("Para conciliar: 1");
    await expect(view).toContainText("Sin pago coincidente: 1");
    await expect(view).toContainText("Otros movimientos: 1");
    await expect(view).toContainText(/Bruto .*Neto .*Diferencia/);
    expect(await localRelease()).toBeNull();
    await settings.screenshot({ path: info.outputPath("vista-previa.png") });
    await settings
      .getByRole("button", { name: "Descartar", exact: true })
      .click();
    await expect(confirm).toHaveCount(0);
    expect(await localRelease()).toBeNull();
    await input.setInputFiles(report);
    await confirm.click();
    await expect(settings.getByRole("status")).toContainText("conciliadas: 1");
    expect(await localRelease()).toBe(stamp);
    await expect(settings.getByText(/Liquidado ·/)).toBeVisible();
    await input.setInputFiles(report);
    await expect(settings.getByRole("status")).toContainText("Repetidas: 1");
    await expect(confirm).toHaveCount(0);
    expect(await localRelease()).toBe(stamp);
    await settings.getByRole("button", { name: "Cerrar vista previa" }).click();
    await settings.getByRole("switch").click();
    await settings.getByRole("button", { name: "Guardar QR" }).click();
    await expect(settings.getByRole("status")).toContainText("desactivado");
    expect(await apiMode()).toBeUndefined();
    await settings.screenshot({ path: info.outputPath("conciliacion.png") });
    expect(await balance()).toBe(order.totalMinor);
  } finally {
    try {
      await electron?.close();
    } finally {
      if (
        dirname(resolve(profile)) !== resolve(tmpdir()) ||
        !basename(profile).startsWith(prefix)
      )
        throw Error("Perfil incorrecto");
      await rm(profile, {
        recursive: true,
        force: true,
        maxRetries: 5,
        retryDelay: 250,
      });
    }
  }
});
