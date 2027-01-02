import { test, expect } from "@playwright/test";
import { createServer } from "node:http";

type IntakeOrder = {
  id: string;
  number: string;
  type: "TAKEAWAY" | "DELIVERY";
  customerNameSnapshot: string;
  customerPhoneSnapshot: string;
  deliveryAddressSnapshot: string;
  customerId: string | null;
  deliveryFeeMinor: number;
  promisedAt: null;
  scheduled: boolean;
  notes: string;
  totalMinor: number;
  createdAt: string;
  operationalStatus: string;
  lifecycleStatus: string;
  items: Array<{
    id: string;
    productNameSnapshot: string;
    quantity: number;
    lineTotalMinor: number;
    notes: string;
  }>;
  intake: {
    channel: string;
    state: "EDITING" | "WAITING";
    owner: "DESKTOP" | "MOBILE" | "FREE";
    ownerName: string;
    revision: number;
    mine: boolean;
    updatedAt: string;
  };
};

test("Modo Cajero: vincula por QR, guarda borrador, confirma una vez y recupera cliente tras recarga", async ({
  page,
}) => {
  test.setTimeout(45_000);
  const { cashierHtml } =
    await import("../../apps/orders-service/src/cashier-page.ts");
  const server = createServer((req, res) => {
    if (req.url === "/cashier") {
      res.writeHead(200, {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "no-store",
      });
      res.end(cashierHtml);
      return;
    }
    res.writeHead(404);
    res.end("Not found");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string")
    throw new Error("Missing test server address");
  const origin = `http://127.0.0.1:${address.port}`;
  const calls: Array<{ method: string; params: any }> = [];
  let order: IntakeOrder | null = null;
  let finishDetails!: () => void;
  const detailGate = new Promise<void>((resolve) => {
    finishDetails = resolve;
  });
  let lineNo = 0;
  let rpcNo = 0;

  const resultFor = ({ method, params }: { method: string; params: any }) => {
    if (method === "cashier.getState")
      return {
        cashSessionId: "cash-session-mobile",
        cashier: { id: "cashier-mobile", name: "Emir" },
        orders: order ? [structuredClone(order)] : [],
        nextOffset: null,
      };
    if (method === "cashier.getMenu")
      return {
        products: [
          {
            id: "product-pizza",
            name: "Pizza muzza e2e",
            categoryName: "Pizzas",
            code: "PIZ-E2E",
            priceMinor: 12000,
            deliveryPriceMinor: 13500,
            halfGroup: null,
          },
        ],
        modifiers: [],
        nextOffset: null,
      };
    if (method === "cashier.getCustomers") {
      const query = String(params.phone).toLowerCase();
      return {
        customers: ["rita", "1122334455", "calle 1", "calle 2"].some(
          (field) => field.includes(query),
        ) ? [
          {
            id: "customer-1",
            name: "Rita",
            phone: "1122334455",
            addresses: [
              { id: "home", label: "Casa", isDefault: true, address: "Calle 1", deliveryFeeMinor: 0 },
              { id: "office", label: "Trabajo", isDefault: false, address: "Calle 2", deliveryFeeMinor: 1500 },
            ],
            orders: [
              {
                id: "delivery-1",
                number: 74,
                summary: "Pizza",
                type: "DELIVERY",
                totalMinor: 13000,
              },
            ],
          },
        ] : [],
      };
    }
    if (method !== "cashier.command")
      throw new Error(`Unexpected RPC: ${method}`);
    const { action } = params;
    if (action === "CREATE" || action === "REPEAT") {
      if (!order || action === "REPEAT")
        order = {
          id: "order-mobile-1",
          number: "M-501",
          type: params.type || "TAKEAWAY",
          customerNameSnapshot: "",
          customerPhoneSnapshot: "",
          deliveryAddressSnapshot: "",
          customerId: null,
          deliveryFeeMinor: 0,
          promisedAt: null,
          scheduled: false,
          notes: "",
          totalMinor: 0,
          createdAt: new Date().toISOString(),
          operationalStatus: "PENDING",
          lifecycleStatus: "DRAFT",
          items: [],
          intake: {
            channel: params.channel || "PHONE",
            state: "EDITING",
            owner: "MOBILE",
            ownerName: "Emir",
            revision: 1,
            mine: true,
            updatedAt: new Date().toISOString(),
          },
        };
    }
    if (!order) throw new Error(`${action} without a draft`);
    order.type = params.type || order.type;
    order.intake.channel = params.channel || order.intake.channel;
    if (action === "DETAILS") {
      order.customerId = params.customerId ?? null;
      order.customerNameSnapshot =
        params.customerName ?? order.customerNameSnapshot;
      order.customerPhoneSnapshot =
        params.customerPhone ?? order.customerPhoneSnapshot;
      order.deliveryAddressSnapshot =
        params.deliveryAddress ?? order.deliveryAddressSnapshot;
      order.deliveryFeeMinor =
        params.deliveryFeeMinor ?? order.deliveryFeeMinor;
      order.promisedAt = params.promisedAt ?? order.promisedAt;
      order.scheduled = params.scheduled ?? order.scheduled;
      order.notes = params.notes ?? order.notes;
    } else if (action === "EDIT") {
      order.intake.state = params.state;
    } else if (action === "ADD") {
      lineNo++;
      order.items.push({
        id: `line-${lineNo}`,
        productNameSnapshot: "Pizza muzza e2e",
        quantity: params.quantity || 1,
        lineTotalMinor: 12000,
        notes: params.notes || "",
      });
      order.totalMinor += 12000 * (params.quantity || 1);
    } else if (action === "CONFIRM") {
      order.operationalStatus = "PENDING";
      order.lifecycleStatus = "CONFIRMED";
      order.intake.mine = false;
    } else if (action === "REPEAT") {
      order.customerId = params.customerId;
      order.customerNameSnapshot = "Rita";
      order.customerPhoneSnapshot = "1122334455";
      order.deliveryAddressSnapshot =
        params.customerAddressId === "office" ? "Calle 2" : "Calle 1";
      order.deliveryFeeMinor = params.customerAddressId === "office" ? 1500 : 0;
    } else if (action === "DISCARD") return { orderId: order.id };
    order.intake.revision++;
    order.intake.updatedAt = new Date().toISOString();
    return {
      orderId: order?.id || "order-mobile-1",
      printJobId: params.print ? "print-1" : undefined,
    };
  };

  await page.setViewportSize({ width: 390, height: 844 });
  await page.route("**/v1/waiter/pair", async (route) => {
    const body = route.request().postDataJSON();
    expect(body).toMatchObject({
      tenantId: "tenant-e2e",
      terminalId: "terminal-e2e",
      challengeId: "challenge-e2e",
      pin: "5731",
    });
    await route.fulfill({ status: 202, json: { requestId: "pair-mobile-1" } });
  });
  await page.route("**/v1/waiter/pair/**", async (route) =>
    route.fulfill({
      json: {
        status: "completed",
        result: { sessionToken: "cashier-session-token" },
      },
      headers: {
        "set-cookie": `waiter_session=${"A".repeat(48)}; Path=/v1/waiter; HttpOnly; SameSite=Strict`,
      },
    }),
  );
  await page.route("**/v1/waiter/rpc", async (route) => {
    const { method, params } = route.request().postDataJSON();
    calls.push({ method, params });
    await route.fulfill({ status: 202, json: { requestId: `rpc-${++rpcNo}` } });
  });
  await page.route("**/v1/waiter/requests/**", async (route) => {
    const url = new URL(route.request().url());
    const requestId = url.pathname.split("/").pop()!;
    const rpcIndex = Number(requestId.replace("rpc-", "")) - 1;
    const call = calls[rpcIndex];
    if (!call)
      return route.fulfill({
        status: 404,
        json: { error: { code: "not_found" } },
      });
    if (call.params.action === "DETAILS") await detailGate;
    await route.fulfill({
      json: { status: "completed", result: resultFor(call) },
    });
  });

  try {
    await page.goto(
      `${origin}/cashier#tenant=tenant-e2e&terminal=terminal-e2e&challenge=challenge-e2e`,
    );
    await page.locator("#pin").fill("5731");
    await page.locator("#pairSubmit").click();
    await expect(page.locator("#app")).toBeVisible();
    await expect(page.locator("#pin")).toBeHidden();
    expect(await page.evaluate(() => location.hash)).toBe("");

    await page.locator("#tabNew").click();
    await expect(page.locator("#composer")).toBeVisible();
    // A blank form is local; start with a product, then assign the customer.
    expect(
      calls.filter(
        (c) => c.method === "cashier.command" && c.params.action === "CREATE",
      ),
    ).toHaveLength(0);
    await expect(page.locator("#customerPanel")).toBeHidden();
    await page.locator("#search").fill("Pizza muzza");
    await page.locator('[data-product="0"]').click();
    await page.locator("#addItem").click();
    await expect(page.locator("#draft")).toContainText("Pizza muzza e2e");
    await page.locator("#confirmOnly").click();
    await expect(page.locator("#customerPanel")).toBeVisible();
    await expect(page.locator("#customerHint")).toBeVisible();
    expect(calls.filter(c => c.params.action === "CONFIRM")).toHaveLength(0);
    await page.locator("#closeCustomer").click();
    await expect(page.locator("#customerPanel")).toBeHidden();
    await page.locator("#assignCustomer").click();
    await page.locator("#customerName").fill("Cliente Móvil E2E");
    await page.locator("#customerPhone").fill("11 5555");
    await expect(page.locator("#draft")).toContainText("Pizza muzza e2e");
    await expect
      .poll(() => calls.some((c) => c.params.action === "DETAILS"), {
        timeout: 7500,
      })
      .toBe(true);
    await expect(page.locator("#customerPhone")).toBeFocused();
    await page.locator("#customerPhone").pressSequentially(" 0101");
    finishDetails();
    await expect(page.locator("#draft")).toContainText("Pizza muzza e2e");
    await expect
      .poll(
        () =>
          calls.filter(
            (c) => c.method === "cashier.command" && c.params.action === "ADD",
          ).length,
      )
      .toBe(1);
    await expect
      .poll(
        () =>
          calls.filter(
            (c) =>
              c.method === "cashier.command" && c.params.action === "CREATE",
          ).length,
      )
      .toBe(1);

    await page.locator("#saveDraft").click();
    await expect(page.locator("#orders .pill")).toHaveText("En espera");
    // Simulate a mobile browser soft refresh before confirmation. Server-side draft ownership
    // and details must restore the exact customer without replaying CREATE or ADD.
    await page.reload();
    await expect(page.locator("#app")).toBeVisible();
    await page.getByRole("button", { name: "Retomar pedido", exact: true }).click();
    if (await page.locator("#customerPanel").isHidden()) await page.locator("#assignCustomer").click();
    if (await page.locator("#customerName").isHidden())
      await page.locator("#editCustomer").click();
    await expect(page.locator("#customerName")).toHaveValue(
      "Cliente Móvil E2E",
    );
    await expect(page.locator("#customerPhone")).toHaveValue("11 5555 0101");
    await expect(page.locator("#draft")).toContainText("Pizza muzza e2e");
    expect
      .soft(
        calls
          .filter((c) => c.params.action === "EDIT")
          .map((c) => c.params.state),
      )
      .toEqual(["WAITING", "EDITING"]);
    expect(
      calls.filter(
        (c) => c.method === "cashier.command" && c.params.action === "CREATE",
      ),
    ).toHaveLength(1);
    expect(
      calls.filter(
        (c) => c.method === "cashier.command" && c.params.action === "ADD",
      ),
    ).toHaveLength(1);

    await page.locator("#confirmOnly").click();
    await expect
      .poll(
        () =>
          calls.filter(
            (c) =>
              c.method === "cashier.command" && c.params.action === "CONFIRM",
          ).length,
      )
      .toBe(1);
    await expect(page.locator("#tabInbox")).toBeVisible();
    await page.locator("#tabInbox").click();
    await expect(page.locator("#orders")).toContainText("Cliente Móvil E2E");
    expect(
      calls.filter(
        (c) => c.method === "cashier.command" && c.params.action === "CONFIRM",
      ),
    ).toHaveLength(1);
    expect(
      calls.filter(
        (c) => c.method === "cashier.command" && c.params.action === "ADD",
      ),
    ).toHaveLength(1);
    await page.locator("#tabNew").click();
    await page.locator('[data-order-type="DELIVERY"]').click();
    await page.locator("#assignCustomer").click();
    await page.locator('[data-channel="WHATSAPP"]').click();
    await page.locator("#tabInbox").click();
    await expect(page.locator("#orders")).toBeVisible();
    expect
      .soft(calls.filter((c) => c.params.action === "CREATE"))
      .toHaveLength(1);
    await page.locator("#tabNew").click();
    await page.locator('[data-order-type="DELIVERY"]').click();
    await page.locator("#assignCustomer").click();
    await expect(page.getByRole("button", { name: "Buscar", exact: true })).toHaveCount(0);
    for (const query of ["Rita", "1122334455", "Calle 2"]) {
      await page.locator("#phone").fill(query);
      await expect(page.locator("[data-choose]")).toContainText("Rita");
      await expect.poll(() => calls.some(c => c.method === "cashier.getCustomers" && c.params.phone === query)).toBe(true);
    }
    await expect(page.locator("[data-repeat]")).toBeVisible();
    await page.locator('[data-repeat-address][data-address-id="office"]').click();
    page.once("dialog", (dialog) => dialog.accept());
    await page.getByRole("button", { name: "Repetir envío #74" }).click();
    await expect(page.locator("#customerName")).toHaveValue("Rita");
    if (await page.locator("#customerPanel").isHidden()) await page.locator("#assignCustomer").click();
    await expect(page.locator("#deliveryAddress")).toHaveValue("Calle 2");
    await expect(page.locator("#deliveryFee")).toHaveValue("15");
    await expect(page.locator("#customerName")).not.toBeEditable();
    await expect(page.locator("#customerPhone")).not.toBeEditable();
    await expect(page.locator("#customerSummary")).toContainText("Rita");
    await page.locator('[data-order-type="TAKEAWAY"]').click();
    await expect(page.locator("#addressWrap")).toBeHidden();
    await page.locator('[data-order-type="DELIVERY"]').click();
    await expect(page.locator("#customerSummary")).toContainText("Calle 2");
    await expect(page.locator('#addressChoices [data-customer-address="office"]')).toHaveAttribute("aria-pressed", "true");
    await page.locator("#changeCustomer").click();
    await page.locator("#phone").fill("Rita");
    await expect(page.locator("[data-choose]")).toContainText("Rita");
    await page.locator("#phone").press("ArrowDown");
    await page.locator("#phone").press("Enter");
    await expect(page.locator("#customerSummary")).toContainText("Calle 1");
    await expect(page.locator("#customerFields")).toBeHidden();
    await expect(page.locator("#addressChoices")).toContainText("Casa");
    await page.locator('#addressChoices [data-customer-address="office"]').click();
    await expect(page.locator("#customerSummary")).toContainText("Calle 2");
    await expect(page.locator("#customerSummary")).toContainText(/\$\s*15/);
    // Enter can arrive before the debounced lookup has reached the POS.
    await page.locator("#changeCustomer").click();
    await page.locator("#phone").fill("Rita");
    await page.locator("#phone").press("Enter");
    await expect(page.locator("#customerSummary")).toContainText("Calle 1");
    expect(
      calls.find((c) => c.params.action === "REPEAT")?.params,
    ).toMatchObject({
      sourceOrderId: "delivery-1",
      customerId: "customer-1",
      customerAddressId: "office",
      type: "DELIVERY",
    });
  } finally {
    finishDetails();
    await page.context().close();
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test("Verificar último cambio conserva los datos del alta y lo escrito durante un corte de conexión", async ({
  page,
}) => {
  const { cashierHtml } =
    await import("../../apps/orders-service/src/cashier-page.ts");
  await page.setViewportSize({ width: 390, height: 844 });
  const order = {
    id: "draft1",
    number: 1,
    type: "DELIVERY",
    intake: {
      channel: "PHONE",
      state: "EDITING",
      owner: "MOBILE",
      mine: true,
      revision: 0,
    },
    lifecycleStatus: "DRAFT",
    customerNameSnapshot: "",
    customerPhoneSnapshot: "",
    deliveryAddressSnapshot: "",
    deliveryFeeMinor: 0,
    notes: "",
    totalMinor: 0,
    items: [],
    createdAt: new Date().toISOString(),
  };
  const commands = new Map<string, unknown>();
  const responses = new Map<string, unknown>();
  const attempts: string[] = [];
  const interrupt = new Set(["CREATE", "DETAILS"]);
  await page.route("http://127.0.0.1:43211/**", async (route) => {
    const req = route.request(),
      path = new URL(req.url()).pathname;
    const json = (data: unknown) => route.fulfill({ json: data });
    if (path === "/cashier")
      return route.fulfill({
        contentType: "text/html; charset=utf-8",
        body: cashierHtml,
      });
    if (path === "/v1/waiter/session") return json({ ok: true });
    if (path === "/v1/waiter/rpc") {
      const { requestId, method, params: p } = req.postDataJSON();
      let result: unknown;
      if (method === "cashier.getState")
        result = {
          cashSessionId: "shift",
          cashier: { id: "user", name: "Caja" },
          orders: order.intake.revision ? [structuredClone(order)] : [],
          nextOffset: null,
        };
      else if (method === "cashier.getMenu")
        result = { products: [], modifiers: [], nextOffset: null };
      else if (method === "cashier.command") {
        attempts.push(p.requestId);
        if (!commands.has(p.requestId)) {
          if (p.action === "CREATE") expect(order.intake.revision).toBe(0);
          else {
            expect(p.action).toBe("DETAILS");
            expect(p.revision).toBe(order.intake.revision);
            Object.assign(order, {
              customerNameSnapshot: p.customerName,
              customerPhoneSnapshot: p.customerPhone,
              deliveryAddressSnapshot: p.deliveryAddress,
              deliveryFeeMinor: p.deliveryFeeMinor,
              notes: p.notes,
            });
          }
          order.intake.revision++;
          commands.set(p.requestId, structuredClone(p));
        } else expect(p).toEqual(commands.get(p.requestId));
        result = { orderId: order.id, order: structuredClone(order) };
      } else throw new Error("RPC inesperado: " + method);
      // Simular que se guardó en caja pero el navegador perdió la respuesta.
      responses.set(requestId, interrupt.delete(p.action) ? null : result);
      return json({ requestId });
    }
    if (!path.startsWith("/v1/waiter/requests/"))
      throw new Error("Ruta inesperada: " + path);
    const result = responses.get(path.split("/").pop()!);
    if (result === null) return route.abort("connectionreset");
    return json({ status: "completed", result });
  });
  await page.goto("http://127.0.0.1:43211/cashier");
  await page.locator("#tabNew").click();
  await page.locator('[data-order-type="DELIVERY"]').click();
  await page.locator("#assignCustomer").click();
  await page.locator("#customerName").fill("Inés");
  await page.locator("#customerPhone").fill("1122");
  await page.locator("#deliveryAddress").fill("Mitre 25");
  await page.locator("#deliveryFee").fill("200");
  await page.locator("#notes").fill("Sin sal");
  await page.locator("#saveDraft").click();
  await expect(page.locator("#recover")).toBeVisible();
  await page.reload();
  await page.locator("#recover").click();
  if (await page.locator("#customerPanel").isHidden()) await page.locator("#assignCustomer").click();
  if (await page.locator("#customerName").isHidden())
    await page.locator("#editCustomer").click();
  await expect(page.locator("#customerName")).toHaveValue("Inés");
  await expect(page.locator("#customerPhone")).toHaveValue("1122");
  await expect(page.locator("#deliveryAddress")).toHaveValue("Mitre 25");
  await expect(page.locator("#notes")).toHaveValue("Sin sal");
  await expect(page.locator("#recover")).toBeVisible();
  await page.locator("#customerPhone").fill("11223344");
  await page.locator("#recover").click();
  await expect(page.locator("#recover")).toBeHidden();
  await expect(page.locator("#customerPhone")).toHaveValue("11223344");
  await expect.poll(() => order.customerPhoneSnapshot).toBe("11223344");
  expect(order.deliveryFeeMinor).toBe(20000);
  expect(order.deliveryAddressSnapshot).toBe("Mitre 25");
  expect(order.notes).toBe("Sin sal");
  expect(attempts).toEqual([
    attempts[0],
    attempts[0],
    attempts[2],
    attempts[2],
    attempts[4],
  ]);
  expect(commands.size).toBe(3);
  expect(
    await page.evaluate(() => sessionStorage.getItem("cashier:pending:v1")),
  ).toBeNull();
});
