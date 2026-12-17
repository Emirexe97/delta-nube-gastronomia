import { expect, test, type ElectronApplication } from "@playwright/test";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { launchConfiguredPos } from "./pos-fixture";

const prefix = "gastronomy-last-unit-";
const hash = (value: string) =>
  createHash("sha256").update(value).digest("hex");

for (const scenario of ["simultáneos", "mesa primero"] as const) {
  test(`web, mesa y llamada disputan la última unidad sin duplicar cobros: ${scenario}`, async ({}, info) => {
    test.setTimeout(120_000);
    const { createOrdersServer } =
      await import("../../apps/orders-service/dist/server.js");
    const profile = await mkdtemp(join(tmpdir(), prefix));
    const receive = randomBytes(32).toString("hex");
    const submit = randomBytes(32).toString("hex");
    const installationId = randomUUID();
    const remote = createOrdersServer({
      dbPath: join(profile, "orders-qa.sqlite"),
      stores: [
        {
          id: "rush-qa",
          receiveInstallationId: installationId,
          receiveTokenHash: hash(receive),
          whatsappNumber: "5491111111111",
          sites: [{ id: "carta-qa", submitTokenHash: hash(submit) }],
        },
      ],
    });
    let app: ElectronApplication | undefined;
    try {
      await new Promise<void>((ok, fail) => {
        remote.server.once("error", fail);
        remote.server.listen(0, "127.0.0.1", ok);
      });
      const address = remote.server.address();
      if (!address || typeof address === "string")
        throw new Error("Falta el puerto de prueba local");
      const origin = "http://127.0.0.1:" + address.port;
      await writeFile(
        join(profile, "license-state.json"),
        JSON.stringify({
          schema: 1,
          installationId,
          token: null,
          lastTrustedTime: 0,
          maxSeenWallClock: Date.now(),
          lastVerifiedAt: null,
          revision: 0,
        }),
      );
      app = await launchConfiguredPos({
        args: [
          "apps/desktop-shell",
          "--disable-background-networking",
          "--user-data-dir=" + profile,
        ],
        env: {
          ...process.env,
          GASTRONOMY_WEB_ORDERS_URL: origin,
          GASTRONOMY_WEB_ORDERS_STORE_ID: "rush-qa",
          GASTRONOMY_WEB_ORDERS_TOKEN: receive,
          GASTRONOMY_WEB_PROVISION_URL: origin,
          GASTRONOMY_WAITER_PROVISION_URL: origin,
        },
      });
      const page = await app.firstWindow();
      const setup = await page.evaluate(async () => {
        const api = window.gastronomy;
        await api.saveSettings({
          ...(await api.bootstrap()).settings,
          stockEnabled: true,
        });
        const category = await api.createCategory({
          name: "Hamburguesas QA",
          stockControlEnabled: true,
        });
        const create = (name: string, stockMinor: number, baseMinor: number) =>
          api.createProduct({
            name,
            categoryId: category.id,
            stockMinor,
            prices: [],
            priceBook: { baseMinor, overrides: {} },
          });
        const burger = await create("Hamburguesa clásica", 1000, 650000);
        const other = await create("Hamburguesa doble", 2000, 730000);
        const paused = await create("Hamburguesa de pollo", 3000, 680000);
        await api.setWebPublication({ productId: burger.id, enabled: true });
        await api.setWebPublication({ productId: other.id, enabled: true });
        await api.setWebPublication({ productId: paused.id, enabled: true });
        await api.setWebSnooze({ productId: paused.id, paused: true });
        const shift = await api.openCashSession({
          openingAmountMinor: 1000000,
        });
        const table = await api.ensureTable({ number: 6 });
        const mesa = await api.createOrder({
          type: "DINE_IN",
          tableId: table.id,
        });
        const phone = await api.createOrder({ type: "TAKEAWAY" });
        await api.updateOrderIntake({
          orderId: phone.id,
          revision: 0,
          action: "EDIT",
          channel: "PHONE",
          fields: {
            type: "TAKEAWAY",
            customerName: "Llamada QA",
            customerPhone: "1155550422",
          },
        });
        for (const order of [mesa, phone])
          await api.addOrderItem({ orderId: order.id, productId: burger.id });
        return {
          product: burger.id,
          name: burger.name,
          alternative: other.id,
          mesa: mesa.id,
          llamada: phone.id,
          cash: shift.id,
        };
      });
      const quantityOnline = async () => {
        await page.evaluate(() => window.gastronomy.retryWebSync());
        const response = await fetch(origin + "/v1/web-catalog", {
          headers: { authorization: "Bearer " + submit },
        });
        if (!response.ok) return null;
        const { snapshot } = await response.json();
        if (
          !snapshot.products.some(
            (p: { productRef: string }) => p.productRef === setup.alternative,
          )
        )
          return null;
        return (
          snapshot.products.find(
            (p: { productRef: string }) => p.productRef === setup.product,
          )?.availableQuantity ?? 0
        );
      };
      await expect.poll(quantityOnline, { timeout: 20000 }).toBe(1);
      const post = (key: string) =>
        fetch(origin + "/v1/web-orders", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            authorization: "Bearer " + submit,
            "idempotency-key": key,
            "x-require-published-catalog": "true",
          },
          body: JSON.stringify({
            schemaVersion: 1,
            currency: "ARS",
            paymentMethod: "CASH",
            deliveryFeeMinor: 0,
            customer: { name: "Web QA", phone: "1155550423" },
            fulfillment: { type: "TAKEAWAY" },
            items: [
              {
                productRef: setup.product,
                name: setup.name,
                quantity: 1,
                unitPriceMinor: 650000,
                notes: "Sin cebolla",
              },
            ],
          }),
        });
      const key = randomUUID();
      const submitted = await post(key);
      expect(submitted.status).toBe(201);
      const webId = (await submitted.json()).order.id;
      expect((await (await post(key)).json()).order.id).toBe(webId);
      await expect
        .poll(
          async () =>
            page.evaluate(async () => {
              await window.gastronomy.retryWebSync();
              return (await window.gastronomy.listWebOrders()).length;
            }),
          { timeout: 20000 },
        )
        .toBe(1);

      const race = await page.evaluate(
        async ({ setup, webId, scenario }) => {
          const api = window.gastronomy;
          const [entry] = await api.listWebOrders();
          const web = {
            id: webId,
            revision: entry!.revision,
            expectedTotalMinor: 650000,
          };
          const table = {
            orderId: setup.mesa,
            idempotencyKey: crypto.randomUUID(),
          };
          const phone = {
            orderId: setup.llamada,
            idempotencyKey: crypto.randomUUID(),
          };
          const channels = ["mesa", "llamada", "web"] as const;
          const actions = {
            mesa: () => api.confirmOrder(table),
            llamada: () => api.confirmOrder(phone),
            web: async () => (await api.confirmWebOrder(web)).order,
          };
          // Exercise contention in a single turn, then cover the web review UI
          // deterministically even on machines where web wins every IPC race.
          const run = async (tableFirst = false) => {
            const results = tableFirst
              ? [
                  ...(await Promise.allSettled([actions.mesa()])),
                  ...(await Promise.allSettled([
                    actions.llamada(),
                    actions.web(),
                  ])),
                ]
              : await Promise.allSettled(
                  channels.map((channel) => actions[channel]()),
                );
            return results.map((result, i) =>
              result.status === "fulfilled"
                ? { channel: channels[i]!, id: result.value.id, error: null }
                : {
                    channel: channels[i]!,
                    id: null,
                    error: String(result.reason),
                  },
            );
          };
          const first = await run(scenario === "mesa primero");
          const retry = await run();
          const state = await api.bootstrap();
          return {
            first,
            retry,
            stock: state.products.find((p) => p.id === setup.product)
              ?.stockMinor,
            confirmed: state.orders.filter(
              (order) => order.lifecycleStatus === "CONFIRMED",
            ).length,
            payments: state.orders.reduce(
              (total, order) => total + order.payments.length,
              0,
            ),
            jobs: state.printJobs.length,
          };
        },
        { setup, webId, scenario },
      );
      expect(race).toMatchObject({
        stock: 0,
        confirmed: 1,
        payments: 0,
        jobs: 0,
      });
      expect(race.retry).toEqual(race.first);
      const winners = race.first.filter((result) => result.id);
      const losers = race.first.filter((result) => !result.id);
      expect(winners).toHaveLength(1);
      expect(losers).toHaveLength(2);
      for (const lost of losers)
        expect(lost.error).toMatch(/stock insuficiente/i);
      const winner = winners[0]!;
      if (scenario === "mesa primero") expect(winner.channel).toBe("mesa");
      await expect.poll(quantityOnline, { timeout: 20000 }).toBe(0);
      const stale = await post(randomUUID());
      expect(stale.status).toBe(409);
      expect((await stale.json()).error).toBe("catalog_changed");

      for (const { channel } of losers) {
        await page.reload();
        if (channel === "mesa") {
          await page.getByRole("link", { name: "Salón", exact: true }).click();
          await page
            .getByRole("button", {
              name: "Abrir pedido de mesa 6",
              exact: true,
            })
            .click();
        } else {
          await page
            .getByRole("link", { name: "Pedidos", exact: true })
            .click();
          if (channel === "web") {
            await page.getByRole("tab", { name: /Pedidos web/ }).click();
            await page.getByRole("button", { name: /Web QA/ }).click();
          } else {
            await page.getByRole("tab", { name: /Llamada QA/ }).click();
          }
        }
        const choices = page.getByRole("region", {
          name: "Alternativas por falta de stock",
        });
        await expect(choices).toContainText("Agotado · Hamburguesa clásica");
        const option = choices.getByRole("button", {
          name: /Hamburguesa doble.*7.300/,
        });
        await expect(option).toBeVisible();
        if (channel === "web")
          await expect(choices).not.toContainText("Hamburguesa de pollo");
        else await expect(choices).toContainText("Hamburguesa de pollo");
        await option.scrollIntoViewIfNeeded();
        await page.screenshot({
          path: info.outputPath(channel + "-alternativa.png"),
          animations: "disabled",
        });
        await option.click();
        if (channel === "web") {
          await expect(
            page.getByLabel("Producto POS para artículo 1"),
          ).toHaveValue(setup.alternative);
          await expect(page.getByLabel("Nota artículo 1")).toHaveValue(
            "Sin cebolla",
          );
          await expect(choices).toHaveCount(0);
          await expect(
            page
              .locator(".wb-metric")
              .filter({ hasText: "Total con precios POS" }),
          ).toContainText("7.300");
          await expect(
            page.locator(".wb-metric").filter({ hasText: "Original web" }),
          ).toContainText("6.500");
          if (scenario === "mesa primero") {
            await page
              .getByRole("button", { name: "Guardar borrador" })
              .click();
            await expect(
              page.getByText(
                /Borrador guardado\. El pedido todavía no está confirmado/,
              ),
            ).toBeVisible();
          }
        } else {
          await expect(
            page.getByPlaceholder(/Código, nombre, categoría/),
          ).toHaveValue("Hamburguesa doble");
        }
      }
      const result = await page.evaluate(
        async ({ setup, winner }) => {
          const api = window.gastronomy;
          const before = await api.bootstrap();
          const [entry] = await api.listWebOrders();
          const charge = {
            orderId: winner.id!,
            cashSessionId: setup.cash,
            finalStatus: "DELIVERED" as const,
            payments: [{ methodCode: "CASH", amountMinor: 650000 }],
            idempotencyKey: crypto.randomUUID(),
          };
          const receipt = await api.completeOrder(charge);
          const retry = await api.completeOrder(charge);
          return {
            original: entry!.original.submission.items[0]!.productRef,
            saved: entry!.draft.items[0]!.productRef,
            status: entry!.status,
            webCount: (await api.listWebOrders()).length,
            localDrafts: before.orders
              .filter((o) => o.lifecycleStatus === "DRAFT")
              .map((o) => o.items[0]?.productId),
            paymentCount: receipt.payments.length,
            samePayment: receipt.payments[0]?.id === retry.payments[0]?.id,
            stock: before.products.find((p) => p.id === setup.product)
              ?.stockMinor,
            otherStock: before.products.find((p) => p.id === setup.alternative)
              ?.stockMinor,
          };
        },
        { setup, winner },
      );
      expect(result).toEqual({
        original: setup.product,
        saved: scenario === "mesa primero" ? setup.alternative : setup.product,
        webCount: 1,
        status: winner.channel === "web" ? "CONFIRMED" : "PENDING",
        localDrafts: losers
          .filter((r) => r.channel !== "web")
          .map(() => setup.product),
        stock: 0,
        otherStock: 2000,
        paymentCount: 1,
        samePayment: true,
      });
      // The two customers decline their alternatives. Resolve explicitly before counting the drawer.
      const closing = await page.evaluate(async () => {
        const api = window.gastronomy;
        for (const order of (await api.bootstrap()).orders)
          if (order.lifecycleStatus === "DRAFT")
            await api.discardDraftOrder({ orderId: order.id });
        for (const entry of await api.listWebOrders())
          if (entry.status === "PENDING")
            await api.rejectWebOrder({
              id: entry.original.id,
              revision: entry.revision,
              reason: "Cliente QA no acepta el cambio",
            });
        return api.closeCashSession({
          countedAmountMinor: 1650000,
          closingFloatAmountMinor: 1000000,
        });
      });
      expect(closing).toMatchObject({
        salesTotalMinor: 650000,
        differenceMinor: 0,
      });
      await writeFile(
        info.outputPath("ultima-unidad.json"),
        JSON.stringify(
          {
            scenario,
            environment: "POS aislado y servidor de pedidos local",
            winner: winner.channel,
            shortagesWithAlternative: losers.map((r) => r.channel),
            initialUnits: 1,
            remainingUnits: result.stock,
            otherProductUntouched: true,
            payments: result.paymentCount,
            sameReceiptOnRetry: result.samePayment,
            salesARS: closing.salesTotalMinor! / 100,
            differenceARS: closing.differenceMinor! / 100,
            staleCheckoutRejected: true,
          },
          null,
          2,
        ),
      );
    } finally {
      try {
        await app?.close();
      } finally {
        await remote.close();
        if (
          dirname(resolve(profile)) !== resolve(tmpdir()) ||
          !basename(profile).startsWith(prefix)
        )
          throw new Error("Perfil fuera del directorio temporal de prueba");
        await rm(profile, { recursive: true, force: true, maxRetries: 5 });
      }
    }
  });
}
