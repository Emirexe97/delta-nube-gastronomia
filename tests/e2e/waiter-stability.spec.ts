import { test, expect, type Page } from "@playwright/test";
import { createServer } from "node:http";
import { once } from "node:events";
import { sampleState } from "./waiter-session-fixture";

type Rpc = { method: string; params?: Record<string, unknown> };

test.use({ viewport: { width: 360, height: 760 }, hasTouch: true });

// Real, isolated HTTP origin. Fail only RPCs, not the application shell:
// a reload while the POS is unavailable must not depend on a running POS.
async function stabilityFixture(page: Page) {
  const { waiterHtml } =
    await import("../../apps/orders-service/dist/waiter-page.js");
  const state = sampleState();
  const control = {
    stateDown: false,
    tableDown: false,
    submit: "recorded" as "recorded" | "pending" | "uncertain",
    resolved: false,
    heartbeat: false,
    heartbeatDown: false,
    revoked: false,
  };
  const calls: Rpc[] = [];
  const server = createServer(async (req, res) => {
    const path = new URL(req.url ?? "/", "http://localhost").pathname;
    const json = (value: unknown, status = 200) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(value));
    };
    if (path === "/waiter") {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(waiterHtml);
      return;
    }
    if (path === "/v1/waiter/rpc" && req.method === "POST") {
      let body = "";
      for await (const chunk of req) body += chunk;
      const call = JSON.parse(body) as Rpc;
      calls.push(call);
      if (call.method === "waiter.getState" && control.revoked)
        return json({ error: "session_revoked", sessionStatus: "ended" }, 401);
      if (
        (call.method === "waiter.getState" && control.stateDown) ||
        (call.method === "waiter.getTable" && control.tableDown) ||
        (call.method === "waiter.heartbeat" && control.heartbeatDown) ||
        (call.method === "waiter.submitBatch" && control.submit === "uncertain")
      )
        return json({ error: "offline" }, 503);
      return json({ requestId: "r" + calls.length }, 202);
    }
    if (path.startsWith("/v1/waiter/requests/")) {
      const call = calls[Number(path.split("/").at(-1)?.slice(1)) - 1];
      if (!call) return json({ error: "not_found" }, 404);
      let result: unknown;
      if (call.method === "waiter.getState")
        result = { ...state, waiterHeartbeat: control.heartbeat };
      else if (call.method === "waiter.heartbeat")
        result = {
          cashSessionId: state.cashSessionId,
          waiterId: state.waiter.id,
          serverNow: new Date().toISOString(),
        };
      else if (call.method === "waiter.getTable") {
        const id = String(call.params?.tableId);
        const table = state.tables.find((t) => t.id === id);
        if (!table)
          return json({ status: "failed", error: { code: "not_found" } });
        result = {
          tableId: id,
          orderId: table.openOrderId,
          items: [],
          canPrint: true,
          canReprint: false,
        };
      } else if (
        call.method === "waiter.submitBatch" ||
        call.method === "waiter.getBatch"
      ) {
        const submission =
          call.method === "waiter.submitBatch"
            ? call
            : calls.find(
                (c) =>
                  c.method === "waiter.submitBatch" &&
                  c.params?.requestId === call.params?.requestId,
              );
        if (!submission) return json({ error: "not_found" }, 404);
        const lines = submission.params?.lines as { lineId: string }[];
        result = {
          requestId: submission.params?.requestId,
          orderId: state.tables.find((t) => t.id === submission.params?.tableId)
            ?.openOrderId,
          status:
            control.submit === "recorded" || control.resolved
              ? "RECORDED"
              : "PENDING_REVIEW",
          acceptedLineIds:
            control.submit === "recorded" || control.resolved
              ? lines.map((l) => l.lineId)
              : [],
        };
      } else return json({ error: "unexpected_rpc" }, 500);
      return json({ status: "completed", result });
    }
    return json({ error: "unexpected_request" }, 404);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string")
    throw new Error("Missing test port");
  await page.addInitScript(() => {
    // Do not reseed credentials on reload after an explicit session end.
    if (!sessionStorage.getItem("stability:initialized")) {
      sessionStorage.setItem("stability:initialized", "1");
      sessionStorage.setItem("waiter:tenant:v1", "test-tenant");
      sessionStorage.setItem("waiter:terminal:v1", "test-terminal");
      sessionStorage.setItem("waiter:session:v1", "test-token");
    }
  });
  await page.goto("http://127.0.0.1:" + address.port + "/waiter");
  await expect(page.locator("#tableNumber")).toBeVisible();
  return {
    state,
    control,
    calls,
    close: async () => {
      await page.close();
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

async function openTable(page: Page, number: number) {
  await page.locator("#tableNumber").fill(String(number));
  await page.locator("#tableNumber").press("Enter");
  await expect(page.locator("#menuCard")).toBeVisible();
}
async function addDish(page: Page) {
  await page.locator(".product-name").filter({ hasText: "Milanesa" }).click();
}
async function reviewWithoutPrint(page: Page) {
  await page.locator("#reviewOrder").click();
  await page.locator("#changePrint").click();
  await page.locator("#scopeNone").click();
}
async function queueOffline(page: Page) {
  page.once("dialog", (dialog) => void dialog.accept());
  await page.locator("#queueOffline").click();
  // The dialog authorizes the send. Only the receipt confirms the cross-tab
  // lock was acquired and the intent was durably stored before a reload.
  await expect(page.locator("#pendingTitle")).toHaveText(
    "Guardado en este teléfono",
  );
  await expect(page.locator("#undoOffline")).toBeVisible();
}

test.describe("Estabilidad de Modo Mozo", () => {
  test("un 503 al consultar mesa marca sin conexión y recupera sin intervención", async ({
    page,
  }) => {
    const f = await stabilityFixture(page);
    try {
      await expect(
        page.locator('#connection[data-state="online"]'),
      ).toBeVisible();
      f.control.tableDown = true;
      await page.locator("#tableNumber").fill("4");
      await page.locator("#tableNumber").press("Enter");
      await expect
        .poll(() => f.calls.some((c) => c.method === "waiter.getTable"))
        .toBe(true);
      await expect(
        page.locator('#connection[data-state="online"]'),
      ).toHaveCount(0);
      f.control.tableDown = false;
      await expect(
        page.locator('#connection[data-state="online"]'),
      ).toBeVisible({ timeout: 30000 });
      await expect(page.locator("#menuCard")).toBeVisible({ timeout: 30000 });
      expect(
        f.calls.filter((c) => c.method === "waiter.submitBatch"),
      ).toHaveLength(0);
      await expect(page.locator("#pairForm")).toBeHidden();
    } finally {
      await f.close();
    }
  });

  test("reabre la carta vinculada sin PIN y conserva borradores al cambiar mesa sin red", async ({
    page,
  }) => {
    const f = await stabilityFixture(page);
    try {
      await openTable(page, 4);
      await addDish(page);
      await page.locator("#stageBack").click();
      await expect(page.locator("#tableChooser")).toBeVisible();
      f.control.stateDown = true;
      f.control.tableDown = true;
      await page.reload();
      await expect(
        page.locator('#connection[data-state="offline"]'),
      ).toBeVisible();
      await expect(page.locator("#pairForm")).toBeHidden();
      await openTable(page, 4);
      await page.locator("#reviewOrder").click();
      await expect(page.locator("#draftUnits")).toHaveText("1 unidad");
      await page.locator("#parkDraft").click();
      await openTable(page, 5);
      await addDish(page);
      await page.locator("#reviewOrder").click();
      await expect(page.locator("#draftUnits")).toHaveText("1 unidad");
      await page.locator("#parkDraft").click();
      await openTable(page, 4);
      await page.locator("#reviewOrder").click();
      await expect(page.locator("#draftUnits")).toHaveText("1 unidad");
      expect(
        f.calls.filter((c) => c.method === "waiter.submitBatch"),
      ).toHaveLength(0);
    } finally {
      await f.close();
    }
  });

  for (const outcome of ["pending", "uncertain"] as const) {
    test(
      outcome +
        ": permite preparar otra mesa y recuperar sin duplicar ni borrar su borrador",
      async ({ page }) => {
        const f = await stabilityFixture(page);
        try {
          f.control.submit = outcome;
          await openTable(page, 4);
          await addDish(page);
          await reviewWithoutPrint(page);
          await page.locator("#confirmOnly").click();
          await expect
            .poll(
              () =>
                f.calls.filter((c) => c.method === "waiter.submitBatch").length,
            )
            .toBe(1);
          await expect(page.locator("#stageBack")).toBeVisible();
          await page.locator("#stageBack").click();
          await expect(page.locator("#resumePending")).toBeVisible();
          await openTable(page, 5);
          await addDish(page);
          await addDish(page);
          await page.locator("#stageBack").click();
          await expect(page.locator("#tableChooser")).toBeVisible();
          f.control.resolved = true;
          if (await page.locator("#resumePending").isVisible()) {
            await page.locator("#resumePending").click();
            if (await page.locator("#checkPending").isVisible())
              await page.locator("#checkPending").click();
          }
          await expect(page.locator("#resumePending")).toBeHidden({
            timeout: 30000,
          });
          await page.reload();
          await expect(
            page.locator('#connection[data-state="online"]'),
          ).toBeVisible();
          if (!(await page.locator("#tableChooser").isVisible()))
            await page.locator("#stageBack").click();
          await expect(page.locator("#tableChooser")).toBeVisible();
          await openTable(page, 5);
          await page.locator("#reviewOrder").click();
          await expect(page.locator("#draftUnits")).toHaveText("2 unidades");
          expect(
            f.calls.filter((c) => c.method === "waiter.submitBatch"),
          ).toHaveLength(1);
        } finally {
          await f.close();
        }
      },
    );
  }

  test("un borrador del turno anterior no se envía al cambiar el turno", async ({
    page,
  }) => {
    const f = await stabilityFixture(page);
    try {
      await openTable(page, 4);
      await addDish(page);
      await reviewWithoutPrint(page);
      f.state.cashSessionId = "cash-next";
      await page.reload();
      await expect(page.locator("#pairing")).toBeVisible({ timeout: 30000 });
      await expect(page.locator("#pairMessage")).toContainText(/turno/i);
      await expect(page.locator("#app")).toBeHidden();
      expect(
        f.calls.filter((c) => c.method === "waiter.submitBatch"),
      ).toHaveLength(0);
    } finally {
      await f.close();
    }
  });

  test("una sesión revocada no se restaura desde la copia offline", async ({
    page,
  }) => {
    const f = await stabilityFixture(page);
    try {
      await openTable(page, 4);
      await addDish(page);
      f.control.revoked = true;
      await page.reload();
      await expect(page.locator("#pairing")).toBeVisible({ timeout: 30000 });
      await expect(page.locator("#app")).toBeHidden();
      expect(
        f.calls.filter((c) => c.method === "waiter.submitBatch"),
      ).toHaveLength(0);
    } finally {
      await f.close();
    }
  });

  for (const changeShift of [false, true]) {
    test(
      "cola offline explícita · " +
        (changeShift
          ? "no envía tras cambio de turno"
          : "envía una vez al reconectar"),
      async ({ page }) => {
        const f = await stabilityFixture(page);
        try {
          await openTable(page, 4);
          await addDish(page);
          await reviewWithoutPrint(page);
          f.control.stateDown = true;
          f.control.tableDown = true;
          await page.evaluate(() => window.dispatchEvent(new Event("offline")));
          await expect(
            page.locator('#connection[data-state="offline"]'),
          ).toBeVisible();
          expect(
            f.calls.filter((c) => c.method === "waiter.submitBatch"),
          ).toHaveLength(0);
          await queueOffline(page);
          expect(
            f.calls.filter((c) => c.method === "waiter.submitBatch"),
          ).toHaveLength(0);
          if (changeShift) f.state.cashSessionId = "cash-next";
          f.control.stateDown = false;
          f.control.tableDown = false;
          await page.evaluate(() => window.dispatchEvent(new Event("online")));
          if (changeShift) {
            await expect(page.locator("#pairing")).toBeVisible({
              timeout: 30000,
            });
            await expect(page.locator("#app")).toBeHidden();
            // A later reconnect must not replay the old shift's queued order.
            await page.waitForTimeout(4000);
            expect(
              f.calls.filter((c) => c.method === "waiter.submitBatch"),
            ).toHaveLength(0);
          } else {
            await expect
              .poll(
                () =>
                  f.calls.filter((c) => c.method === "waiter.submitBatch")
                    .length,
                { timeout: 30000 },
              )
              .toBe(1);
            await expect(page.locator("#printStatus")).toContainText(
              "registrado",
              { timeout: 30000 },
            );
            await page.waitForTimeout(4000);
            expect(
              f.calls.filter((c) => c.method === "waiter.submitBatch"),
            ).toHaveLength(1);
          }
        } finally {
          await f.close();
        }
      },
    );
  }

  test("dos mesas encoladas offline sobreviven recarga y se envían una sola vez", async ({
    page,
  }) => {
    const f = await stabilityFixture(page);
    try {
      await openTable(page, 4);
      await addDish(page);
      await reviewWithoutPrint(page);
      f.control.stateDown = true;
      f.control.tableDown = true;
      await page.evaluate(() => window.dispatchEvent(new Event("offline")));
      await queueOffline(page);
      await expect(page.locator("#pendingCard")).toBeVisible();
      await page.locator("#stageBack").click();
      await openTable(page, 5);
      await addDish(page);
      await page.locator("#reviewOrder").click();
      await queueOffline(page);
      await page.reload();
      await expect(
        page.locator('#connection[data-state="offline"]'),
      ).toBeVisible();
      expect(
        f.calls.filter((c) => c.method === "waiter.submitBatch"),
      ).toHaveLength(0);
      f.control.stateDown = false;
      f.control.tableDown = false;
      await page.evaluate(() => window.dispatchEvent(new Event("online")));
      await expect
        .poll(
          () => f.calls.filter((c) => c.method === "waiter.submitBatch").length,
          { timeout: 30000 },
        )
        .toBe(2);
      const writes = f.calls.filter((c) => c.method === "waiter.submitBatch");
      expect(writes.map((c) => c.params?.tableId).sort()).toEqual([
        "table-other",
        "table-owned",
      ]);
      expect(new Set(writes.map((c) => c.params?.requestId)).size).toBe(2);
      await expect(page.locator("#resumePending")).toBeHidden({
        timeout: 30000,
      });
      if (await page.locator("#stageBack").isVisible())
        await page.locator("#stageBack").click();
      await expect(page.locator("#tableChooser")).toBeVisible();
      await page
        .locator("#tableFilters")
        .getByRole("button", { name: /Sin enviar/ })
        .click();
      await expect(page.locator("#draftList button, .has-draft")).toHaveCount(
        0,
      );
      await page.reload();
      await expect(
        page.locator('#connection[data-state="online"]'),
      ).toBeVisible();
      await page.waitForTimeout(4000);
      expect(
        f.calls.filter((c) => c.method === "waiter.submitBatch"),
      ).toHaveLength(2);
    } finally {
      await f.close();
    }
  });

  test("no escribe una cola offline si cambió el pedido de la mesa", async ({
    page,
  }) => {
    const f = await stabilityFixture(page);
    try {
      await openTable(page, 4);
      await addDish(page);
      await reviewWithoutPrint(page);
      f.control.stateDown = true;
      f.control.tableDown = true;
      await page.evaluate(() => window.dispatchEvent(new Event("offline")));
      await queueOffline(page);
      f.state.tables[0].openOrderId = "order-replaced";
      f.control.stateDown = false;
      f.control.tableDown = false;
      await page.evaluate(() => window.dispatchEvent(new Event("online")));
      await expect(
        page.locator('#connection[data-state="online"]'),
      ).toBeVisible({ timeout: 30000 });
      await page.waitForTimeout(5000);
      expect(
        f.calls.filter((c) => c.method === "waiter.submitBatch"),
      ).toHaveLength(0);
    } finally {
      await f.close();
    }
  });

  test("heartbeat es opcional y sólo requiere identidad y reloj", async ({
    page,
  }) => {
    const f = await stabilityFixture(page);
    try {
      expect(f.calls.some((c) => c.method === "waiter.heartbeat")).toBe(false);
      f.control.heartbeat = true;
      await page.locator("#reconnect").click();
      await expect
        .poll(() => f.calls.some((c) => c.method === "waiter.heartbeat"), {
          timeout: 30000,
        })
        .toBe(true);
      const heartbeat = f.calls.find((c) => c.method === "waiter.heartbeat");
      expect(heartbeat?.params).toEqual(
        expect.objectContaining({ pendingCount: 0 }),
      );
      await expect(
        page.locator('#connection[data-state="online"]'),
      ).toBeVisible();
      expect(
        f.calls.filter((c) => c.method === "waiter.submitBatch"),
      ).toHaveLength(0);
    } finally {
      await f.close();
    }
  });

  test("heartbeat informa las tandas pendientes sin reenviarlas", async ({
    page,
  }) => {
    const f = await stabilityFixture(page);
    try {
      f.control.submit = "pending";
      await openTable(page, 4);
      await addDish(page);
      await reviewWithoutPrint(page);
      await page.locator("#confirmOnly").click();
      await expect(page.locator("#pendingCard")).toBeVisible();
      await page.locator("#stageBack").click();
      f.control.heartbeat = true;
      await page.locator("#reconnect").click();
      await expect
        .poll(
          () =>
            f.calls.some(
              (c) =>
                c.method === "waiter.heartbeat" && c.params?.pendingCount === 1,
            ),
          { timeout: 30000 },
        )
        .toBe(true);
      expect(
        f.calls.filter((c) => c.method === "waiter.submitBatch"),
      ).toHaveLength(1);
    } finally {
      await f.close();
    }
  });

  test("una mesa enviada y aparcada no vuelve a aparecer como borrador al reabrir Mesas", async ({
    page,
  }) => {
    const f = await stabilityFixture(page);
    try {
      f.control.submit = "pending";
      await openTable(page, 4);
      await addDish(page);
      await reviewWithoutPrint(page);
      await page.locator("#confirmOnly").click();
      await expect(page.locator("#pendingTitle")).toContainText("revisión");
      await page.locator("#stageBack").click();
      await page.getByRole("button", { name: "Mesa 5", exact: true }).click();
      await expect(page.locator("#menuCard")).toBeVisible();
      await page.locator("#stageBack").click();
      f.control.resolved = true;
      await page.reload();
      await expect(page.locator("#deliveryNotice")).toContainText("registrado");
      await expect(page.locator("#resumePending")).toBeHidden();
      await openTable(page, 4);
      await expect(page.locator("#reviewOrder")).toBeDisabled();
      expect(
        f.calls.filter((c) => c.method === "waiter.submitBatch"),
      ).toHaveLength(1);
    } finally {
      await f.close();
    }
  });

  test("cancelar antes de la primera entrega conserva el borrador y no manda al reconectar", async ({
    page,
  }) => {
    const f = await stabilityFixture(page);
    try {
      await openTable(page, 4);
      await addDish(page);
      await reviewWithoutPrint(page);
      f.control.stateDown = true;
      await page.evaluate(() => window.dispatchEvent(new Event("offline")));
      await queueOffline(page);
      page.once("dialog", (dialog) => void dialog.accept());
      await page.locator("#undoOffline").click();
      await expect(page.locator("#draft")).toContainText("Milanesa");
      f.control.stateDown = false;
      await page.evaluate(() => window.dispatchEvent(new Event("online")));
      await expect(
        page.locator('#connection[data-state="online"]'),
      ).toBeVisible();
      await page.reload();
      await expect(page.locator("#draft")).toContainText("Milanesa");
      expect(
        f.calls.filter((c) => c.method === "waiter.submitBatch"),
      ).toHaveLength(0);
    } finally {
      await f.close();
    }
  });

  test("un 503 de heartbeat se recupera sin volver a vincular", async ({
    page,
  }) => {
    const f = await stabilityFixture(page);
    try {
      f.control.heartbeat = true;
      f.control.heartbeatDown = true;
      await page.locator("#reconnect").click();
      await expect
        .poll(
          () => f.calls.filter((c) => c.method === "waiter.heartbeat").length,
          { timeout: 30000 },
        )
        .toBeGreaterThan(0);
      f.control.heartbeatDown = false;
      await expect
        .poll(
          () => f.calls.filter((c) => c.method === "waiter.heartbeat").length,
          { timeout: 30000 },
        )
        .toBeGreaterThan(1);
      await expect(
        page.locator('#connection[data-state="online"]'),
      ).toBeVisible({ timeout: 30000 });
      await expect(page.locator("#pairForm")).toBeHidden();
      expect(
        f.calls.filter((c) => c.method === "waiter.submitBatch"),
      ).toHaveLength(0);
    } finally {
      await f.close();
    }
  });
});
