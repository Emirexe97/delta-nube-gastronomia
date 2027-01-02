import { describe, expect, it } from "vitest";
import {
  createDemoApi,
  DEMO_STORAGE_KEY,
  resetDemoData,
  type DemoStorage,
} from "./demo-api";
import { resolvePendingOrdersForTest } from "./demo-test-helpers";

class MemoryStorage implements DemoStorage {
  private values = new Map<string, string>();
  getItem(key: string) {
    return this.values.get(key) ?? null;
  }
  setItem(key: string, value: string) {
    this.values.set(key, value);
  }
  removeItem(key: string) {
    this.values.delete(key);
  }
}

describe("API de demostración", () => {
  it("Frecuentes cuenta unidades confirmadas y no los borradores", async () => {
    const api = createDemoApi(new MemoryStorage());
    const { products, frequentProductIds } = await api.bootstrap();
    const product = products.find(p => p.active && !p.parentProductId && !p.comboDefinition && !frequentProductIds?.includes(p.id))!;
    const order = await api.createOrder({ type: "TAKEAWAY", customerName: "Ana", customerPhone: "1155500186" });
    await api.addOrderItem({ orderId: order.id, productId: product.id, quantity: 30 });
    expect((await api.bootstrap()).frequentProductIds).toEqual(frequentProductIds);
    await api.confirmOrder({ orderId: order.id });
    expect((await api.bootstrap()).frequentProductIds?.[0]).toBe(product.id);
  });

  it("reabre un pedido y deshace el cobro como anulación contable, no devolución", async () => {
    const storage = new MemoryStorage();
    const api = createDemoApi(storage);
    const product = (await api.bootstrap()).products.find((item) => item.active)!;
    const customer = await api.createCustomer({ name: "Cliente Reapertura", phone: "11 4444-4444" });
    const draft = await api.createOrder({ type: "TAKEAWAY", customerId: customer.id, customerName: customer.name, customerPhone: customer.phone });
    const populated = await api.addOrderItem({ orderId: draft.id, productId: product.id });
    await api.confirmOrder({ orderId: draft.id });
    const paid = await api.payOrder({ orderId: draft.id, payments: [{ methodCode: "CASH", amountMinor: populated.totalMinor, receivedMinor: populated.totalMinor }] });
    const delivered = await api.updateOrderStatus({ orderId: paid.id, status: "DELIVERED" });
    const stateBefore = await api.bootstrap();
    const reopen = { orderId: paid.id, undoPayment: true, reason: "Error de cierre", authorizerPin: "1234", idempotencyKey: "reopen-demo-test" };
    await expect(api.reopenOrder({ ...reopen, expectedVersion: paid.version! })).rejects.toThrow(/pedido cambió/);
    const result = await api.reopenOrder({ ...reopen, expectedVersion: delivered.version! });
    const after = await api.bootstrap();
    const stored = JSON.parse(storage.getItem(DEMO_STORAGE_KEY)!);
    expect(result.operationalStatus).toBe("IN_PREPARATION");
    expect(result.paidMinor).toBe(0);
    expect(result.reopenedInCashSessionId).toBe(stateBefore.cashSession?.id);
    expect(after.cashSession?.expectedAmountMinor).toBe(stateBefore.cashSession!.expectedAmountMinor - populated.totalMinor);
    expect(after.cashSession?.cashRefundMinor).toBe(stateBefore.cashSession?.cashRefundMinor);
    expect(stored.movements).toEqual(expect.arrayContaining([expect.objectContaining({ type: "SALE_VOID", amountMinor: populated.totalMinor })]));
    expect(stored.movements.some((movement: { orderId: string; type: string }) => movement.orderId === paid.id && movement.type === "REFUND")).toBe(false);
    expect(stored.orderReopenReceipts["reopen-demo-test"].fingerprint).not.toContain("1234");
    const audit = await api.getShiftAudit({ cashSessionId: stateBefore.cashSession!.id, section: "movements" });
    expect(audit.movements).toEqual(expect.arrayContaining([expect.objectContaining({ label: "Anulación de cobro", amountMinor: -populated.totalMinor })]));
  });

  it("busca clientes con o sin tildes en nombre, dirección y observación antes de paginar", async () => {
    const api = createDemoApi(new MemoryStorage());
    const accented = await api.createCustomer({ name: "HÉCTOR Pérez", phone: "11 5555-1001",
      addresses: [{ label: "Casa", address: "Avenida Córdoba 123", notes: "Portón marrón" }] });
    const plain = await api.createCustomer({ name: "Hector Gomez", phone: "11 5555-1002" });
    const decomposed = await api.createCustomer({ name: "He\u0301ctor López", phone: "11 5555-1003" });
    for (const query of ["Hector", "Héctor", "HÉCTOR", "He\u0301ctor"]) {
      expect((await api.searchCustomers(query)).map(c => c.id).sort())
        .toEqual([accented.id, plain.id, decomposed.id].sort());
      const page = await api.searchCustomersPage({ query, page: 2, pageSize: 2 });
      expect(page.total).toBe(3);
      expect(page.items).toHaveLength(1);
    }
    for (const query of ["Cordoba", "CÓRDOBA", "porton marron"]) {
      expect((await api.searchCustomers(query)).map(c => c.id)).toEqual([accented.id]);
    }
    expect((await api.searchCustomers("55551002"))[0]?.id).toBe(plain.id);
    expect((await api.searchCustomers("Hector")).find(c => c.id === accented.id)?.name).toBe(accented.name);
  });
  it("aplica redondeo y parches de precios propios de forma atómica", async () => {
    const storage = new MemoryStorage();
    const api = createDemoApi(storage);
    const auth = {reason:"Prueba", authorizerPin:"1234"};
    const initial = await api.bootstrap();
    const {books} = await api.savePriceBook({...auth, name:"Redondeo", adjustmentBps:0});
    const book = books.find((candidate) => candidate.name === "Redondeo")!;
    await api.assignPriceBooks({...auth, assignments:{SALON:books.find((candidate) => candidate.isBase)!.id,
      TAKEAWAY:book.id, DELIVERY:books.find((candidate) => candidate.isBase)!.id}});
    const product = initial.products[0]!;
    await api.savePriceBook({...auth, id:book.id, name:book.name, adjustmentBps:0,
      roundingIncrementMinor:1000, productOverrides:{[product.id]:12345}});
    const changed = (await api.bootstrap()).products.find((item) => item.id === product.id)!;
    expect(changed.prices.find((price) => price.priceListId === book.id)?.amountMinor).toBe(12345);
    const before = storage.getItem(DEMO_STORAGE_KEY);
    const secondProduct = initial.products[1]!;
    await expect(api.savePriceBook({...auth, id:book.id, name:book.name, adjustmentBps:0,
      roundingIncrementMinor:1000, productOverrides:{[product.id]:22222,[secondProduct.id]:-1}})).rejects.toThrow();
    expect(storage.getItem(DEMO_STORAGE_KEY)).toBe(before);
    await api.savePriceBook({...auth, id:book.id, name:book.name, adjustmentBps:0,
      productOverrides:{[product.id]:null}});
    const cleared = (await api.bootstrap()).products.find((item) => item.id === product.id)!;
    expect(cleared.prices.find((price) => price.priceListId === book.id)?.amountMinor).toBe(
      Math.round(cleared.priceBook!.baseMinor / 1000) * 1000,
    );
    const created = await api.savePriceBook({...auth, name:"Creada con precios", adjustmentBps:0,
      productOverrides:{[product.id]:23456}});
    const newBook = created.books.find((candidate) => candidate.name === "Creada con precios")!;
    const createdProduct = (await api.bootstrap()).products.find((item) => item.id === product.id)!;
    expect(createdProduct.priceBook!.overrides[newBook.id]).toBe(23456);
  });
  it("rechaza precios de lista inválidos sin editar el producto y conserva un precio propio de cero", async () => {
    const api = createDemoApi(new MemoryStorage());
    const auth = {reason:"Prueba", authorizerPin:"1234"};
    const {books} = await api.savePriceBook({...auth, name:"Especial", adjustmentBps:1250});
    const special = books.find(b=>b.name==="Especial")!;
    const base = books.find(b=>b.isBase)!;
    const categoryId = (await api.bootstrap()).categories[0]!.id;
    const product = await api.createProduct({categoryId, name:"Muestra", prices:[],
      priceBook:{baseMinor:15000,overrides:{[special.id]:0}}});
    await api.assignPriceBooks({...auth, assignments:{SALON:special.id,TAKEAWAY:base.id,DELIVERY:base.id}});
    const edit = {...auth,categoryId,productId:product.id,name:"Cambio inválido",active:true,prices:[]};
    await expect(api.updateProduct({...edit,priceBook:{baseMinor:30000,overrides:{[base.id]:20}}})).rejects.toThrow();
    await expect(api.updateProduct({...edit,priceBook:{baseMinor:Number.MAX_SAFE_INTEGER,overrides:{}}})).rejects.toThrow();
    const fetched = (await api.bootstrap()).products.find(p=>p.id===product.id)!;
    expect(fetched.name).toBe("Muestra");
    expect(fetched.prices.find(p=>p.priceListCode==="SALON")?.amountMinor).toBe(0);
    expect(fetched.prices.find(p=>p.priceListCode==="DELIVERY")?.amountMinor).toBe(15000);
  });
  it("migra precios v12 a Principal y Delivery, separando Retiro sólo si difiere", async () => {
    const storage = new MemoryStorage();
    const initial = await createDemoApi(storage).bootstrap();
    const legacy = JSON.parse(storage.getItem(DEMO_STORAGE_KEY)!);
    legacy.version = 12;
    delete legacy.priceBooks;
    delete legacy.priceBookAssignments;
    for (const product of legacy.data.products) {
      delete product.priceBook;
      product.prices = [
        { priceListId: "legacy-salon", priceListCode: "SALON", amountMinor: 100 },
        { priceListId: "legacy-takeaway", priceListCode: "TAKEAWAY", amountMinor: 120 },
        { priceListId: "legacy-delivery", priceListCode: "DELIVERY", amountMinor: 135 },
      ];
    }
    legacy.data.products[0]!.prices[1]!.amountMinor = 100;
    storage.setItem(DEMO_STORAGE_KEY, JSON.stringify(legacy));
    const migratedApi = createDemoApi(storage);
    const migrated = await migratedApi.bootstrap();
    const books = await migratedApi.getPriceBooks();
    expect(books.assignments.SALON).not.toBe(books.assignments.TAKEAWAY);
    expect(books.assignments.TAKEAWAY).not.toBe(books.assignments.DELIVERY);
    expect(migrated.products[0]!.prices.map((p) => p.amountMinor)).toEqual([100, 100, 135]);
    expect(migrated.products.every((p) => p.priceBook?.baseMinor === 100)).toBe(true);
    expect(books.books.map((book) => book.name)).toEqual(["Principal", "Delivery", "Retiro"]);
    expect(migrated.products[0]!.priceBook!.overrides[books.assignments.TAKEAWAY]).toBe(100);
    expect(migrated.products.every((p) => Object.keys(p.priceBook!.overrides).every((id) => id !== books.books.find((b) => b.isBase)!.id))).toBe(true);
    expect(JSON.parse(storage.getItem(DEMO_STORAGE_KEY)!).version).toBe(13);
    expect(initial.products).toHaveLength(migrated.products.length);
  });
  it("no reemplaza listas ya configuradas aunque el estado tenga una versión previa", async () => {
    const storage = new MemoryStorage();
    const api = createDemoApi(storage);
    await api.bootstrap();
    const configured = await api.getPriceBooks();
    const legacy = JSON.parse(storage.getItem(DEMO_STORAGE_KEY)!);
    legacy.version = 12;
    storage.setItem(DEMO_STORAGE_KEY, JSON.stringify(legacy));
    const migrated = createDemoApi(storage);
    await migrated.bootstrap();
    expect(await migrated.getPriceBooks()).toEqual(configured);
  });
  it("lectura de costos incluye inactivos y cero sin modificar almacenamiento", async () => {
    const storage = new MemoryStorage();
    const api = createDemoApi(storage);
    const data = await api.bootstrap();
    await api.setFinanceProductCost({
      productId: data.products[0]!.id,
      unitCostMinor: 0,
    });
    const saved = JSON.parse(storage.getItem(DEMO_STORAGE_KEY)!);
    saved.data.products[0].active = false;
    storage.setItem(DEMO_STORAGE_KEY, JSON.stringify(saved));
    const reopened = createDemoApi(storage);
    const before = storage.getItem(DEMO_STORAGE_KEY);
    const costs = await reopened.getFinanceProductCosts();
    expect(costs).toHaveLength(data.products.length);
    expect(
      costs.find((item) => item.productId === data.products[0]!.id),
    ).toMatchObject({ unitCostMinor: 0, source: "MANUAL" });
    expect(storage.getItem(DEMO_STORAGE_KEY)).toBe(before);
  });

  it("lectura demo de costos rechaza usuarios sin permiso financiero", async () => {
    const storage = new MemoryStorage();
    await createDemoApi(storage).bootstrap();
    const saved = JSON.parse(storage.getItem(DEMO_STORAGE_KEY)!);
    saved.data.currentUser.permissions = [];
    storage.setItem(DEMO_STORAGE_KEY, JSON.stringify(saved));
    await expect(
      createDemoApi(storage).getFinanceProductCosts(),
    ).rejects.toThrow(/permiso/i);
  });

  it("los informes demo requieren reports.view y aceptan el permiso wildcard", async () => {
    const storage = new MemoryStorage();
    const api = createDemoApi(storage);
    const bootstrap = await api.bootstrap();
    const saved = JSON.parse(storage.getItem(DEMO_STORAGE_KEY)!);
    saved.data.currentUser.permissions = [];
    storage.setItem(DEMO_STORAGE_KEY, JSON.stringify(saved));
    const restricted = createDemoApi(storage);
    await expect(restricted.getDetailedReport({
      dateFrom: bootstrap.cashSession!.businessDate,
      dateTo: bootstrap.cashSession!.businessDate,
    })).rejects.toThrow(/permiso/i);
    await expect(restricted.getCashSessionReport({
      cashSessionId: bootstrap.cashSession!.id,
    })).rejects.toThrow(/permiso/i);

    saved.data.currentUser.permissions = ["*"];
    storage.setItem(DEMO_STORAGE_KEY, JSON.stringify(saved));
    const wildcard = createDemoApi(storage);
    await expect(wildcard.getDetailedReport({
      dateFrom: bootstrap.cashSession!.businessDate,
      dateTo: bootstrap.cashSession!.businessDate,
    })).resolves.toBeDefined();
    await expect(wildcard.getCashSessionReport({
      cashSessionId: bootstrap.cashSession!.id,
    })).resolves.toBeDefined();
  });

  it("finanzas demo resta el envío a cargo del negocio una vez y excluye pagos/liquidaciones", async () => {
    const storage = new MemoryStorage();
    const api = createDemoApi(storage);
    await api.getFinanceReport({ from: "2026-10-03", to: "2026-10-03" });
    const saved = JSON.parse(storage.getItem(DEMO_STORAGE_KEY)!);
    const source = saved.data.orders.find(
      (order: { lifecycleStatus: string }) =>
        order.lifecycleStatus === "CONFIRMED",
    );
    const cashExpectedBefore = saved.data.cashSession.expectedAmountMinor;
    saved.data.settings.deliveryFeeBelongsToDriver = false;
    saved.data.cashSession.businessDate = "2026-10-03";
    saved.data.orders = [
      {
        ...source,
        type: "DELIVERY",
        lifecycleStatus: "CONFIRMED",
        operationalStatus: "READY",
        deliveryFeeMinor: 250_000,
        deliveryFeeBelongsToDriver: true,
        cashSessionCreatedId: saved.data.cashSession.id,
        createdAt: "2026-10-03T15:00:00.000Z",
      },
      {
        ...source,
        type: "DELIVERY",
        cashSessionCreatedId: saved.data.cashSession.id,
        id: "business-owned-excluded",
        number: 2,
        deliveryFeeMinor: 100_000,
        deliveryFeeBelongsToDriver: false,
      },
      {
        ...source,
        type: "DELIVERY",
        cashSessionCreatedId: saved.data.cashSession.id,
        id: "cancelled-delivery",
        number: 3,
        deliveryFeeMinor: 500_000,
        operationalStatus: "CANCELLED",
      },
      {
        ...source,
        type: "DELIVERY",
        cashSessionCreatedId: saved.data.cashSession.id,
        id: "draft-delivery",
        number: 4,
        lifecycleStatus: "DRAFT",
        deliveryFeeMinor: 600_000,
      },
    ];
    saved.movements = [
      {
        id: "payout",
        sessionId: saved.data.cashSession.id,
        type: "EXPENSE",
        amountMinor: 250_000,
        affectsCash: true,
        paymentMethodCode: "CASH",
        orderId: source.id,
        userId: saved.data.currentUser.id,
        reason: "Pago de envío a repartidor: Pedido #1",
        createdAt: "2026-10-03T15:01:00.000Z",
      },
      {
        id: "reversal",
        sessionId: saved.data.cashSession.id,
        type: "EXPENSE",
        amountMinor: 250_000,
        affectsCash: true,
        paymentMethodCode: "CASH",
        orderId: source.id,
        userId: saved.data.currentUser.id,
        reason: "Anulación de liquidación: prueba",
        createdAt: "2026-10-03T15:02:00.000Z",
      },
      {
        id: "ordinary",
        sessionId: saved.data.cashSession.id,
        type: "EXPENSE",
        amountMinor: 100,
        affectsCash: true,
        paymentMethodCode: "CASH",
        orderId: null,
        userId: saved.data.currentUser.id,
        reason: "Gasto ordinario",
        createdAt: "2026-10-03T15:03:00.000Z",
      },
      {
        id: "named-ordinary",
        sessionId: saved.data.cashSession.id,
        type: "EXPENSE",
        amountMinor: 200,
        affectsCash: true,
        paymentMethodCode: "CASH",
        orderId: null,
        userId: saved.data.currentUser.id,
        reason: "Liquidación de reparto (gasto manual)",
        createdAt: "2026-10-03T15:04:00.000Z",
      },
    ];
    storage.setItem(DEMO_STORAGE_KEY, JSON.stringify(saved));
    const report = await createDemoApi(storage).getFinanceReport({
      from: "2026-10-03",
      to: "2026-10-03",
    });
    expect(report.deliveryCostsMinor).toBe(250_000);
    expect(report.monthly).toEqual([
      expect.objectContaining({
        month: "2026-10",
        deliveryCostsMinor: 250_000,
      }),
    ]);
    expect(report.grossProfitMinor).toBe(
      report.salesMinor - report.cogsMinor - 250_000,
    );
    expect(report.expensesMinor).toBe(300);
    expect(report.estimatedOperatingProfitMinor).toBe(
      report.grossProfitMinor - 300,
    );
    const after = JSON.parse(storage.getItem(DEMO_STORAGE_KEY)!);
    expect(after.movements).toEqual(saved.movements);
    expect(after.data.cashSession.expectedAmountMinor).toBe(cashExpectedBefore);
  });

  it("finanzas tolera pedidos antiguos de demo sin seña ni devolución", async () => {
    const storage = new MemoryStorage();
    const api = createDemoApi(storage);
    const date = new Date().toISOString().slice(0, 10);
    await api.getFinanceReport({ from: date, to: date });
    const saved = JSON.parse(storage.getItem(DEMO_STORAGE_KEY)!);
    for (const order of saved.data.orders) {
      delete order.depositMinor;
      for (const payment of order.payments) delete payment.refundedMinor;
    }
    storage.setItem(DEMO_STORAGE_KEY, JSON.stringify(saved));
    const report = await createDemoApi(storage).getFinanceReport({
      from: date,
      to: date,
    });
    expect(Number.isFinite(report.salesMinor)).toBe(true);
    expect(report.salesMinor).toBeGreaterThan(0);
  });
  it("finanzas demo calcula costos, fijos y sueldos sin duplicar compras", async () => {
    const api = createDemoApi(new MemoryStorage());
    const date = new Date().toISOString().slice(0, 10);
    const initialReport = await api.getFinanceReport({ from: date, to: date });
    expect(Number.isFinite(initialReport.salesMinor)).toBe(true);
    const product = (await api.bootstrap()).products.find(
      (item) => item.active,
    )!;
    await api.setFinanceProductCost({
      productId: product.id,
      unitCostMinor: 123_000,
    });
    expect(
      (await api.getFinanceReport({ from: date, to: date })).unknownCostItems,
    ).toBe(initialReport.unknownCostItems);
    const order = await api.createOrder({
      type: "TAKEAWAY",
      customerName: "Cliente finanzas",
      customerPhone: "11 1234-9876",
    });
    await api.addOrderItem({ orderId: order.id, productId: product.id });
    await api.confirmOrder({ orderId: order.id });
    const salary = await api.createFinanceExpense({
      authorizerPin: "1234",
      title: "Sueldo",
      category: "Personal",
      kind: "PAYROLL",
      employeeId: "user-admin",
      amountMinor: 100_000,
      incurredOn: date,
    });
    await api.createFinanceRecurring({
      authorizerPin: "1234",
      title: "Alquiler",
      category: "Local",
      kind: "FIXED",
      amountMinor: 200_000,
      dayOfMonth: Number(date.slice(8)),
      startMonth: date.slice(0, 7),
    });
    const report = await api.getFinanceReport({ from: date, to: date });
    expect(report.cogsMinor).toBeGreaterThanOrEqual(123_000);
    expect(report.expensesMinor).toBe(300_000);
    expect(
      (await api.getFinanceReport({ from: date, to: date })).expenses.length,
    ).toBe(2);
    await api.payFinanceExpense({
      authorizerPin: "1234",
      expenseId: salary.id,
      paymentMethodCode: "CASH",
      fromCash: true,
    });
    expect(
      (await api.getFinanceReport({ from: date, to: date })).expenses.find(
        (item) => item.id === salary.id,
      )?.paidAt,
    ).not.toBeNull();
  });
  it("Finanzas demo agrupa ventas y gastos de caja por jornada de Buenos Aires", async () => {
    const storage = new MemoryStorage();
    const api = createDemoApi(storage);
    await api.getFinanceReport({ from: "2026-10-03", to: "2026-10-04" });
    const saved = JSON.parse(storage.getItem(DEMO_STORAGE_KEY)!);
    saved.data.cashSession.businessDate = "2026-10-03";
    saved.data.orders = [
      {
        ...saved.data.orders.find(
          (order: { lifecycleStatus: string }) =>
            order.lifecycleStatus === "CONFIRMED",
        ),
        lifecycleStatus: "CONFIRMED",
        operationalStatus: "READY",
        cashSessionCreatedId: saved.data.cashSession.id,
        createdAt: "2026-10-04T04:15:00.000Z",
        depositMinor: 0,
        payments: [],
      },
    ];
    saved.movements = [
      {
        id: "movement-midnight-expense",
        sessionId: saved.data.cashSession.id,
        type: "EXPENSE",
        amountMinor: 4_500,
        affectsCash: true,
        paymentMethodCode: "CASH",
        orderId: null,
        userId: saved.data.currentUser.id,
        reason: "Gasto nocturno",
        createdAt: "2026-10-04T02:20:00.000Z",
      },
    ];
    saved.purchases = [
      {
        id: "purchase-midnight",
        supplierName: "Proveedor",
        invoiceNumber: null,
        notes: null,
        totalMinor: 7_800,
        createdByUserId: saved.data.currentUser.id,
        createdByUserName: saved.data.currentUser.fullName,
        createdAt: "2026-10-04T02:25:00.000Z",
        items: [],
      },
    ];
    storage.setItem(DEMO_STORAGE_KEY, JSON.stringify(saved));

    const reloaded = createDemoApi(storage);
    expect((await reloaded.bootstrap()).orders[0]).toMatchObject({
      lifecycleStatus: "CONFIRMED",
      cashSessionCreatedId: saved.data.cashSession.id,
      createdAt: "2026-10-04T04:15:00.000Z",
    });
    const report = await reloaded.getFinanceReport({
      from: "2026-10-03",
      to: "2026-10-03",
    });
    expect(report.salesMinor).toBe(1_950_000);
    expect(report.monthly).toEqual([
      expect.objectContaining({ month: "2026-10", salesMinor: 1_950_000 }),
    ]);
    expect(
      report.expenses.find(
        (item) => item.id === "cash-movement-midnight-expense",
      ),
    ).toMatchObject({ incurredOn: "2026-10-03", amountMinor: 4_500 });
    expect(report.purchasesMinor).toBe(7_800);
    expect(
      (
        await createDemoApi(storage).getFinanceReport({
          from: "2026-10-04",
          to: "2026-10-04",
        })
      ).salesMinor,
    ).toBe(0);
  });
  it("no regenera un gasto fijo detenido en el mismo mes", async () => {
    const api = createDemoApi(new MemoryStorage());
    const date = new Date().toISOString().slice(0, 10);
    const rule = await api.createFinanceRecurring({
      authorizerPin: "1234",
      title: "Servicio",
      category: "Local",
      kind: "FIXED",
      amountMinor: 10_000,
      dayOfMonth: Number(date.slice(8)),
      startMonth: date.slice(0, 7),
    });
    await api.stopFinanceRecurring({ authorizerPin: "1234", recurringId: rule.id });
    expect(
      (await api.getFinanceReport({ from: date.slice(0, 7) + "-01", to: date }))
        .expenses,
    ).toHaveLength(0);
  });
  it("cancela una venta a cuenta o deshace su cobro al reabrir sin tocar efectivo", async () => {
    const storage = new MemoryStorage();
    const api = createDemoApi(storage);
    const customer = await api.createCustomer({ name: "Prueba cuenta", phone: "11 4000-4321" });
    const original = (await api.bootstrap()).cashSession!;
    const profile = () => api.getCustomerProfile({ customerId: customer.id, page: 1, pageSize: 10 });
    for (const delivered of [false, true]) {
      const { id: orderId } = await api.createOrder({
        type: "TAKEAWAY", customerId: customer.id, customerName: customer.name, customerPhone: customer.phone,
      });
      await api.addOrderItem({ orderId, productId: "prod-muzza" });
      const { totalMinor } = await api.confirmOrder({ orderId });
      const paid = await api.payOrder({ orderId, payments: [{ methodCode: "ACCOUNT", amountMinor: totalMinor }] });
      const input = { orderId, reason: "Venta duplicada", authorizerPin: "1234" };
      expect((await profile()).metrics.outstandingMinor).toBe(totalMinor);
      if (delivered) {
        const closed = await api.updateOrderStatus({ orderId, status: "DELIVERED" });
        expect(closed.version).toBeGreaterThan(paid.version!);
        await api.reopenOrder({ ...input, undoPayment: true, expectedVersion: closed.version! });
        expect((await profile()).metrics.outstandingMinor).toBe(0);
      }
      const cancelled = await api.cancelOrder(input);
      expect(cancelled).toMatchObject({ operationalStatus: "CANCELLED", paidMinor: 0 });
      expect((await profile()).metrics.outstandingMinor).toBe(0);
      const reloaded = createDemoApi(storage);
      const session = (await reloaded.bootstrap()).cashSession!;
      expect(session.expectedAmountMinor).toBe(original.expectedAmountMinor);
      expect(session.salesTotalMinor).toBe(original.salesTotalMinor);
      const movements = session.movements?.filter(m => m.orderId === orderId && m.type !== "SALE");
      expect(movements).toMatchObject([{ type: delivered ? "SALE_VOID" : "REFUND", affectsCash: false, amountMinor: totalMinor }]);
    }
  });

  it("mantiene deuda de cuenta corriente y registra cobro posterior", async () => {
    const api = createDemoApi(new MemoryStorage());
    const customer = await api.createCustomer({
      name: "Cliente fiado",
      phone: "11 4444-8888",
    });
    const product = (await api.bootstrap()).products.find(
      (item) => item.active,
    )!;
    const draft = await api.createOrder({
      type: "TAKEAWAY",
      customerId: customer.id,
      customerName: customer.name,
      customerPhone: customer.phone,
    });
    const withItem = await api.addOrderItem({
      orderId: draft.id,
      productId: product.id,
    });
    await api.confirmOrder({ orderId: draft.id });
    await api.payOrder({
      orderId: draft.id,
      payments: [{ methodCode: "ACCOUNT", amountMinor: withItem.totalMinor }],
    });
    const before = await api.getCustomerProfile({
      customerId: customer.id,
      page: 1,
      pageSize: 10,
    });
    expect(before.metrics.outstandingMinor).toBe(withItem.totalMinor);
    const searchBefore = await api.searchCustomersPage({
      query: "Cliente fiado",
      page: 1,
      pageSize: 10,
    });
    expect(searchBefore.items[0]?.outstandingMinor).toBe(withItem.totalMinor);
    expect(searchBefore.items[0]?.orderCount).toBe(1);
    expect(searchBefore.items[0]?.totalSpentMinor).toBe(withItem.totalMinor);
    expect(searchBefore.items[0]?.totalPaidMinor).toBe(withItem.totalMinor);
    expect(searchBefore.items[0]?.pendingCount).toBe(1);
    const after = await api.settleCustomerAccount({
      customerId: customer.id,
      methodCode: "CASH",
      amountMinor: 100,
    });
    expect(after.metrics.outstandingMinor).toBe(withItem.totalMinor - 100);
    expect(after.accountReceipts[0]?.allocations[0]?.orderId).toBe(draft.id);
    await expect(api.cancelOrder({ orderId: draft.id, authorizerPin: "1234", reason: "No debe anular" }))
      .rejects.toThrow(/ya cobrado/);
    const searchAfter = await api.searchCustomersPage({
      query: "Cliente fiado",
      page: 1,
      pageSize: 10,
    });
    expect(searchAfter.items[0]?.outstandingMinor).toBe(
      withItem.totalMinor - 100,
    );
  });
  it("crea pedidos para retirar y clientes nuevos sin dirección", async () => {
    const api = createDemoApi(new MemoryStorage());
    const customer = await api.createCustomer({
      name: "Cliente sin domicilio",
      phone: "11 5555-0101",
      addresses: [],
    });
    expect(customer.addresses).toEqual([]);

    const order = await api.createOrder({
      type: "TAKEAWAY",
      customerId: customer.id,
      customerName: customer.name,
      customerPhone: customer.phone,
      deliveryAddress: null,
    });
    expect(order.deliveryAddressSnapshot).toBeNull();
  });

  it("conserva cierres y expone informe filtrable por sesión", async () => {
    const api = createDemoApi(new MemoryStorage());
    const current = (await api.bootstrap()).cashSession!;
    const report = await api.getCashSessionReport({
      cashSessionId: current.id,
      orderType: "DELIVERY",
    });
    expect(report).toMatchObject({
      session: { id: current.id },
      detailAvailable: true,
      filters: { cashSessionId: current.id, orderType: "DELIVERY" },
    });
    const fullReport = await api.getCashSessionReport({
      cashSessionId: current.id,
    });
    expect(fullReport.byWaiter.length).toBeGreaterThan(0);
    expect(Array.isArray(fullReport.byWaiter[0]!.tables)).toBe(true);
    await resolvePendingOrdersForTest(api);
    await api.closeCashSession({
      countedAmountMinor: current.expectedAmountMinor,
      force: true,
      reason: "Cierre demo",
      authorizerPin: "1234",
    });
    expect(
      (await api.listCashSessionHistory()).some(
        (item) => item.session.id === current.id,
      ),
    ).toBe(true);
    expect((await api.bootstrap()).orders).toEqual([]);
    await api.openCashSession({ openingAmountMinor: 0 });
    expect((await api.bootstrap()).orders).toEqual([]);
  });

  it("audita sólo acciones sensibles y no altas operativas", async () => {
    const api = createDemoApi(new MemoryStorage());
    await api.ensureTable({ number: 51 });
    await api.createCustomer({
      name: "Cliente operativo",
      phone: "11 5555-5151",
    });
    const order = await api.createOrder({
      type: "TAKEAWAY",
      customerName: "Cliente pedido",
      customerPhone: "11 5555-5252",
      deliveryAddress: "Calle Prueba 5252",
    });
    const populated = await api.addOrderItem({
      orderId: order.id,
      productId: "prod-muzza",
    });
    await api.removeOrderItem({
      orderId: order.id,
      itemId: populated.items[0]!.id,
    });

    const audit = await api.getAuditLog({ limit: 200 });
    expect(audit.map((entry) => entry.action)).toContain("PRODUCTO_QUITADO");
    expect(audit.map((entry) => entry.action)).not.toContain("MESA_CREADA");
    expect(audit.map((entry) => entry.action)).not.toContain(
      "CUSTOMER_CREATED",
    );
    expect(audit.map((entry) => entry.action)).not.toContain("PEDIDO_CREADO");
  });

  it("mantiene resumen de cajas antiguas sin detalle", async () => {
    const storage = new MemoryStorage();
    await createDemoApi(storage).bootstrap();
    // Existing profiles predate explicit detail availability.
    const legacy = JSON.parse(storage.getItem(DEMO_STORAGE_KEY)!);
    delete legacy.summaryOnlyCashSessionIds;
    storage.setItem(DEMO_STORAGE_KEY, JSON.stringify(legacy));
    const api = createDemoApi(storage);
    const old = (await api.listCashSessionHistory()).find(
      (item) => item.session.id === "cash-demo-old",
    )!;
    expect(old.detailAvailable).toBe(false);
    const page = await api.listCashSessionHistoryPage({ search: old.session.businessDate });
    expect(page.items.find(item => item.id === old.session.id)?.detailAvailable).toBe(false);
    const report = await api.getCashSessionReport({
      cashSessionId: old.session.id,
      productId: "inexistente",
    });
    expect(report).toMatchObject({
      detailAvailable: false,
      orders: [],
      movements: [],
      totals: { salesMinor: 8_000_000 },
    });
    expect(report.byPaymentMethod).toEqual(old.session.salesByPaymentMethod);
    expect(report.byType.find(row => row.type === "DELIVERY")?.amountMinor).toBe(2_000_000);
  });

  it("la antigüedad no oculta pedidos ni deshabilita filtros de un cierre con detalle", async () => {
    const storage = new MemoryStorage();
    const api = createDemoApi(storage);
    const session = (await api.bootstrap()).cashSession!;
    const { orders, totals } = await api.getCashSessionReport({ cashSessionId: session.id });
    expect(orders.length).toBeGreaterThan(0);
    await resolvePendingOrdersForTest(api);
    await api.closeCashSession({
      countedAmountMinor: session.expectedAmountMinor, force: true, reason: "Cierre de prueba", authorizerPin: "1234",
    });
    const stored = JSON.parse(storage.getItem(DEMO_STORAGE_KEY)!);
    stored.historicalSessions.find((item: { id: string }) => item.id === session.id).businessDate = "2020-01-01";
    storage.setItem(DEMO_STORAGE_KEY, JSON.stringify(stored));
    const reopened = createDemoApi(storage);
    expect((await reopened.listCashSessionHistory()).find(row => row.session.id === session.id)?.detailAvailable).toBe(true);
    expect((await reopened.listCashSessionHistoryPage({ search: "2020-01-01" })).items[0]?.detailAvailable).toBe(true);
    const full = await reopened.getCashSessionReport({ cashSessionId: session.id });
    expect(full).toMatchObject({ detailAvailable: true, retentionCutoff: "", totals });
    expect(full.orders.map(order => order.id)).toEqual(orders.map(order => order.id));
    const filtered = await reopened.getCashSessionReport({ cashSessionId: session.id, productId: "inexistente" });
    expect(filtered).toMatchObject({ detailAvailable: true, orders: [], totals: { orderCount: 0, salesMinor: 0 } });
  });

  it("elimina mesa libre, conserva id al reactivar y permite repetir", async () => {
    const api = createDemoApi(new MemoryStorage());
    const table = await api.ensureTable({ number: 51 });
    await expect(api.deleteTable({ tableId: table.id })).resolves.toEqual({
      deleted: true,
    });
    const again = await api.ensureTable({ number: 51 });
    expect(again.id).toBe(table.id);
    await expect(api.deleteTable({ tableId: table.id })).resolves.toEqual({
      deleted: true,
    });
  });

  it("crea sectores y persiste el plano editable de mesas", async () => {
    const api = createDemoApi(new MemoryStorage());
    const terrace = await api.createTableSector({ name: "Patio" });
    const table = await api.ensureTable({ number: 81 });
    const placed = await api.updateTable({
      tableId: table.id,
      number: table.number,
      active: true,
      sectorId: terrace.id,
      layoutX: 5,
      layoutY: 5,
      layoutWidth: 7,
      layoutHeight: 7,
    });
    expect(placed).toMatchObject({ sectorId: terrace.id, layoutHeight: 7 });
    await expect(
      api.updateTable({
        tableId: table.id,
        number: table.number,
        active: true,
        layoutHeight: 6,
      }),
    ).rejects.toThrow(/tamaño/);
    const updated = await api.updateTable({
      tableId: table.id,
      number: table.number,
      name: "Ventana",
      active: true,
      sectorId: terrace.id,
      layoutX: 22,
      layoutY: 31,
      layoutWidth: 23,
      layoutHeight: 12,
      shape: "RECTANGLE",
    });
    expect(updated).toMatchObject({
      sectorId: terrace.id,
      layoutX: 22,
      layoutY: 31,
      layoutWidth: 23,
      layoutHeight: 12,
      shape: "RECTANGLE",
    });
    await api.updateTableSector({ sectorId: terrace.id, name: "Galería" });
    const deleted = await api.deleteTableSector({ sectorId: terrace.id });
    expect(
      (await api.bootstrap()).tables.find((item) => item.id === table.id)
        ?.sectorId,
    ).toBe(deleted.fallbackSectorId);
    expect(
      (await api.getAuditLog({ limit: 200 })).map((entry) => entry.action),
    ).toContain("SECTOR_ELIMINADO");
  });

  it("crea, modifica y elimina figuras decorativas del plano", async () => {
    const api = createDemoApi(new MemoryStorage());
    const sector = (await api.bootstrap()).tableSectors[0]!;
    const created = await api.createFloorPlanShape({
      sectorId: sector.id,
      kind: "LINE",
      label: "Pared norte",
      color: "#64748B",
      layoutX: 5,
      layoutY: 8,
      layoutWidth: 45,
      layoutHeight: 3,
    });
    const updated = await api.updateFloorPlanShape({
      ...created,
      shapeId: created.id,
      kind: "RECTANGLE",
      label: "Barra",
      color: "#EA580C",
      layoutWidth: 32,
      layoutHeight: 10,
    });
    expect(updated).toMatchObject({
      kind: "RECTANGLE",
      label: "Barra",
      color: "#EA580C",
      layoutWidth: 32,
      layoutHeight: 10,
    });
    await api.deleteFloorPlanShape({ shapeId: created.id });
    expect((await api.bootstrap()).floorPlanShapes).toEqual([]);
  });

  it("persiste figuras vectoriales y valida la cantidad de nodos", async () => {
    const storage = new MemoryStorage();
    const api = createDemoApi(storage);
    const sector = (await api.bootstrap()).tableSectors[0]!;
    const polygon = await api.createFloorPlanShape({
      sectorId: sector.id,
      kind: "POLYGON",
      label: "Área irregular",
      color: "#FDBA74",
      strokeColor: "#C2410C",
      strokeWidth: 3,
      fillOpacity: 0.4,
      points: [
        { x: 0, y: 0 },
        { x: 100, y: 10 },
        { x: 80, y: 100 },
      ],
      layoutX: 12,
      layoutY: 14,
      layoutWidth: 44,
      layoutHeight: 30,
    });
    expect(polygon).toMatchObject({
      kind: "POLYGON",
      strokeColor: "#C2410C",
      strokeWidth: 3,
      fillOpacity: 0.4,
    });
    await expect(createDemoApi(storage).bootstrap()).resolves.toMatchObject({
      floorPlanShapes: [
        expect.objectContaining({
          id: polygon.id,
          points: polygon.points,
        }),
      ],
    });
    await expect(
      api.createFloorPlanShape({
        sectorId: sector.id,
        kind: "POLYLINE",
        color: "#64748B",
        points: [{ x: 0, y: 0 }],
        layoutX: 5,
        layoutY: 5,
        layoutWidth: 20,
        layoutHeight: 20,
      }),
    ).rejects.toThrow("cantidad de nodos");
  });

  it("cancela pedido vacío y bloquea pedido con consumo", async () => {
    const api = createDemoApi(new MemoryStorage());
    const table = await api.ensureTable({ number: 52 });
    const order = await api.createOrder({ type: "DINE_IN", tableId: table.id });
    await api.deleteTable({ tableId: table.id });
    expect(
      (await api.bootstrap()).orders.find((item) => item.id === order.id)
        ?.operationalStatus,
    ).toBe("CANCELLED");
    const occupied = await api.ensureTable({ number: 53 });
    const occupiedOrder = await api.createOrder({
      type: "DINE_IN",
      tableId: occupied.id,
    });
    await api.addOrderItem({
      orderId: occupiedOrder.id,
      productId: "prod-muzza",
    });
    await expect(api.deleteTable({ tableId: occupied.id })).rejects.toThrow(
      /consumo/,
    );
  });

  it("rechaza eliminación sin tables.manage", async () => {
    const storage = new MemoryStorage();
    const api = createDemoApi(storage);
    const table = await api.ensureTable({ number: 54 });
    const persisted = JSON.parse(storage.getItem(DEMO_STORAGE_KEY)!);
    persisted.data.currentUser.permissions = ["orders.create", "orders.edit"];
    storage.setItem(DEMO_STORAGE_KEY, JSON.stringify(persisted));
    const restricted = createDemoApi(storage);
    await expect(restricted.deleteTable({ tableId: table.id })).rejects.toThrow(
      /permiso/,
    );
  });
  it("entrega un escenario inicial completo y en español", async () => {
    const api = createDemoApi(new MemoryStorage());
    const data = await api.bootstrap();

    expect(data.settings.businessName).toContain("Local demo");
    expect(data.tables).toHaveLength(12);
    expect(data.orders.some((order) => order.paymentStatus === "UNPAID")).toBe(
      true,
    );
    expect(data.currentUser.roleName).toBe("Administrador");
  });

  it("crea una mesa una sola vez y persiste al reconstruir la API", async () => {
    const storage = new MemoryStorage();
    const firstApi = createDemoApi(storage);
    const created = await firstApi.ensureTable({ number: 25 });
    const repeated = await firstApi.ensureTable({ number: 25 });
    const secondApi = createDemoApi(storage);

    expect(repeated.id).toBe(created.id);
    expect(
      (await secondApi.bootstrap()).tables.filter(
        (table) => table.number === 25,
      ),
    ).toHaveLength(1);
  });

  it("mantiene las mesas ordenadas por número al cargarlas fuera de secuencia", async () => {
    const api = createDemoApi(new MemoryStorage());
    await api.ensureTable({ number: 30 });
    await api.ensureTable({ number: 20 });

    const numbers = (await api.bootstrap()).tables.map((table) => table.number);
    expect(numbers).toEqual([...numbers].sort((left, right) => left - right));
  });

  it("migra sólo el stock seed legado y conserva ajustes previos en milésimas", async () => {
    const storage = new MemoryStorage();
    const firstApi = createDemoApi(storage);
    const initial = await firstApi.bootstrap();
    await firstApi.saveSettings(initial.settings);
    const persisted = JSON.parse(storage.getItem(DEMO_STORAGE_KEY)!) as {
      version: number;
      data: {
        products: Array<{ id: string; stockMinor: number | null }>;
      };
    };
    persisted.version = 5;
    persisted.data.products.find(
      (product) => product.id === "prod-muzza",
    )!.stockMinor = 35;
    persisted.data.products.find(
      (product) => product.id === "prod-napo",
    )!.stockMinor = 500;
    storage.setItem(DEMO_STORAGE_KEY, JSON.stringify(persisted));

    const migrated = await createDemoApi(storage).bootstrap();
    expect(
      migrated.products.find((product) => product.id === "prod-muzza")
        ?.stockMinor,
    ).toBe(35_000);
    expect(
      migrated.products.find((product) => product.id === "prod-napo")
        ?.stockMinor,
    ).toBe(500);
  });

  it("migra clientes demo v6 sin fecha y permite editarlos", async () => {
    const storage = new MemoryStorage();
    const firstApi = createDemoApi(storage);
    const initial = await firstApi.bootstrap();
    await firstApi.saveSettings(initial.settings);
    const persisted = JSON.parse(storage.getItem(DEMO_STORAGE_KEY)!) as {
      version: number;
      customers: Array<{ updatedAt?: string }>;
    };
    persisted.version = 6;
    delete persisted.customers[0]!.updatedAt;
    storage.setItem(DEMO_STORAGE_KEY, JSON.stringify(persisted));

    const migratedApi = createDemoApi(storage);
    const customer = (await migratedApi.searchCustomers("Ana"))[0]!;
    expect(customer.updatedAt).toBeTruthy();
    await expect(
      migratedApi.updateCustomer({
        customerId: customer.id,
        expectedUpdatedAt: customer.updatedAt,
        name: customer.name,
        phone: customer.phone,
        notes: customer.notes,
        addresses: customer.addresses,
      }),
    ).resolves.toMatchObject({ id: customer.id });
  });

  it("permite abrir un pedido, agregar productos y cobrarlo", async () => {
    const api = createDemoApi(new MemoryStorage());
    const data = await api.bootstrap();
    const order = await api.createOrder({
      type: "DINE_IN",
      tableId: "table-3",
      waiterUserId: "user-waiter",
    });
    const withItem = await api.addOrderItem({
      orderId: order.id,
      productId: "prod-muzza",
      quantity: 2,
    });
    await api.confirmOrder({ orderId: order.id });
    const paid = await api.payOrder({
      orderId: order.id,
      payments: [
        {
          methodCode: "CASH",
          amountMinor: withItem.totalMinor,
          receivedMinor: withItem.totalMinor,
        },
      ],
    });

    expect(data.cashSession).not.toBeNull();
    expect(withItem.totalMinor).toBe(3_000_000);
    expect(paid.paymentStatus).toBe("PAID");
    expect(
      (await api.bootstrap()).tables.find((table) => table.id === "table-3")
        ?.currentOrderId,
    ).toBe(order.id);
    const after = await api.bootstrap();
    expect(after.dashboard.orderCount).toBeGreaterThanOrEqual(1);
    expect(after.dashboard.byType.DINE_IN).toBeGreaterThanOrEqual(
      withItem.totalMinor,
    );
    expect(after.cashSession?.cashSalesMinor).toBeGreaterThanOrEqual(
      withItem.totalMinor,
    );
    expect(after.cashSession?.expectedAmountMinor).toBeGreaterThan(
      after.cashSession?.openingAmountMinor ?? 0,
    );
  });

  it("edita y quita la observación de comanda de un producto", async () => {
    const api = createDemoApi(new MemoryStorage());
    const order = await api.createOrder({
      type: "DINE_IN",
      tableId: "table-3",
      waiterUserId: "user-waiter",
    });
    const populated = await api.addOrderItem({
      orderId: order.id,
      productId: "prod-muzza",
    });
    const itemId = populated.items[0]!.id;

    await expect(
      api.updateOrderItemNotes({
        orderId: order.id,
        itemId,
        notes: "  Sin queso · alergia  ",
      }),
    ).resolves.toMatchObject({
      items: [{ id: itemId, notes: "Sin queso · alergia" }],
    });
    await expect(
      api.updateOrderItemNotes({
        orderId: order.id,
        itemId,
        notes: "x".repeat(501),
      }),
    ).rejects.toThrow(/500 caracteres/);
    await expect(
      api.updateOrderItemNotes({ orderId: order.id, itemId, notes: "   " }),
    ).resolves.toMatchObject({ items: [{ id: itemId, notes: null }] });
  });

  it("registra cobro no efectivo en resumen sin aumentar efectivo esperado", async () => {
    const api = createDemoApi(new MemoryStorage());
    const before = await api.bootstrap();
    const order = await api.createOrder({
      type: "DINE_IN",
      tableId: "table-4",
      waiterUserId: "user-waiter",
    });
    const withItem = await api.addOrderItem({
      orderId: order.id,
      productId: "prod-muzza",
      quantity: 1,
    });
    await api.confirmOrder({ orderId: order.id });
    await api.payOrder({
      orderId: order.id,
      payments: [{ methodCode: "TRANSFER", amountMinor: withItem.totalMinor }],
    });
    const after = await api.bootstrap();
    expect(after.dashboard.orderCount).toBe(before.dashboard.orderCount + 1);
    expect(after.dashboard.byType.DINE_IN).toBe(
      before.dashboard.byType.DINE_IN + withItem.totalMinor,
    );
    expect(after.cashSession?.expectedAmountMinor).toBe(
      before.cashSession?.expectedAmountMinor,
    );
    expect(after.cashSession?.cashSalesMinor).toBe(
      before.cashSession?.cashSalesMinor,
    );
  });

  it.each([
    ["DINE_IN", "CASH"],
    ["DINE_IN", "TRANSFER"],
    ["TAKEAWAY", "CASH"],
    ["TAKEAWAY", "TRANSFER"],
    ["DELIVERY", "CASH"],
    ["DELIVERY", "TRANSFER"],
  ] as const)(
    "refleja %s cobrado con %s en resumen y caja",
    async (type, methodCode) => {
      const api = createDemoApi(new MemoryStorage());
      const before = await api.bootstrap();
      const order = await api.createOrder({
        type,
        ...(type === "DINE_IN"
          ? { tableId: "table-3", waiterUserId: "user-waiter" }
          : {
              customerName: `Cliente ${type}`,
              customerPhone: "11 5555-0101",
              deliveryAddress: "Calle Matriz 123",
            }),
      });
      const populated = await api.addOrderItem({
        orderId: order.id,
        productId: "prod-muzza",
      });
      await api.confirmOrder({ orderId: order.id });
      await api.payOrder({
        orderId: order.id,
        payments: [
          {
            methodCode,
            amountMinor: populated.totalMinor,
            ...(methodCode === "CASH"
              ? { receivedMinor: populated.totalMinor }
              : {}),
          },
        ],
      });

      const after = await api.bootstrap();
      expect(after.dashboard.salesTotalMinor).toBe(
        before.dashboard.salesTotalMinor + populated.totalMinor,
      );
      expect(after.dashboard.byType[type]).toBe(
        before.dashboard.byType[type] + populated.totalMinor,
      );
      expect(
        after.dashboard.byPaymentMethod.find(
          (method) => method.code === methodCode,
        )?.amountMinor,
      ).toBe(
        (before.dashboard.byPaymentMethod.find(
          (method) => method.code === methodCode,
        )?.amountMinor ?? 0) + populated.totalMinor,
      );
      expect(after.cashSession?.salesTotalMinor).toBe(
        (before.cashSession?.salesTotalMinor ?? 0) + populated.totalMinor,
      );
      expect(after.cashSession?.salesByType?.[type]).toBe(
        (before.cashSession?.salesByType?.[type] ?? 0) + populated.totalMinor,
      );
      expect(
        after.cashSession?.salesByPaymentMethod?.find(
          (method) => method.code === methodCode,
        )?.amountMinor,
      ).toBe(
        (before.cashSession?.salesByPaymentMethod?.find(
          (method) => method.code === methodCode,
        )?.amountMinor ?? 0) + populated.totalMinor,
      );
      const expectedCashDelta =
        methodCode === "CASH" ? populated.totalMinor : 0;
      expect(after.cashSession?.expectedAmountMinor).toBe(
        (before.cashSession?.expectedAmountMinor ?? 0) + expectedCashDelta,
      );
      expect(after.cashSession?.cashSalesMinor).toBe(
        (before.cashSession?.cashSalesMinor ?? 0) + expectedCashDelta,
      );
    },
  );

  it("autoriza un precio manual al agregar y editar una línea sin modificar el catálogo", async () => {
    const api = createDemoApi(new MemoryStorage());
    const order = await api.createOrder({
      type: "DINE_IN",
      tableId: "table-3",
      waiterUserId: "user-waiter",
    });
    const originalPrice = (await api.bootstrap()).products
      .find((product) => product.id === "prod-muzza")!
      .prices.find((price) => price.priceListCode === "SALON")!.amountMinor;

    await expect(
      api.addOrderItem({
        orderId: order.id,
        productId: "prod-muzza",
        unitPriceMinorOverride: 1_250_000,
        authorizerPin: "0000",
      }),
    ).rejects.toThrow("1234");
    const updated = await api.addOrderItem({
      orderId: order.id,
      productId: "prod-muzza",
      quantity: 2,
      unitPriceMinorOverride: 1_250_000,
      authorizerPin: "1234",
    });

    expect(updated.items).toHaveLength(1);
    expect(updated.items[0]).toMatchObject({
      unitPriceMinorSnapshot: 1_250_000,
      lineTotalMinor: 2_500_000,
    });
    const change = {
      orderId: order.id,
      itemId: updated.items[0]!.id,
      unitPriceMinor: 1_300_000,
      authorizerPin: "0000",
    };
    await expect(api.updateOrderItemPrice(change)).rejects.toThrow("1234");
    const repriced = await api.updateOrderItemPrice({
      ...change,
      authorizerPin: "1234",
    });
    expect(repriced.items).toEqual([
      {
        ...updated.items[0],
        unitPriceMinorSnapshot: 1_300_000,
        lineTotalMinor: 2_600_000,
      },
    ]);
    expect(repriced.totalMinor).toBe(2_600_000);
    expect(
      (await api.bootstrap()).products
        .find((product) => product.id === "prod-muzza")!
        .prices.find((price) => price.priceListCode === "SALON")!.amountMinor,
    ).toBe(originalPrice);
  });

  it("edita datos del borrador y actualiza el costo de la dirección como SQLite", async () => {
    const api = createDemoApi(new MemoryStorage());
    const customer = await api.createCustomer({
      name: "Cliente con dos destinos",
      phone: "11 2222-8080",
      addresses: [
        {
          label: "Casa",
          address: "Centro 100",
          deliveryFeeMinor: 200_000,
        },
        {
          label: "Quinta",
          address: "Ruta 5 km 20",
          deliveryFeeMinor: 500_000,
        },
      ],
    });
    const draft = await api.createOrder({
      type: "DELIVERY",
      customerId: customer.id,
      customerAddressId: customer.addresses[0]!.id,
      customerName: customer.name,
      customerPhone: customer.phone,
      deliveryAddress: customer.addresses[0]!.address,
      deliveryFeeMinor: 225_000,
    });
    const withItem = await api.addOrderItem({
      orderId: draft.id,
      productId: "prod-muzza",
    });
    const updated = await api.updateDraftOrder({
      orderId: draft.id,
      type: "DELIVERY",
      customerId: customer.id,
      customerAddressId: customer.addresses[1]!.id,
      customerName: customer.name,
      customerPhone: customer.phone,
      deliveryAddress: customer.addresses[1]!.address,
      deliveryFeeMinor: 575_000,
      notes: "Portón lateral",
    });

    expect(updated.items).toHaveLength(withItem.items.length);
    expect(updated).toMatchObject({
      deliveryAddressSnapshot: "Ruta 5 km 20",
      deliveryFeeMinor: 575_000,
      notes: "Portón lateral",
    });
    expect(
      (await api.searchCustomers("Ruta 5"))[0]!.addresses[1],
    ).toMatchObject({ deliveryFeeMinor: 575_000 });
    await api.updateDraftOrder({ orderId: draft.id, type: "TAKEAWAY" });
    const converted = await api.updateDraftOrder({
      orderId: draft.id,
      type: "DELIVERY",
      customerId: customer.id,
      customerAddressId: customer.addresses[1]!.id,
      deliveryFeeMinor: 600_000,
    });
    expect(converted.deliveryFeeMinor).toBe(600_000);
    expect(
      (await api.searchCustomers("Ruta 5"))[0]!.addresses[1],
    ).toMatchObject({ deliveryFeeMinor: 575_000 });
  });

  it("corrige datos de un pedido confirmado e impreso antes de cobrarlo", async () => {
    const api = createDemoApi(new MemoryStorage());
    const draft = await api.createOrder({
      type: "DELIVERY",
      customerName: "Cliente original",
      customerPhone: "11 4222-1000",
      deliveryAddress: "Calle Uno 100",
      deliveryFeeMinor: 200_000,
    });
    await api.addOrderItem({
      orderId: draft.id,
      productId: "prod-muzza",
    });
    await api.confirmOrder({ orderId: draft.id });
    await api.printOrder({ orderId: draft.id, kind: "KITCHEN_ORDER" });

    const updated = await api.updateDraftOrder({
      orderId: draft.id,
      type: "DELIVERY",
      customerName: "Cliente corregido",
      customerPhone: "11 4222-2000",
      deliveryAddress: "Calle Dos 200",
      deliveryFeeMinor: 350_000,
    });

    expect(updated).toMatchObject({
      lifecycleStatus: "CONFIRMED",
      customerNameSnapshot: "Cliente corregido",
      deliveryAddressSnapshot: "Calle Dos 200",
      deliveryFeeMinor: 350_000,
    });
  });

  it("protege acciones sensibles con el PIN de demostración", async () => {
    const api = createDemoApi(new MemoryStorage());
    await expect(
      api.cancelOrder({
        orderId: "order-1001",
        reason: "Prueba",
        authorizerPin: "0000",
      }),
    ).rejects.toThrow("1234");
    await expect(
      api.cancelOrder({
        orderId: "order-1001",
        reason: "Prueba",
        authorizerPin: "1234",
      }),
    ).resolves.toMatchObject({ operationalStatus: "CANCELLED" });
  });

  it("cierra la caja demo separando arqueo, cambio final y retiro", async () => {
    const api = createDemoApi(new MemoryStorage());
    await resolvePendingOrdersForTest(api);
    const closed = await api.closeCashSession({
      countedAmountMinor: 7_350_000,
      closingFloatAmountMinor: 3_000_000,
      force: true,
      reason: "Fin de turno demo",
      authorizerPin: "1234",
    });
    expect(closed).toMatchObject({
      differenceMinor: 0,
      closingFloatAmountMinor: 3_000_000,
      cashRemovedAmountMinor: 4_350_000,
      floatDifferenceMinor: -2_000_000,
      cashSalesMinor: 2_350_000,
    });
    expect((await api.bootstrap()).cashSession).toBeNull();
  });

  it("informa las diferencias de caja separadas por turno", async () => {
    const api = createDemoApi(new MemoryStorage());
    await resolvePendingOrdersForTest(api);
    const closed = await api.closeCashSession({
      countedAmountMinor: 8_000_000,
      closingFloatAmountMinor: 5_000_000,
      force: true,
      reason: "Diferencia de prueba",
      authorizerPin: "1234",
    });
    const current = await api.openCashSession({
      openingAmountMinor: 5_000_000,
    });

    const report = await api.getDetailedReport({
      dateFrom: closed.businessDate,
      dateTo: closed.businessDate,
    });

    expect(report.cash.differencesMinor).toBe(650_000);
    expect(report.cash.sessions).toEqual([
      expect.objectContaining({
        id: current.id,
        status: "OPEN",
        differenceMinor: null,
      }),
      expect.objectContaining({
        id: closed.id,
        status: "CLOSED",
        differenceMinor: 650_000,
      }),
    ]);
  });

  it("ignora rendiciones de otros turnos al cerrar y conserva su estado", async () => {
    const storage = new MemoryStorage();
    await createDemoApi(storage).bootstrap();
    const saved = JSON.parse(storage.getItem(DEMO_STORAGE_KEY)!);
    saved.data.settings.allowCloseWithPendingOrders = true;
    saved.data.orders = saved.data.orders.map(
      (order: { operationalStatus: string }) => ({
        ...order,
        operationalStatus: "DELIVERED",
      }),
    );
    saved.data.deliveryLedger[0].cashSessionId = "cash-session-A";
    storage.setItem(DEMO_STORAGE_KEY, JSON.stringify(saved));

    const api = createDemoApi(storage);
    const current = (await api.bootstrap()).cashSession!;
    await expect(
      api.closeCashSession({ countedAmountMinor: current.expectedAmountMinor }),
    ).resolves.toMatchObject({ status: "CLOSED" });

    expect((await api.bootstrap()).deliveryLedger[0]).toMatchObject({
      cashSessionId: "cash-session-A",
      status: "PENDING",
      settledAmountMinor: 0,
    });
  });

  it("bloquea el cierre por una rendición pendiente del turno actual", async () => {
    const storage = new MemoryStorage();
    await createDemoApi(storage).bootstrap();
    const saved = JSON.parse(storage.getItem(DEMO_STORAGE_KEY)!);
    const sessionId = saved.data.cashSession.id;
    saved.data.settings.allowCloseWithPendingOrders = true;
    saved.data.orders = saved.data.orders.map(
      (order: { operationalStatus: string }) => ({
        ...order,
        operationalStatus: "DELIVERED",
      }),
    );
    saved.data.deliveryLedger[0].cashSessionId = sessionId;
    storage.setItem(DEMO_STORAGE_KEY, JSON.stringify(saved));

    const api = createDemoApi(storage);
    const current = (await api.bootstrap()).cashSession!;
    await expect(
      api.closeCashSession({ countedAmountMinor: current.expectedAmountMinor }),
    ).rejects.toThrow(/rendición\(es\) de delivery pendiente/i);
  });

  it("restablece el almacenamiento aislado", () => {
    const storage = new MemoryStorage();
    storage.setItem(DEMO_STORAGE_KEY, "cambios");
    resetDemoData(storage);
    expect(storage.getItem(DEMO_STORAGE_KEY)).toBeNull();
  });

  it("crea clientes y repartidores operativos sin pedir PIN propio", async () => {
    const api = createDemoApi(new MemoryStorage());
    const customer = await api.createCustomer({
      name: "Cliente desde pedido",
      phone: "11 2222-3333",
      address: "Calle 123",
      notes: "Prefiere WhatsApp",
    });
    const driver = await api.createDriver({
      fullName: "Repartidor demo",
      authorizerPin: "1234",
    });

    expect((await api.searchCustomers("Cliente desde"))[0]).toMatchObject({
      id: customer.id,
      phone: "11 2222-3333",
      notes: "Prefiere WhatsApp",
    });
    expect(await api.searchCustomers("")).toContainEqual(customer);
    expect((await api.searchCustomers("Calle 123"))[0]?.id).toBe(customer.id);
    expect(driver).toMatchObject({
      roleCode: "DELIVERY_DRIVER",
      fullName: "Repartidor demo",
    });
    expect(driver.staffNumber).toBeGreaterThan(0);
    const customDriver = await api.createDriver({
      staffNumber: 88,
      fullName: "Repartidor con número",
      authorizerPin: "1234",
    });
    expect(customDriver.staffNumber).toBe(88);
    await expect(
      api.createDriver({
        staffNumber: 88,
        fullName: "Repartidor duplicado",
        authorizerPin: "1234",
      }),
    ).rejects.toThrow("ya está ocupado");
    await expect(
      api.createCustomer({
        name: "Cliente desde pedido",
        phone: "11-2222-3333",
      }),
    ).rejects.toThrow("duplicado exacto");
    await expect(
      api.createCustomer({
        name: "Familiar del cliente",
        phone: "11-2222-3333",
      }),
    ).resolves.toMatchObject({ name: "Familiar del cliente" });
    const updated = await api.updateCustomer({
      customerId: customer.id,
      expectedUpdatedAt: customer.updatedAt,
      name: "Cliente editado",
      phone: "11 2222-4444",
      addresses: [
        {
          id: customer.addresses[0]!.id,
          label: "Principal",
          address: "Calle 123",
        },
        { label: "Trabajo", address: "Avenida 456" },
      ],
    });
    expect(updated.addresses.map((address) => address.address)).toEqual([
      "Calle 123",
      "Avenida 456",
    ]);
    expect(updated.addresses[0]!.id).toBe(customer.addresses[0]!.id);

    await expect(
      api.updateCustomer({
        customerId: customer.id,
        expectedUpdatedAt: customer.updatedAt,
        name: "Intento obsoleto",
        phone: customer.phone,
        addresses: updated.addresses,
      }),
    ).rejects.toThrow("otra ventana");
  });

  it("pagina la búsqueda demo con total y páginas estables", async () => {
    const api = createDemoApi(new MemoryStorage());
    for (let index = 0; index < 27; index += 1) {
      await api.createCustomer({
        name: `Cliente escala ${String(index).padStart(2, "0")}`,
        phone: `26 2600-${String(index).padStart(4, "0")}`,
      });
    }

    const first = await api.searchCustomersPage({
      query: "Cliente escala",
      page: 1,
      pageSize: 10,
    });
    const last = await api.searchCustomersPage({
      query: "Cliente escala",
      page: 99,
      pageSize: 10,
    });

    expect(first).toMatchObject({
      total: 27,
      page: 1,
      pageSize: 10,
      pageCount: 3,
    });
    expect(first.items).toHaveLength(10);
    expect(first.items[0]?.name).toBe("Cliente escala 00");
    expect(last.page).toBe(3);
    expect(last.items).toHaveLength(7);
    expect(last.items[0]?.name).toBe("Cliente escala 20");
  });

  it("exige motivo y PIN al archivar o reactivar y conserva el historial", async () => {
    const api = createDemoApi(new MemoryStorage());
    const client = await api.createCustomer({ name: "Ficha de prueba", phone: "11 5555-0123" });
    const profile = () => api.getCustomerProfile({ customerId: client.id, page: 1, pageSize: 10 });
    for (const active of [false, true]) {
      const before = await profile();
      const auditBefore = await api.getAuditLog({ limit: 100 });
      const request = { customerId: client.id, active, reason: "  Cambio autorizado  ", authorizerPin: "1234" };
      for (const reason of ["", " abc "]) {
        await expect(api.setCustomerActive({ ...request, reason })).rejects.toThrow("motivo");
      }
      await expect(api.setCustomerActive({ ...request, authorizerPin: "0000" })).rejects.toThrow("PIN");
      expect(await profile()).toEqual(before);
      expect(await api.getAuditLog({ limit: 100 })).toEqual(auditBefore);
      await expect(api.setCustomerActive(request)).resolves.toMatchObject({ id: client.id, active });
      const after = await profile();
      expect(after.history).toEqual(before.history);
      expect(after.customer.active).toBe(active);
      if (!active) {
        expect(await api.getAuditLog({ limit: 100 })).toEqual(expect.arrayContaining([
          expect.objectContaining({ entityId: client.id, action: "CUSTOMER_ARCHIVED", reason: "Cambio autorizado" }),
        ]));
      }
    }
  });

  it("fusiona, archiva y calcula el perfil completo en demo", async () => {
    const api = createDemoApi(new MemoryStorage());
    const source = await api.createCustomer({
      name: "Duplicado demo origen",
      phone: "26 2666-1000",
      tags: ["Frecuente"],
      preferences: "Sin sal",
      addresses: [{ label: "Casa", address: "Ruta Demo 10" }],
    });
    const target = await api.createCustomer({
      name: "Receptor demo",
      phone: "26 2666-2000",
      tags: ["Empresa"],
      addresses: [{ label: "Trabajo", address: "Centro Demo 20" }],
    });

    for (const reason of ["    ", " abc "]) {
      await expect(api.mergeCustomers({
        sourceCustomerId: source.id, targetCustomerId: target.id,
        reason, authorizerPin: "1234",
      })).rejects.toThrow("motivo");
    }
    const merged = await api.mergeCustomers({
      sourceCustomerId: source.id,
      targetCustomerId: target.id,
      reason: "Duplicado confirmado",
      authorizerPin: "1234",
    });
    expect(merged.tags).toEqual(
      expect.arrayContaining(["Frecuente", "Empresa"]),
    );
    expect(merged.addresses).toHaveLength(2);
    expect(
      (
        await api.searchCustomersPage({
          query: "Duplicado demo",
          page: 1,
          pageSize: 10,
          status: "ARCHIVED",
        })
      ).items[0],
    ).toMatchObject({ active: false, mergedIntoCustomerId: target.id });
    await expect(
      api.setCustomerActive({
        customerId: source.id,
        active: true,
        reason: "No corresponde",
        authorizerPin: "1234",
      }),
    ).rejects.toThrow("fusionada");
    await expect(
      api.getCustomerProfile({ customerId: target.id, page: 1, pageSize: 10 }),
    ).resolves.toMatchObject({
      customer: { id: target.id },
      metrics: { orderCount: 0, averageTicketMinor: 0 },
      history: { total: 0 },
    });
    await expect(
      api.setCustomerActive({
        customerId: target.id,
        active: false,
        reason: "Sin actividad",
        authorizerPin: "1234",
      }),
    ).resolves.toMatchObject({ active: false });
  });

  it("rechaza una fusión demo que excede etiquetas sin alterar las fichas", async () => {
    const api = createDemoApi(new MemoryStorage());
    const source = await api.createCustomer({
      name: "Origen fusión",
      phone: "26 2888-1000",
      tags: Array.from({ length: 7 }, (_, i) => `Origen${i}`),
    });
    const target = await api.createCustomer({
      name: "Destino fusión",
      phone: "26 2888-2000",
      tags: Array.from({ length: 6 }, (_, i) => `Destino${i}`),
    });
    await expect(
      api.mergeCustomers({
        sourceCustomerId: source.id,
        targetCustomerId: target.id,
        reason: "Prueba",
        authorizerPin: "1234",
      }),
    ).rejects.toThrow("hasta 12 etiquetas");
    await expect(
      api.searchCustomersPage({
        query: "Origen fusión",
        page: 1,
        pageSize: 10,
        status: "ACTIVE",
      }),
    ).resolves.toMatchObject({
      items: [expect.objectContaining({ active: true })],
    });
    await expect(
      api.searchCustomersPage({
        query: "Destino fusión",
        page: 1,
        pageSize: 10,
        status: "ACTIVE",
      }),
    ).resolves.toMatchObject({
      items: [expect.objectContaining({ tags: target.tags })],
    });
  });

  it("no muta direcciones duplicadas de origen si la validación de fusión falla", async () => {
    const api = createDemoApi(new MemoryStorage());
    const sourceAddresses = [
      {
        label: "Casa A",
        address: "Calle repetida 1",
        deliveryFeeMinor: 100,
        notes: "referencia A",
      },
      {
        label: "Casa B",
        address: "CALLE REPETIDA 1",
        deliveryFeeMinor: 200,
        notes: "referencia B",
      },
    ];
    const source = await api.createCustomer({
      name: "Origen con direcciones repetidas",
      phone: "26 2999-1000",
      notes: "s".repeat(800),
      addresses: sourceAddresses,
    });
    const target = await api.createCustomer({
      name: "Destino con notas largas",
      phone: "26 2999-2000",
      notes: "t".repeat(250),
    });
    await expect(
      api.mergeCustomers({
        sourceCustomerId: source.id,
        targetCustomerId: target.id,
        reason: "Validar no mutación",
        authorizerPin: "1234",
      }),
    ).rejects.toThrow("No se fusionaron las fichas");
    const unchangedSource = (
      await api.searchCustomersPage({
        query: source.name,
        page: 1,
        pageSize: 1,
        status: "ACTIVE",
      })
    ).items[0]!;
    expect(
      unchangedSource.addresses.map(({ deliveryFeeMinor, notes }) => ({
        deliveryFeeMinor,
        notes,
      })),
    ).toEqual([
      { deliveryFeeMinor: 100, notes: "referencia A" },
      { deliveryFeeMinor: 200, notes: "referencia B" },
    ]);
    await expect(
      api.searchCustomersPage({
        query: target.name,
        page: 1,
        pageSize: 1,
        status: "ACTIVE",
      }),
    ).resolves.toMatchObject({
      items: [
        expect.objectContaining({ notes: "t".repeat(250), addresses: [] }),
      ],
    });
  });

  it("permite cargar productos antes del cliente y exige sus datos al confirmar", async () => {
    const api = createDemoApi(new MemoryStorage());
    const product = (await api.bootstrap()).products.find(
      (item) => item.active,
    )!;
    const draft = await api.createOrder({ type: "TAKEAWAY" });
    await api.addOrderItem({ orderId: draft.id, productId: product.id });
    await expect(api.confirmOrder({ orderId: draft.id })).rejects.toThrow(
      "nombre",
    );
    await api.updateDraftOrder({
      orderId: draft.id,
      type: "TAKEAWAY",
      customerName: "Cliente",
    });
    await expect(api.confirmOrder({ orderId: draft.id })).rejects.toThrow(
      "teléfono",
    );
    const delivery = await api.createOrder({
      type: "DELIVERY",
      customerName: "Cliente",
      customerPhone: "11 3333-4444",
    });
    await api.addOrderItem({ orderId: delivery.id, productId: product.id });
    await expect(api.confirmOrder({ orderId: delivery.id })).rejects.toThrow(
      "dirección",
    );
  });

  it("no permite cancelar por la transición genérica ni sin devolución", async () => {
    const api = createDemoApi(new MemoryStorage());
    const order = await api.createOrder({
      type: "TAKEAWAY",
      customerName: "Cliente cancelación",
      customerPhone: "11 4000-9999",
    });
    await api.addOrderItem({ orderId: order.id, productId: "prod-muzza" });
    await api.confirmOrder({ orderId: order.id });
    const populated = (await api.bootstrap()).orders.find(
      (candidate) => candidate.id === order.id,
    )!;
    await api.payOrder({
      orderId: order.id,
      payments: [{ methodCode: "CASH", amountMinor: populated.totalMinor }],
    });
    await expect(
      api.updateOrderStatus({ orderId: order.id, status: "CANCELLED" }),
    ).rejects.toThrow("Cancelar pedido");
    await expect(
      api.cancelOrder({
        orderId: order.id,
        reason: "duplicado",
        authorizerPin: "1234",
      }),
    ).rejects.toThrow("devolución");
  });

  it("genera el pendiente al entregar con el repartidor reasignado e impide reabrir el pedido", async () => {
    const api = createDemoApi(new MemoryStorage());
    const driverA = await api.createDriver({
      fullName: "Repartidor A",
      authorizerPin: "1234",
    });
    const driverB = await api.createDriver({
      fullName: "Repartidor B",
      authorizerPin: "1234",
    });
    const bootstrap = await api.bootstrap();
    await api.saveSettings({
      ...bootstrap.settings,
      deliveryFeeBelongsToDriver: false,
    });
    const order = await api.createOrder({
      type: "DELIVERY",
      customerName: "Cliente",
      customerPhone: "11 2222-1212",
      deliveryAddress: "Calle 10",
      deliveryFeeMinor: 10_000,
      driverUserId: driverA.id,
    });
    const populated = await api.addOrderItem({
      orderId: order.id,
      productId: "prod-muzza",
    });
    await api.confirmOrder({ orderId: order.id });
    const paid = await api.payOrder({
      orderId: order.id,
      collectedByDriver: true,
      payments: [{ methodCode: "CASH", amountMinor: populated.totalMinor }],
    });
    const ledger = async () => (await api.bootstrap()).deliveryLedger.filter(row => row.orderId === order.id);
    expect(paid.driverUserId).toBe(driverA.id);
    expect(await ledger()).toEqual([]);
    await api.assignDeliveryDriver({
      orderId: order.id,
      driverUserId: driverB.id,
    });
    await api.updateOrderStatus({ orderId: order.id, status: "READY" });
    await api.updateOrderStatus({
      orderId: order.id,
      status: "OUT_FOR_DELIVERY",
    });
    await api.updateOrderStatus({ orderId: order.id, status: "DELIVERED" });
    expect(await ledger()).toEqual([expect.objectContaining({
      status: "PENDING", direction: "DRIVER_OWES_BUSINESS", driverUserId: driverB.id,
      amountDueMinor: populated.totalMinor, settledAmountMinor: 0,
    })]);
    await api.refundPayment({
      orderId: order.id,
      paymentId: paid.payments[0]!.id,
      amountMinor: 1_000,
      reason: "Devolución parcial",
      authorizerPin: "1234",
    });
    expect(
      (await api.bootstrap()).deliveryLedger.find(
        (row) => row.orderId === order.id,
      ),
    ).toMatchObject({
      status: "PENDING",
      amountDueMinor: populated.totalMinor - 1_000,
    });
    await expect(
      api.updateOrderStatus({ orderId: order.id, status: "READY" }),
    ).rejects.toThrow("No se puede pasar");
    expect(paid.paymentStatus).toBe("PAID");
  });

  it("permite cambiar retiro/envío conservando productos y ajustando saldo con devolución exacta", async () => {
    const api = createDemoApi(new MemoryStorage());
    const customer = await api.createCustomer({
      name: "Cliente cambio modalidad",
      phone: "11 4000-1212",
      addresses: [{ label: "Casa", address: "Calle Uno 10" }],
    });
    const order = await api.createOrder({
      type: "TAKEAWAY",
      customerId: customer.id,
      customerName: customer.name,
      customerPhone: customer.phone,
    });
    const withItem = await api.addOrderItem({
      orderId: order.id,
      productId: "prod-muzza",
    });
    const originalPrice = withItem.items[0]!.unitPriceMinorSnapshot;
    await api.confirmOrder({ orderId: order.id });
    const paid = await api.payOrder({
      orderId: order.id,
      payments: [{ methodCode: "CASH", amountMinor: withItem.totalMinor }],
    });
    const delivery = await api.updateDraftOrder({
      orderId: order.id,
      type: "DELIVERY",
      customerId: customer.id,
      customerName: customer.name,
      customerPhone: customer.phone,
      deliveryAddress: customer.addresses[0]!.address,
      deliveryFeeMinor: 50_000,
      authorizerPin: "1234",
      reason: "Cliente pidió envío",
    });
    expect(delivery).toMatchObject({
      type: "DELIVERY",
      paymentStatus: "PARTIALLY_PAID",
      deliveryAddressSnapshot: "Calle Uno 10",
    });
    expect(delivery.items[0]!.unitPriceMinorSnapshot).toBe(originalPrice);
    const paidDelivery = await api.payOrder({
      orderId: order.id,
      payments: [{ methodCode: "CASH", amountMinor: 50_000 }],
    });
    const convertedBack = await api.updateDraftOrder({
      orderId: order.id,
      type: "TAKEAWAY",
      customerId: customer.id,
      customerName: customer.name,
      customerPhone: customer.phone,
      deliveryFeeMinor: 0,
      refunds: [
        { paymentId: paidDelivery.payments[1]!.id, amountMinor: 50_000 },
      ],
      authorizerPin: "1234",
      reason: "Cliente retira",
    });
    expect(convertedBack).toMatchObject({
      type: "TAKEAWAY",
      paymentStatus: "PAID",
      deliveryAddressSnapshot: null,
      deliveryFeeMinor: 0,
    });
  });

  it("el efectivo cobrado por el repartidor no entra en caja demo", async () => {
    const storage = new MemoryStorage();
    const api = createDemoApi(storage);
    const driver = await api.createDriver({
      fullName: "Repartidor efectivo",
      authorizerPin: "1234",
    });
    const order = await api.createOrder({
      type: "DELIVERY",
      customerName: "Cliente delivery",
      customerPhone: "11 4000-3131",
      deliveryAddress: "Calle Dos 20",
      deliveryFeeMinor: 10_000,
      driverUserId: driver.id,
    });
    const populated = await api.addOrderItem({
      orderId: order.id,
      productId: "prod-muzza",
    });
    await api.confirmOrder({ orderId: order.id });
    const before = (await api.bootstrap()).cashSession!.expectedAmountMinor;
    const delivered = await api.completeOrder({
      orderId: order.id,
      collectedByDriver: true,
      finalStatus: "DELIVERED",
      payments: [{ methodCode: "CASH", amountMinor: populated.totalMinor }],
    });
    const after = await api.bootstrap();
    expect(delivered.collectedByDriver).toBe(true);
    expect(after.cashSession!.expectedAmountMinor).toBe(before);
    const saved = JSON.parse(storage.getItem(DEMO_STORAGE_KEY)!);
    expect(
      saved.movements.filter(
        (movement: any) =>
          movement.orderId === order.id && movement.type === "SALE",
      ),
    ).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          amountMinor: populated.totalMinor,
          affectsCash: false,
        }),
      ]),
    );
  });

  it("al convertir un envío cobrado por el repartidor exige rendir el neto en caja", async () => {
    const api = createDemoApi(new MemoryStorage());
    const driver = await api.createDriver({
      fullName: "Repartidor modalidad",
      authorizerPin: "1234",
    });
    const order = await api.createOrder({
      type: "DELIVERY",
      customerName: "Cliente modalidad",
      customerPhone: "11 4000-1214",
      deliveryAddress: "Calle Tres 30",
      deliveryFeeMinor: 20_000,
      driverUserId: driver.id,
    });
    const populated = await api.addOrderItem({
      orderId: order.id,
      productId: "prod-muzza",
    });
    await api.confirmOrder({ orderId: order.id });
    const paid = await api.payOrder({
      orderId: order.id,
      collectedByDriver: true,
      payments: [{ methodCode: "CASH", amountMinor: populated.totalMinor }],
    });
    const input = {
      orderId: order.id,
      type: "TAKEAWAY" as const,
      customerName: "Cliente modalidad",
      customerPhone: "11 4000-1214",
      refunds: [{ paymentId: paid.payments[0]!.id, amountMinor: 20_000 }],
      authorizerPin: "1234",
      reason: "Cliente retirará",
    };
    const before = (await api.bootstrap()).cashSession!.expectedAmountMinor;
    await expect(api.updateDraftOrder(input)).rejects.toThrow(
      "rendición física",
    );
    const converted = await api.updateDraftOrder({
      ...input,
      driverCashRemitted: true,
    });
    expect(converted).toMatchObject({
      type: "TAKEAWAY",
      collectedByDriver: false,
      paymentStatus: "PAID",
    });
    expect((await api.bootstrap()).cashSession!.expectedAmountMinor).toBe(
      before + populated.totalMinor - 20_000,
    );
  });

  it("sólo acepta cobros de repartidor en efectivo, con repartidor y responsable consistente", async () => {
    const api = createDemoApi(new MemoryStorage());
    const driver = await api.createDriver({
      fullName: "Repartidor responsable",
      authorizerPin: "1234",
    });
    const createDelivery = async () => {
      const order = await api.createOrder({
        type: "DELIVERY",
        customerName: "Cliente cobro",
        customerPhone: "11 4000-8181",
        deliveryAddress: "Calle 11",
        driverUserId: driver.id,
      });
      const populated = await api.addOrderItem({
        orderId: order.id,
        productId: "prod-muzza",
      });
      await api.confirmOrder({ orderId: order.id });
      return { order, populated };
    };
    const transfer = await createDelivery();
    const expectedBefore = (await api.bootstrap()).cashSession!
      .expectedAmountMinor;
    await expect(
      api.payOrder({
        orderId: transfer.order.id,
        collectedByDriver: true,
        payments: [
          {
            methodCode: "TRANSFER",
            amountMinor: transfer.populated.totalMinor,
          },
        ],
      }),
    ).rejects.toThrow("sólo puede rendir efectivo");
    expect(
      (await api.bootstrap()).orders.find(
        (candidate) => candidate.id === transfer.order.id,
      )!.payments,
    ).toHaveLength(0);
    expect((await api.bootstrap()).cashSession!.expectedAmountMinor).toBe(
      expectedBefore,
    );

    const noDriverOrder = await api.createOrder({
      type: "DELIVERY",
      customerName: "Cliente sin repartidor",
      customerPhone: "11 4000-8182",
      deliveryAddress: "Calle 12",
    });
    const noDriver = await api.addOrderItem({
      orderId: noDriverOrder.id,
      productId: "prod-muzza",
    });
    await api.confirmOrder({ orderId: noDriverOrder.id });
    await expect(
      api.payOrder({
        orderId: noDriverOrder.id,
        collectedByDriver: true,
        payments: [{ methodCode: "CASH", amountMinor: noDriver.totalMinor }],
      }),
    ).rejects.toThrow("Asigná un repartidor activo");

    const mixed = await createDelivery();
    const half = Math.floor(mixed.populated.totalMinor / 2);
    await expect(
      api.payOrder({
        orderId: mixed.order.id,
        collectedByDriver: true,
        payments: [
          { methodCode: "CASH", amountMinor: half },
          {
            methodCode: "TRANSFER",
            amountMinor: mixed.populated.totalMinor - half,
          },
        ],
      }),
    ).rejects.toThrow("sólo puede rendir efectivo");

    const businessFirst = await createDelivery();
    await api.payOrder({
      orderId: businessFirst.order.id,
      payments: [
        { methodCode: "CASH", amountMinor: businessFirst.populated.totalMinor },
      ],
    });
    const businessPayment = (await api.bootstrap()).orders.find(
      (candidate) => candidate.id === businessFirst.order.id,
    )!.payments[0]!;
    await api.refundPayment({
      orderId: businessFirst.order.id,
      paymentId: businessPayment.id,
      amountMinor: 10_000,
      reason: "Devolución parcial",
      authorizerPin: "1234",
    });
    const partial = (await api.bootstrap()).orders.find(
      (candidate) => candidate.id === businessFirst.order.id,
    )!.paidMinor;
    const afterBusinessPayment = (await api.bootstrap()).orders.find(
      (candidate) => candidate.id === businessFirst.order.id,
    )!;
    await expect(
      api.payOrder({
        orderId: businessFirst.order.id,
        collectedByDriver: true,
        payments: [
          {
            methodCode: "CASH",
            amountMinor: businessFirst.populated.totalMinor - partial,
          },
        ],
      }),
    ).rejects.toThrow("mismo responsable");
    expect(
      (await api.bootstrap()).orders.find(
        (candidate) => candidate.id === businessFirst.order.id,
      ),
    ).toMatchObject({
      paidMinor: afterBusinessPayment.paidMinor,
      collectedByDriver: false,
      paymentStatus: afterBusinessPayment.paymentStatus,
      payments: afterBusinessPayment.payments,
    });

    const driverFirst = await createDelivery();
    const driverPaid = await api.payOrder({
      orderId: driverFirst.order.id,
      collectedByDriver: true,
      payments: [
        { methodCode: "CASH", amountMinor: driverFirst.populated.totalMinor },
      ],
    });
    await api.refundPayment({
      orderId: driverFirst.order.id,
      paymentId: driverPaid.payments[0]!.id,
      amountMinor: 10_000,
      reason: "Devolución parcial",
      authorizerPin: "1234",
    });
    const driverRemaining = (await api.bootstrap()).orders.find(
      (candidate) => candidate.id === driverFirst.order.id,
    )!.paidMinor;
    const afterDriverPayment = (await api.bootstrap()).orders.find(
      (candidate) => candidate.id === driverFirst.order.id,
    )!;
    await expect(
      api.payOrder({
        orderId: driverFirst.order.id,
        payments: [{ methodCode: "CASH", amountMinor: driverRemaining }],
      }),
    ).rejects.toThrow("mismo responsable");
    expect(
      (await api.bootstrap()).orders.find(
        (candidate) => candidate.id === driverFirst.order.id,
      ),
    ).toMatchObject({
      paidMinor: afterDriverPayment.paidMinor,
      collectedByDriver: true,
      paymentStatus: afterDriverPayment.paymentStatus,
      payments: afterDriverPayment.payments,
    });
  });

  it("permite devolver sólo la deuda aún pendiente de cobro en cuenta corriente", async () => {
    const api = createDemoApi(new MemoryStorage());
    const customer = await api.createCustomer({
      name: "Cliente devolución deuda",
      phone: "11 4000-1414",
    });
    const order = await api.createOrder({
      type: "TAKEAWAY",
      customerId: customer.id,
      customerName: customer.name,
      customerPhone: customer.phone,
    });
    const populated = await api.addOrderItem({
      orderId: order.id,
      productId: "prod-muzza",
    });
    await api.confirmOrder({ orderId: order.id });
    const paid = await api.payOrder({
      orderId: order.id,
      payments: [{ methodCode: "ACCOUNT", amountMinor: populated.totalMinor }],
    });
    await api.settleCustomerAccount({
      customerId: customer.id,
      methodCode: "CASH",
      amountMinor: 100,
    });
    const refunded = await api.refundPayment({
      orderId: order.id,
      paymentId: paid.payments[0]!.id,
      amountMinor: 50,
      reason: "Ajuste",
      authorizerPin: "1234",
    });
    expect(refunded.payments[0]!.refundedMinor).toBe(50);
    await expect(
      api.refundPayment({
        orderId: order.id,
        paymentId: paid.payments[0]!.id,
        amountMinor: populated.totalMinor - 99,
        reason: "Exceso",
        authorizerPin: "1234",
      }),
    ).rejects.toThrow("cuenta ya cobrado");
  });

  it("mantiene el envío ganado en pedidos entregados y voltea saldo firmado al repartir una devolución", async () => {
    const api = createDemoApi(new MemoryStorage());
    const driver = await api.createDriver({
      fullName: "Repartidor fee ganado",
      authorizerPin: "1234",
    });
    const order = await api.createOrder({
      type: "DELIVERY",
      customerName: "Cliente devolución",
      customerPhone: "11 4000-7777",
      deliveryAddress: "Calle 7",
      deliveryFeeMinor: 20_000,
      driverUserId: driver.id,
    });
    const populated = await api.addOrderItem({
      orderId: order.id,
      productId: "prod-muzza",
    });
    await api.confirmOrder({ orderId: order.id });
    const delivered = await api.completeOrder({
      orderId: order.id,
      collectedByDriver: true,
      finalStatus: "DELIVERED",
      payments: [{ methodCode: "CASH", amountMinor: populated.totalMinor }],
    });
    const payment = delivered.payments[0]!;
    const foodRefund = populated.totalMinor - 20_000 + 5_000;
    await api.refundPayment({
      orderId: order.id,
      paymentId: payment.id,
      amountMinor: foodRefund,
      reason: "Devolución de productos",
      authorizerPin: "1234",
    });
    expect(
      (await api.bootstrap()).deliveryLedger.find(
        (row) => row.orderId === order.id,
      ),
    ).toMatchObject({
      direction: "BUSINESS_OWES_DRIVER",
      amountDueMinor: 5_000,
      status: "PENDING",
    });
    await api.refundPayment({
      orderId: order.id,
      paymentId: payment.id,
      reason: "Devolución total",
      authorizerPin: "1234",
    });
    expect(
      (await api.bootstrap()).deliveryLedger.find(
        (row) => row.orderId === order.id,
      ),
    ).toMatchObject({
      direction: "BUSINESS_OWES_DRIVER",
      amountDueMinor: 20_000,
      status: "PENDING",
    });
  });

  it.each(["actual", "con pendiente heredado"] as const)(
    "no deja una liquidación si se devuelve todo antes de entregar: perfil %s",
    async (profile) => {
      const storage = new MemoryStorage();
      let api = createDemoApi(storage);
      const bootstrap = await api.bootstrap();
      await api.saveSettings({
        ...bootstrap.settings,
        deliveryFeeBelongsToDriver: false,
      });
      const driver = await api.createDriver({
        fullName: "Repartidor no entregado",
        authorizerPin: "1234",
      });
      const order = await api.createOrder({
        type: "DELIVERY",
        customerName: "Cliente sin entrega",
        customerPhone: "11 4000-7878",
        deliveryAddress: "Calle 8",
        deliveryFeeMinor: 20_000,
        driverUserId: driver.id,
      });
      const populated = await api.addOrderItem({
        orderId: order.id,
        productId: "prod-muzza",
      });
      await api.confirmOrder({ orderId: order.id });
      const paid = await api.payOrder({
        orderId: order.id,
        collectedByDriver: true,
        payments: [{ methodCode: "CASH", amountMinor: populated.totalMinor }],
      });
      const entries = async () => (await api.bootstrap()).deliveryLedger.filter(row => row.orderId === order.id);
      expect(await entries()).toEqual([]);
      if (profile === "con pendiente heredado") {
        // Older profiles could already have a pending settlement before delivery.
        const stored = JSON.parse(storage.getItem(DEMO_STORAGE_KEY)!);
        const legacyId = "legacy-pending-" + order.id;
        stored.data.deliveryLedger.push({
          id: legacyId, orderId: order.id, orderNumber: order.number,
          cashSessionId: bootstrap.cashSession!.id, businessDate: bootstrap.cashSession!.businessDate,
          driverUserId: driver.id, driverName: driver.fullName,
          restaurantAmountMinor: populated.totalMinor - order.deliveryFeeMinor, deliveryFeeMinor: order.deliveryFeeMinor,
          direction: "DRIVER_OWES_BUSINESS", amountDueMinor: populated.totalMinor, settledAmountMinor: 0,
          status: "PENDING", createdAt: paid.updatedAt, settledAt: null,
        });
        storage.setItem(DEMO_STORAGE_KEY, JSON.stringify(stored));
        api = createDemoApi(storage);
        const other = await api.createDriver({ fullName: "Repartidor reasignado", authorizerPin: "1234" });
        await api.assignDeliveryDriver({ orderId: order.id, driverUserId: other.id });
        expect(await entries()).toEqual([expect.objectContaining({
          id: legacyId, driverUserId: other.id, status: "PENDING", amountDueMinor: populated.totalMinor,
        })]);
      }
      const refunded = await api.refundPayment({
        orderId: order.id,
        paymentId: paid.payments[0]!.id,
        reason: "Pedido cancelado antes de salir",
        authorizerPin: "1234",
      });
      expect(refunded.paidMinor).toBe(0);
      api = createDemoApi(storage);
      expect(await entries()).toEqual([]);
      expect((await api.bootstrap()).cashSession?.expectedAmountMinor).toBe(bootstrap.cashSession!.expectedAmountMinor);
    },
  );

  it("rechaza cambiar a retiro si la seña excedería el nuevo total y no modifica nada", async () => {
    const api = createDemoApi(new MemoryStorage());
    const order = await api.createOrder({
      type: "DELIVERY",
      customerName: "Cliente seña total",
      customerPhone: "11 4000-7778",
      deliveryAddress: "Calle 9",
      deliveryFeeMinor: 200_000,
    });
    const populated = await api.addOrderItem({
      orderId: order.id,
      productId: "prod-muzza",
    });
    await api.confirmOrder({ orderId: order.id });
    const deposited = await api.applyOrderDeposit({
      orderId: order.id,
      depositMinor: populated.totalMinor,
      notes: "Seña completa",
      authorizerPin: "1234",
    });
    const before = await api.bootstrap();
    const stockBefore = before.products.find(
      (product) => product.id === "prod-muzza",
    )!.stockMinor;
    const cashBefore = before.cashSession!.expectedAmountMinor;
    await expect(
      api.updateDraftOrder({
        orderId: order.id,
        type: "TAKEAWAY",
        customerName: "Cliente seña total",
        customerPhone: "11 4000-7778",
        reason: "Pasará a retirar",
        authorizerPin: "1234",
      }),
    ).rejects.toThrow("La seña supera el nuevo importe");
    const after = await api.bootstrap();
    const unchanged = after.orders.find(
      (candidate) => candidate.id === order.id,
    )!;
    expect(unchanged).toMatchObject({
      type: "DELIVERY",
      depositMinor: deposited.depositMinor,
      deliveryFeeMinor: 200_000,
    });
    expect(
      after.products.find((product) => product.id === "prod-muzza")!.stockMinor,
    ).toBe(stockBefore);
    expect(after.cashSession!.expectedAmountMinor).toBe(cashBefore);
  });

  it("bloquea la edición sin ajuste autorizado de pedidos pagados o terminales", async () => {
    const api = createDemoApi(new MemoryStorage());
    const order = await api.createOrder({
      type: "TAKEAWAY",
      customerName: "Cliente protegido",
      customerPhone: "11 4000-9191",
    });
    const populated = await api.addOrderItem({
      orderId: order.id,
      productId: "prod-muzza",
    });
    await api.confirmOrder({ orderId: order.id });
    await api.payOrder({
      orderId: order.id,
      payments: [{ methodCode: "CASH", amountMinor: populated.totalMinor }],
    });
    await expect(
      api.removeOrderItemModifier({
        orderId: order.id,
        modifierId: "modifier-no-existe",
      }),
    ).rejects.toThrow("pagos");
    await expect(
      api.applyOrderDiscount({
        orderId: order.id,
        mode: "FIXED",
        value: 10_000,
        reason: "Ajuste",
        authorizerPin: "1234",
      }),
    ).rejects.toThrow("pagos");
    await expect(
      api.applyOrderDeposit({
        orderId: order.id,
        depositMinor: 10_000,
        authorizerPin: "1234",
      }),
    ).rejects.toThrow("pagos");
    await api.updateOrderStatus({ orderId: order.id, status: "DELIVERED" });
    await expect(
      api.removeOrderItemModifier({
        orderId: order.id,
        modifierId: "modifier-no-existe",
      }),
    ).rejects.toThrow("finalizado");
    await expect(
      api.applyOrderDiscount({
        orderId: order.id,
        mode: "FIXED",
        value: 10_000,
        reason: "Ajuste",
        authorizerPin: "1234",
      }),
    ).rejects.toThrow("finalizado");
    await expect(
      api.applyOrderDeposit({
        orderId: order.id,
        depositMinor: 10_000,
        authorizerPin: "1234",
      }),
    ).rejects.toThrow("finalizado");
  });

  it("captura titularidad del costo de envío si la seña cubre un envío confirmado", async () => {
    const api = createDemoApi(new MemoryStorage());
    const initial = await api.bootstrap();
    await api.saveSettings({
      ...initial.settings,
      deliveryFeeBelongsToDriver: false,
    });
    const order = await api.createOrder({
      type: "DELIVERY",
      customerName: "Cliente seña envío",
      customerPhone: "11 4000-9192",
      deliveryAddress: "Calle 19",
      deliveryFeeMinor: 20_000,
    });
    const populated = await api.addOrderItem({
      orderId: order.id,
      productId: "prod-muzza",
    });
    await api.confirmOrder({ orderId: order.id });
    await api.applyOrderDeposit({
      orderId: order.id,
      depositMinor: populated.totalMinor,
      authorizerPin: "1234",
    });
    expect(
      (await api.bootstrap()).orders.find(
        (candidate) => candidate.id === order.id,
      )?.deliveryFeeBelongsToDriver,
    ).toBe(false);
    const afterDeposit = await api.bootstrap();
    await api.saveSettings({
      ...afterDeposit.settings,
      deliveryFeeBelongsToDriver: true,
    });
    expect(
      (await api.bootstrap()).orders.find(
        (candidate) => candidate.id === order.id,
      )?.deliveryFeeBelongsToDriver,
    ).toBe(false);
  });

  it("detecta ediciones concurrentes entre dos pestañas demo", async () => {
    const storage = new MemoryStorage();
    const firstTab = createDemoApi(storage);
    const secondTab = createDemoApi(storage);
    const firstSnapshot = (await firstTab.searchCustomers("Ana"))[0]!;
    const secondSnapshot = (await secondTab.searchCustomers("Ana"))[0]!;

    await firstTab.updateCustomer({
      customerId: firstSnapshot.id,
      expectedUpdatedAt: firstSnapshot.updatedAt,
      name: "Ana actualizada",
      phone: firstSnapshot.phone,
      addresses: firstSnapshot.addresses,
    });

    await expect(
      secondTab.updateCustomer({
        customerId: secondSnapshot.id,
        expectedUpdatedAt: secondSnapshot.updatedAt,
        name: "Ana desde otra pestaña",
        phone: secondSnapshot.phone,
        addresses: secondSnapshot.addresses,
      }),
    ).rejects.toThrow("otra ventana");
  });

  it("crea categorías y evita nombres duplicados", async () => {
    const api = createDemoApi(new MemoryStorage());
    await expect(
      api.createCategory({ name: "Cafetería" }),
    ).resolves.toMatchObject({
      name: "Cafetería",
      active: true,
    });
    await expect(api.createCategory({ name: " cafetería " })).rejects.toThrow(
      "Ya existe una categoría",
    );
    expect((await api.bootstrap()).categories.at(-1)?.name).toBe("Cafetería");
  });

  it("elimina una categoría libre, audita y persiste el cambio", async () => {
    const storage = new MemoryStorage();
    const api = createDemoApi(storage);
    const category = await api.createCategory({ name: "Temporal" });
    await expect(
      api.deleteCategory({
        categoryId: category.id,
        reason: "Limpieza de catálogo",
        authorizerPin: "1234",
      }),
    ).resolves.toEqual({ deleted: true });
    expect(
      (await createDemoApi(storage).bootstrap()).categories.some(
        (item) => item.id === category.id,
      ),
    ).toBe(false);
  });

  it("bloquea eliminar categorías relacionadas y PIN inválido", async () => {
    const api = createDemoApi(new MemoryStorage());
    await expect(
      api.deleteCategory({
        categoryId: "cat-pizzas",
        reason: "Quitar",
        authorizerPin: "1234",
      }),
    ).rejects.toThrow("productos o historial");
    const category = await api.createCategory({ name: "Otra temporal" });
    await expect(
      api.deleteCategory({
        categoryId: category.id,
        reason: "Quitar",
        authorizerPin: "0000",
      }),
    ).rejects.toThrow(/PIN|permiso/i);
  });

  it("elimina un producto libre, audita y persiste el cambio", async () => {
    const storage = new MemoryStorage();
    const api = createDemoApi(storage);
    const category = await api.createCategory({ name: "Temporal Cat" });
    const product = await api.createProduct({
      categoryId: category.id,
      name: "Producto libre",
      prices: [
        { priceListCode: "SALON", amountMinor: 1000 },
        { priceListCode: "TAKEAWAY", amountMinor: 900 },
        { priceListCode: "DELIVERY", amountMinor: 900 },
      ],
    });
    await expect(
      api.deleteProduct({
        productId: product.id,
        reason: "Limpieza",
        authorizerPin: "1234",
      }),
    ).resolves.toEqual({ deleted: true });
    expect(
      (await createDemoApi(storage).bootstrap()).products.some(
        (item) => item.id === product.id,
      ),
    ).toBe(false);
  });

  it("bloquea eliminar producto con relaciones o PIN inválido", async () => {
    const api = createDemoApi(new MemoryStorage());
    await expect(
      api.deleteProduct({
        productId: "prod-muzza",
        reason: "Quitar",
        authorizerPin: "1234",
      }),
    ).rejects.toThrow("ventas, compras o variantes");
    const category = await api.createCategory({ name: "Cat Temp" });
    const product = await api.createProduct({
      categoryId: category.id,
      name: "Prod Temp",
      prices: [
        { priceListCode: "SALON", amountMinor: 500 },
        { priceListCode: "DELIVERY", amountMinor: 500 },
      ],
    });
    await expect(
      api.deleteProduct({
        productId: product.id,
        reason: "Quitar",
        authorizerPin: "0000",
      }),
    ).rejects.toThrow(/PIN/i);
  });

  it("permite configurar control de stock por categoría y sincronizar productos masivamente", async () => {
    const api = createDemoApi(new MemoryStorage());
    const category = await api.createCategory({
      name: "Cafetería Demo",
      stockControlEnabled: true,
    });
    expect(category.stockControlEnabled).toBe(true);

    const prodWithStock = await api.createProduct({
      categoryId: category.id,
      name: "Café con leche",
      stockMinor: 5_000,
      stockTargetMinor: 20_000,
      stockMinMinor: 5_000,
      stockCriticalMinor: 2_000,
      prices: [
        { priceListCode: "SALON", amountMinor: 1_000 },
        { priceListCode: "TAKEAWAY", amountMinor: 900 },
        { priceListCode: "DELIVERY", amountMinor: 900 },
      ],
    });
    expect(prodWithStock.stockMinor).toBe(5_000);

    const prodWithoutStock = await api.createProduct({
      categoryId: category.id,
      name: "Té verde",
      stockMinor: null,
      prices: [
        { priceListCode: "SALON", amountMinor: 800 },
        { priceListCode: "TAKEAWAY", amountMinor: 700 },
        { priceListCode: "DELIVERY", amountMinor: 700 },
      ],
    });
    expect(prodWithoutStock.stockMinor).toBeNull();

    const updatedCategory = await api.updateCategory({
      categoryId: category.id,
      name: "Cafetería Demo",
      active: true,
      sortOrder: category.sortOrder,
      stockControlEnabled: false,
      reason: "Desactivar control de stock",
      authorizerPin: "1234",
    });
    expect(updatedCategory.stockControlEnabled).toBe(false);

    let bootstrap = await api.bootstrap();
    let p1 = bootstrap.products.find((p) => p.id === prodWithStock.id)!;
    let p2 = bootstrap.products.find((p) => p.id === prodWithoutStock.id)!;
    expect(p1.stockMinor).toBeNull();
    expect(p1.stockTargetMinor).toBeNull();
    expect(p1.stockMinMinor).toBeNull();
    expect(p1.stockCriticalMinor).toBeNull();
    expect(p2.stockMinor).toBeNull();

    const reactivatedCategory = await api.updateCategory({
      categoryId: category.id,
      name: "Cafetería Demo",
      active: true,
      sortOrder: category.sortOrder,
      stockControlEnabled: true,
      reason: "Reactivar control de stock",
      authorizerPin: "1234",
    });
    expect(reactivatedCategory.stockControlEnabled).toBe(true);

    bootstrap = await api.bootstrap();
    p1 = bootstrap.products.find((p) => p.id === prodWithStock.id)!;
    p2 = bootstrap.products.find((p) => p.id === prodWithoutStock.id)!;
    expect(p1.stockMinor).toBe(0);
    expect(p2.stockMinor).toBe(0);
  });

  it("unifica el precio de delivery y para retirar al cargar un producto", async () => {
    const api = createDemoApi(new MemoryStorage());
    const product = await api.createProduct({
      categoryId: "cat-pizzas",
      name: "Producto con dos listas",
      prices: [
        { priceListCode: "SALON", amountMinor: 1_000_000 },
        { priceListCode: "TAKEAWAY", amountMinor: 1_200_000 },
        { priceListCode: "DELIVERY", amountMinor: 1_500_000 },
      ],
    });
    expect(
      product.prices.find((price) => price.priceListCode === "TAKEAWAY")
        ?.amountMinor,
    ).toBe(1_200_000);
    expect(
      product.prices.find((price) => price.priceListCode === "DELIVERY")
        ?.amountMinor,
    ).toBe(1_200_000);
  });

  it("descarta borradores y bloquea confirmaciones vacías", async () => {
    const api = createDemoApi(new MemoryStorage());
    const draft = await api.createOrder({
      type: "TAKEAWAY",
      customerName: "Cliente borrador",
      customerPhone: "11 4444-0000",
      deliveryAddress: "Calle 100",
    });
    await expect(api.confirmOrder({ orderId: draft.id })).rejects.toThrow(
      "producto",
    );
    await expect(api.discardDraftOrder({ orderId: draft.id })).resolves.toEqual(
      { discarded: true },
    );
  });

  it("permite cobrar desde el negocio un envío con efectivo y transferencia mixtos", async () => {
    const api = createDemoApi(new MemoryStorage());
    const driver = await api.createDriver({ fullName: "Repartidor mixto demo", authorizerPin: "1234" });
    const draft = await api.createOrder({
      type: "DELIVERY",
      customerName: "Cliente demo",
      customerPhone: "11 4444-1111",
      deliveryAddress: "Calle 123",
    });
    const populated = await api.addOrderItem({
      orderId: draft.id,
      productId: "prod-muzza",
    });
    const cashMinor = Math.floor(populated.totalMinor / 2);

    const before = (await api.bootstrap()).cashSession!.expectedAmountMinor;
    const completed = await api.completeOrder({
        orderId: draft.id,
        driverUserId: driver.id,
        finalStatus: "DELIVERED",
        payments: [
          {
            methodCode: "CASH",
            amountMinor: cashMinor,
            receivedMinor: cashMinor,
          },
          {
            methodCode: "TRANSFER",
            amountMinor: populated.totalMinor - cashMinor,
          },
        ],
      });

    const updated = (await api.bootstrap()).orders.find(
      (order) => order.id === draft.id,
    );
    expect(completed).toMatchObject({ collectedByDriver: false, operationalStatus: "DELIVERED", paymentStatus: "PAID" });
    expect(updated?.payments).toHaveLength(2);
    expect((await api.bootstrap()).cashSession!.expectedAmountMinor).toBe(before + cashMinor);
  });

  it("permite cuenta corriente pura o combinada con efectivo al entregar un envío", async () => {
    const api = createDemoApi(new MemoryStorage());
    const customer = await api.createCustomer({
      name: "Cliente envío cuenta",
      phone: "11 4000-1234",
    });
    const driver = await api.createDriver({
      fullName: "Repartidor cuenta demo",
      authorizerPin: "1234",
    });
    const before = await api.bootstrap();

    const createDelivery = async () => {
      const order = await api.createOrder({
        type: "DELIVERY",
        customerId: customer.id,
        customerName: customer.name,
        customerPhone: customer.phone,
        deliveryAddress: "Calle Cuenta 123",
        driverUserId: driver.id,
      });
      const populated = await api.addOrderItem({
        orderId: order.id,
        productId: "prod-muzza",
      });
      return { order, populated };
    };

    const pure = await createDelivery();
    const purePaid = await api.completeOrder({
      orderId: pure.order.id,
      finalStatus: "DELIVERED",
      payments: [
        { methodCode: "ACCOUNT", amountMinor: pure.populated.totalMinor },
      ],
    });
    expect(purePaid).toMatchObject({
      paymentStatus: "PAID",
      operationalStatus: "DELIVERED",
      collectedByDriver: false,
    });

    const mixed = await createDelivery();
    const cashMinor = Math.floor(mixed.populated.totalMinor / 2);
    const accountMinor = mixed.populated.totalMinor - cashMinor;
    const mixedPaid = await api.completeOrder({
      orderId: mixed.order.id,
      finalStatus: "DELIVERED",
      payments: [
        {
          methodCode: "CASH",
          amountMinor: cashMinor,
          receivedMinor: cashMinor,
        },
        { methodCode: "ACCOUNT", amountMinor: accountMinor },
      ],
    });
    expect(mixedPaid).toMatchObject({
      paymentStatus: "PAID",
      operationalStatus: "DELIVERED",
      collectedByDriver: false,
    });

    const afterPayment = await api.bootstrap();
    expect(afterPayment.cashSession?.expectedAmountMinor).toBe(
      (before.cashSession?.expectedAmountMinor ?? 0) + cashMinor,
    );
    const profileBeforeReceipt = await api.getCustomerProfile({
      customerId: customer.id,
      page: 1,
      pageSize: 10,
    });
    expect(profileBeforeReceipt.metrics.outstandingMinor).toBe(
      pure.populated.totalMinor + accountMinor,
    );
    const salesBeforeReceipt = profileBeforeReceipt.metrics.totalSpentMinor;

    const profileAfterReceipt = await api.settleCustomerAccount({
      customerId: customer.id,
      methodCode: "CASH",
      amountMinor: accountMinor,
    });
    expect(profileAfterReceipt.metrics.outstandingMinor).toBe(
      pure.populated.totalMinor,
    );
    expect(profileAfterReceipt.metrics.totalSpentMinor).toBe(
      salesBeforeReceipt,
    );
    expect((await api.bootstrap()).cashSession?.expectedAmountMinor).toBe(
      (before.cashSession?.expectedAmountMinor ?? 0) + cashMinor + accountMinor,
    );
  });

  it("cuenta actividad del repartidor creado después aunque el ledger esté desactivado", async () => {
    const api = createDemoApi(new MemoryStorage());
    const settings = await api.bootstrap();
    await api.saveSettings({
      ...settings.settings,
      deliverySettlementEnabled: false,
    });
    const draft = await api.createOrder({
      type: "DELIVERY",
      customerName: "Cliente actividad demo",
      customerPhone: "11 4000-1234",
      deliveryAddress: "Calle actividad 123",
      deliveryFeeMinor: 275_000,
    });
    const populated = await api.addOrderItem({
      orderId: draft.id,
      productId: "prod-muzza",
    });
    await api.confirmOrder({ orderId: draft.id });
    const driver = await api.createDriver({
      fullName: "Repartidor posterior demo",
      authorizerPin: "1234",
    });
    await api.assignDeliveryDriver({
      orderId: draft.id,
      driverUserId: driver.id,
    });
    await api.completeOrder({
      orderId: draft.id,
      finalStatus: "DELIVERED",
      collectedByDriver: true,
      payments: [{ methodCode: "CASH", amountMinor: populated.totalMinor }],
    });

    const bootstrap = await api.bootstrap();
    expect(
      bootstrap.deliveryLedger.some((ledger) => ledger.orderId === draft.id),
    ).toBe(false);
    expect(bootstrap.driverDeliveryActivity).toContainEqual(
      expect.objectContaining({
        driverUserId: driver.id,
        deliveryCount: 1,
        earningsMinor: 275_000,
        lastDeliveryAt: expect.any(String),
      }),
    );
  });

  it("no bloquea al repartidor por pedidos pendientes de una caja cerrada", async () => {
    const api = createDemoApi(new MemoryStorage());
    await resolvePendingOrdersForTest(api);
    const driver = await api.createDriver({
      fullName: "Repartidor histórico demo",
      authorizerPin: "1234",
    });
    const order = await api.createOrder({
      type: "DELIVERY",
      customerName: "Cliente histórico",
      customerPhone: "11 4000-5000",
      deliveryAddress: "Calle histórica 100",
      deliveryFeeMinor: 200_000,
      driverUserId: driver.id,
    });
    await api.addOrderItem({ orderId: order.id, productId: "prod-muzza" });
    await api.confirmOrder({ orderId: order.id });
    await expect(api.closeCashSession({ countedAmountMinor: 7_350_000, force: true, reason: "No cerrar con pedido activo", authorizerPin: "1234" })).rejects.toThrow(/pedidos pendientes/i);
    await api.cancelOrder({ orderId: order.id, reason: "Pedido cancelado", authorizerPin: "1234" });
    await api.closeCashSession({
      countedAmountMinor: 7_350_000,
      force: true,
      reason: "Cerrar turno demo",
      authorizerPin: "1234",
    });

    await expect(
      api.updateUser({
        userId: driver.id,
        roleCode: "DELIVERY_DRIVER",
        active: false,
        reason: "Pedido de turno cerrado",
        authorizerPin: "1234",
      }),
    ).resolves.toMatchObject({ active: false });
  });

  it("no considera activo un borrador asignado a un repartidor", async () => {
    const api = createDemoApi(new MemoryStorage());
    const driver = await api.createDriver({
      fullName: "Repartidor con borrador demo",
      authorizerPin: "1234",
    });
    await api.createOrder({
      type: "DELIVERY",
      customerName: "Cliente borrador",
      customerPhone: "11 4000-6000",
      deliveryAddress: "Calle borrador 100",
      driverUserId: driver.id,
    });

    await expect(
      api.updateUser({
        userId: driver.id,
        roleCode: "DELIVERY_DRIVER",
        active: false,
        reason: "Sólo conserva un borrador",
        authorizerPin: "1234",
      }),
    ).resolves.toMatchObject({ active: false });
  });

  it("elimina de la lista un usuario aunque conserve pedidos históricos", async () => {
    const api = createDemoApi(new MemoryStorage());
    const driver = await api.createDriver({
      fullName: "Repartidor archivado demo",
      authorizerPin: "1234",
    });
    const order = await api.createOrder({
      type: "DELIVERY",
      customerName: "Cliente del repartidor archivado",
      customerPhone: "11 4000-7000",
      deliveryAddress: "Calle archivada 100",
      driverUserId: driver.id,
    });

    await expect(
      api.deleteUser({
        userId: driver.id,
        reason: "Baja definitiva",
        authorizerPin: "1234",
      }),
    ).resolves.toEqual({ deleted: true });

    const bootstrap = await api.bootstrap();
    expect(bootstrap.users.some((user) => user.id === driver.id)).toBe(false);
    expect(bootstrap.orders).toContainEqual(
      expect.objectContaining({ id: order.id, driverUserId: driver.id }),
    );
  });

  it("devuelve un pago completo y vuelve a dejar el pedido impago", async () => {
    const api = createDemoApi(new MemoryStorage());
    const baseline = await api.bootstrap();
    const draft = await api.createOrder({
      type: "TAKEAWAY",
      customerName: "Cliente devolución",
      customerPhone: "11 4444-2222",
      deliveryAddress: "Calle 200",
    });
    const populated = await api.addOrderItem({
      orderId: draft.id,
      productId: "prod-muzza",
    });
    await api.confirmOrder({ orderId: draft.id });
    const paid = await api.payOrder({
      orderId: draft.id,
      payments: [
        {
          methodCode: "CASH",
          amountMinor: populated.totalMinor,
          receivedMinor: populated.totalMinor,
        },
      ],
    });
    const refunded = await api.refundPayment({
      orderId: draft.id,
      paymentId: paid.payments[0]!.id,
      reason: "Cobro duplicado",
      authorizerPin: "1234",
    });
    expect(refunded).toMatchObject({
      paidMinor: 0,
      paymentStatus: "UNPAID",
    });
    expect(refunded.payments[0]).toMatchObject({
      refundableMinor: 0,
      status: "REFUNDED",
    });
    const afterRefund = await api.bootstrap();
    expect(afterRefund.cashSession?.salesTotalMinor).toBe(
      baseline.cashSession?.salesTotalMinor,
    );
    expect(
      afterRefund.cashSession?.salesByPaymentMethod?.find(
        (method) => method.code === "CASH",
      )?.amountMinor,
    ).toBe(
      baseline.cashSession?.salesByPaymentMethod?.find(
        (method) => method.code === "CASH",
      )?.amountMinor,
    );
  });

  it("aplica precios masivos y simula perfiles de impresión", async () => {
    const api = createDemoApi(new MemoryStorage());
    const updated = await api.bulkUpdateProducts({
      productIds: ["prod-muzza", "prod-napo"],
      active: null,
      categoryId: null,
      priceAdjustment: {
        mode: "PERCENTAGE",
        value: 10,
        priceListCodes: ["SALON"],
      },
      reason: "Nueva lista",
      authorizerPin: "1234",
    });
    expect(
      updated
        .find((product) => product.id === "prod-muzza")
        ?.prices.find((price) => price.priceListCode === "SALON")?.amountMinor,
    ).toBe(1_650_000);
    await expect(api.listPrinters()).resolves.toHaveLength(2);
    const beforeTest = await api.bootstrap();
    const draftSettings = structuredClone(beforeTest.settings);
    draftSettings.businessName = "Nombre sin guardar";
    draftSettings.printing.kitchen.deviceName = "Impresora sólo para prueba";
    await expect(
      api.testPrinter({ kind: "KITCHEN_ORDER", settings: draftSettings }),
    ).resolves.toMatchObject({
      printed: false,
      message: expect.stringContaining("no se envió una prueba física"),
    });
    const afterTest = await api.bootstrap();
    expect(afterTest.settings.businessName).toBe(
      beforeTest.settings.businessName,
    );
    expect(afterTest.settings.printing.kitchen.deviceName).toBe(
      beforeTest.settings.printing.kitchen.deviceName,
    );

    const invalidSettings = structuredClone(beforeTest.settings);
    invalidSettings.printing.kitchen.charsPerLine = 100;
    await expect(api.saveSettings(invalidSettings)).rejects.toThrow(
      "entre 20 y 64",
    );
    await expect(
      api.testPrinter({ kind: "KITCHEN_ORDER", settings: invalidSettings }),
    ).rejects.toThrow("entre 20 y 64");
  });

  it("revierte por completo un lote si un producto quedaría con precio negativo", async () => {
    const api = createDemoApi(new MemoryStorage());
    const before = await api.bootstrap();
    const muzzaBefore = before.products.find(
      (product) => product.id === "prod-muzza",
    )!;
    const waterBefore = before.products.find(
      (product) => product.id === "prod-agua",
    )!;

    await expect(
      api.bulkUpdateProducts({
        productIds: [muzzaBefore.id, waterBefore.id],
        active: false,
        categoryId: "cat-postres",
        priceAdjustment: {
          mode: "FIXED",
          value: -300_000,
          priceListCodes: ["SALON"],
        },
        reason: "Error controlado",
        authorizerPin: "1234",
      }),
    ).rejects.toThrow("Agua mineral");

    const after = await api.bootstrap();
    expect(
      after.products.find((product) => product.id === muzzaBefore.id),
    ).toEqual(muzzaBefore);
    expect(
      after.products.find((product) => product.id === waterBefore.id),
    ).toEqual(waterBefore);
  });

  it("rechaza precios e incrementos fuera del rango entero seguro", async () => {
    const api = createDemoApi(new MemoryStorage());
    await expect(
      api.createProduct({
        categoryId: "cat-pizzas",
        name: "Precio imposible",
        prices: [
          { priceListCode: "SALON", amountMinor: Number.MAX_VALUE },
          { priceListCode: "TAKEAWAY", amountMinor: 100_000 },
          { priceListCode: "DELIVERY", amountMinor: 100_000 },
        ],
      }),
    ).rejects.toThrow("rango");
    await expect(
      api.bulkUpdateProducts({
        productIds: ["prod-muzza"],
        active: null,
        categoryId: null,
        priceAdjustment: {
          mode: "FIXED",
          value: Number.MAX_SAFE_INTEGER,
          priceListCodes: ["SALON"],
        },
        reason: "Error controlado",
        authorizerPin: "1234",
      }),
    ).rejects.toThrow("rango");
  });

  it("usa milésimas para stock y rechaza existencias iniciales inválidas", async () => {
    const api = createDemoApi(new MemoryStorage());
    expect(
      (await api.bootstrap()).products.find(
        (product) => product.id === "prod-muzza",
      )?.stockMinor,
    ).toBe(35_000);

    await expect(
      api.createProduct({
        categoryId: "cat-pizzas",
        name: "Stock inválido",
        stockMinor: Number.NaN,
        prices: [
          { priceListCode: "SALON", amountMinor: 100_000 },
          { priceListCode: "TAKEAWAY", amountMinor: 100_000 },
          { priceListCode: "DELIVERY", amountMinor: 100_000 },
        ],
      }),
    ).rejects.toThrow("stock inicial");

    const order = await api.createOrder({
      type: "DINE_IN",
      tableId: "table-4",
      waiterUserId: "user-waiter",
    });
    await api.addOrderItem({
      orderId: order.id,
      productId: "prod-muzza",
      quantity: 2,
    });
    await api.confirmOrder({ orderId: order.id });
    expect(
      (await api.bootstrap()).products.find(
        (product) => product.id === "prod-muzza",
      )?.stockMinor,
    ).toBe(33_000);
    await api.cancelOrder({
      orderId: order.id,
      reason: "Restituir stock de prueba",
      authorizerPin: "1234",
    });
    expect(
      (await api.bootstrap()).products.find(
        (product) => product.id === "prod-muzza",
      )?.stockMinor,
    ).toBe(35_000);
  });

  it("registra compras idempotentes y conserva parámetros de inventario", async () => {
    const api = createDemoApi(new MemoryStorage());
    const before = (await api.bootstrap()).products.find(
      (product) => product.id === "prod-muzza",
    )!;
    expect(before.stockTargetMinor).toBe(50_000);
    const input = {
      idempotencyKey: "demo-purchase-1",
      supplierName: "Proveedor Demo",
      invoiceNumber: "FAC-1",
      notes: "Reposición semanal",
      authorizerPin: "1234",
      items: [
        {
          productId: before.id,
          quantityMinor: 2_500,
          unitCostMinor: 10_000,
        },
      ],
    };
    const purchase = await api.createPurchase(input);
    expect(purchase.totalMinor).toBe(25_000);
    expect(purchase.items[0]).toMatchObject({
      productName: before.name,
      stockBeforeMinor: before.stockMinor,
      stockAfterMinor: (before.stockMinor ?? 0) + 2_500,
    });
    expect((await api.createPurchase(input)).id).toBe(purchase.id);
    expect((await api.listPurchases()).length).toBe(1);
    expect(
      (await api.bootstrap()).products.find(
        (product) => product.id === before.id,
      )?.stockMinor,
    ).toBe((before.stockMinor ?? 0) + 2_500);
  });

  it("traslada un pedido a otra mesa libre con PIN y actualiza ocupación de mesas", async () => {
    const api = createDemoApi(new MemoryStorage());
    const order = await api.createOrder({
      type: "DINE_IN",
      tableId: "table-1",
      waiterUserId: "user-waiter",
    });
    await api.addOrderItem({
      orderId: order.id,
      productId: "prod-muzza",
    });

    // Rechaza PIN incorrecto
    await expect(
      api.changeOrderTable({
        orderId: order.id,
        targetTableId: "table-3",
        authorizerPin: "0000",
      }),
    ).rejects.toThrow("1234");

    // Rechaza misma mesa
    await expect(
      api.changeOrderTable({
        orderId: order.id,
        targetTableId: "table-1",
        authorizerPin: "1234",
      }),
    ).rejects.toThrow(/ya se encuentra en esa mesa/i);

    // Rechaza si la mesa de destino está ocupada (table-2 tiene order-1001)
    await expect(
      api.changeOrderTable({
        orderId: order.id,
        targetTableId: "table-2",
        authorizerPin: "1234",
      }),
    ).rejects.toThrow(/ya está ocupada/i);

    // Traslado exitoso a mesa 3 (libre)
    const moved = await api.changeOrderTable({
      orderId: order.id,
      targetTableId: "table-3",
      authorizerPin: "1234",
      reason: "Traslado a mesa 3",
    });

    expect(moved.tableId).toBe("table-3");
    const data = await api.bootstrap();
    const t1 = data.tables.find((t) => t.id === "table-1");
    const t3 = data.tables.find((t) => t.id === "table-3");
    expect(t1?.currentOrderId).toBeNull();
    expect(t3?.currentOrderId).toBe(order.id);
  });

  it("permite cobrar con sobrepago y vuelto multimedio en demo", async () => {
    const api = createDemoApi(new MemoryStorage());
    const order = await api.createOrder({
      type: "TAKEAWAY",
      customerName: "Demo Sobrepago",
      customerPhone: "11 9999-8888",
    });
    const populated = await api.addOrderItem({
      orderId: order.id,
      productId: "prod-muzza",
    });
    await api.confirmOrder({ orderId: order.id });
    const remaining = populated.totalMinor;

    const paid = await api.payOrder({
      orderId: order.id,
      payments: [{ methodCode: "TRANSFER", amountMinor: remaining + 100_000 }],
      change: { methodCode: "CASH", amountMinor: 100_000 },
    });

    expect(paid.paymentStatus).toBe("PAID");
    expect(paid.paidMinor).toBe(remaining);
    expect(paid.changeAmountMinor).toBe(100_000);
    expect(paid.changeMethodCode).toBe("CASH");
  });

  it("requiere PIN autorizado para restar seña y descuenta del monto a cobrar en demo", async () => {
    const api = createDemoApi(new MemoryStorage());
    const order = await api.createOrder({
      type: "TAKEAWAY",
      customerName: "Cliente Con Seña",
      customerPhone: "11 5555-4444",
    });
    const populated = await api.addOrderItem({
      orderId: order.id,
      productId: "prod-muzza",
    });
    const initialTotal = populated.totalMinor;
    expect(initialTotal).toBeGreaterThan(0);

    // Rechaza PIN incorrecto
    await expect(
      api.applyOrderDeposit({
        orderId: order.id,
        depositMinor: 300_000,
        authorizerPin: "0000",
      }),
    ).rejects.toThrow("PIN incorrecto");

    // Restar seña con PIN autorizado
    const withDeposit = await api.applyOrderDeposit({
      orderId: order.id,
      depositMinor: 300_000,
      notes: "Seña reserva fiesta",
      authorizerPin: "1234",
    });
    expect(withDeposit.depositMinor).toBe(300_000);
    expect(withDeposit.depositNotes).toBe("Seña reserva fiesta");
    expect(withDeposit.totalMinor).toBe(initialTotal - 300_000);

    // Quitar seña requiere PIN autorizado
    const cleared = await api.applyOrderDeposit({
      orderId: order.id,
      depositMinor: 0,
      authorizerPin: "1234",
    });
    expect(cleared.depositMinor).toBe(0);
    expect(cleared.totalMinor).toBe(initialTotal);

    // Volver a aplicar seña y cobrar
    const withDepositAgain = await api.applyOrderDeposit({
      orderId: order.id,
      depositMinor: 500_000,
      notes: "Transferencia bancaria",
      authorizerPin: "1234",
    });
    expect(withDepositAgain.totalMinor).toBe(initialTotal - 500_000);

    await api.confirmOrder({ orderId: order.id });
    const paid = await api.payOrder({
      orderId: order.id,
      payments: [{ methodCode: "CASH", amountMinor: initialTotal - 500_000 }],
    });
    expect(paid.paymentStatus).toBe("PAID");
    expect(paid.paidMinor).toBe(initialTotal - 500_000);
  });

  it("permite pagar al repartidor en el momento al cobrar en demo", async () => {
    const api = createDemoApi(new MemoryStorage());
    await resolvePendingOrdersForTest(api);
    const bootstrap = await api.bootstrap();
    const driver = bootstrap.users.find(
      (u) => u.roleCode === "DELIVERY_DRIVER",
    )!;

    const order = await api.createOrder({
      type: "DELIVERY",
      customerName: "Demo Delivery",
      customerPhone: "11 7777-6666",
      deliveryAddress: "Calle Falsa 123",
      deliveryFeeMinor: 250_000,
      driverUserId: driver.id,
    });
    const populated = await api.addOrderItem({
      orderId: order.id,
      productId: "prod-muzza",
    });
    await api.confirmOrder({ orderId: order.id });

    await api.payOrder({
      orderId: order.id,
      payDriverNow: true,
      payments: [{ methodCode: "TRANSFER", amountMinor: populated.totalMinor }],
    });
    await api.updateOrderStatus({ orderId: order.id, status: "DELIVERED" });

    const after = await api.bootstrap();
    const ledger = after.deliveryLedger.find((l) => l.orderId === order.id);
    expect(ledger).toBeDefined();
    expect(ledger?.status).toBe("SETTLED");
    expect(ledger?.settledAmountMinor).toBe(250_000);
    expect(after.cashSession?.cashExpenseMinor).toBe(250_000);
    expect(after.cashSession?.expectedAmountMinor).toBe(
      bootstrap.cashSession!.expectedAmountMinor - 250_000,
    );
    await api.closeCashSession({
      countedAmountMinor: after.cashSession!.expectedAmountMinor,
      force: true,
      reason: "Cierre con pago de envío",
      authorizerPin: "1234",
    });
    const closed = await api.getCashSessionReport({
      cashSessionId: bootstrap.cashSession!.id,
    });
    expect(closed.session.cashExpenseMinor).toBe(250_000);
    expect(
      closed.movements.some(
        (movement) =>
          movement.type === "EXPENSE" && movement.orderId === order.id,
      ),
    ).toBe(true);
  });

  it("si el negocio retiene el envío no paga ni genera deuda al repartidor", async () => {
    const api = createDemoApi(new MemoryStorage());
    const bootstrap = await api.bootstrap();
    await api.saveSettings({
      ...bootstrap.settings,
      deliveryFeeBelongsToDriver: false,
    });
    const activityBaseline =
      (await api.bootstrap()).driverDeliveryActivity.find(
        (row) => row.driverUserId === "user-driver",
      )?.earningsMinor ?? 0;
    const driver = bootstrap.users.find(
      (u) => u.roleCode === "DELIVERY_DRIVER",
    )!;
    const order = await api.createOrder({
      type: "DELIVERY",
      customerName: "Fee negocio",
      customerPhone: "11 7777-1111",
      deliveryAddress: "Calle 123",
      deliveryFeeMinor: 250_000,
      driverUserId: driver.id,
    });
    const populated = await api.addOrderItem({
      orderId: order.id,
      productId: "prod-muzza",
    });
    await api.confirmOrder({ orderId: order.id });
    await api.payOrder({
      orderId: order.id,
      payDriverNow: true,
      payments: [{ methodCode: "TRANSFER", amountMinor: populated.totalMinor }],
    });
    let after = await api.bootstrap();
    expect(after.deliveryLedger.some((row) => row.orderId === order.id)).toBe(
      false,
    );
    expect(after.cashSession?.cashExpenseMinor).toBe(0);
    expect(after.cashSession?.expectedAmountMinor).toBe(
      bootstrap.cashSession!.expectedAmountMinor,
    );

    // If the driver collected the customer payment, all money belongs to the business.
    const driverPaidOrder = await api.createOrder({
      type: "DELIVERY",
      customerName: "Driver cobra",
      customerPhone: "11 7777-2222",
      deliveryAddress: "Calle 456",
      deliveryFeeMinor: 250_000,
      driverUserId: driver.id,
    });
    const driverPaidPopulated = await api.addOrderItem({
      orderId: driverPaidOrder.id,
      productId: "prod-muzza",
    });
    await api.confirmOrder({ orderId: driverPaidOrder.id });
    await api.payOrder({
      orderId: driverPaidOrder.id,
      collectedByDriver: true,
      payments: [
        { methodCode: "CASH", amountMinor: driverPaidPopulated.totalMinor },
      ],
    });
    await api.updateOrderStatus({
      orderId: driverPaidOrder.id,
      status: "OUT_FOR_DELIVERY",
    });
    await api.updateOrderStatus({
      orderId: driverPaidOrder.id,
      status: "DELIVERED",
    });
    after = await api.bootstrap();
    const ledger = after.deliveryLedger.find(
      (row) => row.orderId === driverPaidOrder.id,
    )!;
    expect(ledger.amountDueMinor).toBe(driverPaidPopulated.totalMinor);
    expect(ledger.direction).toBe("DRIVER_OWES_BUSINESS");
    const activity = after.driverDeliveryActivity.find(
      (row) => row.driverUserId === driver.id,
    );
    expect(activity?.deliveryCount).toBeGreaterThan(0);
    expect(activity?.earningsMinor).toBe(activityBaseline);
  });

  it("conserva y permite liquidar deudas ya creadas al cambiar la configuración", async () => {
    const api = createDemoApi(new MemoryStorage());
    const initial = await api.bootstrap();
    const driver = initial.users.find((u) => u.roleCode === "DELIVERY_DRIVER")!;
    const order = await api.createOrder({
      type: "DELIVERY",
      customerName: "Deuda existente",
      customerPhone: "11 7777-3333",
      deliveryAddress: "Calle 789",
      deliveryFeeMinor: 250_000,
      driverUserId: driver.id,
    });
    const populated = await api.addOrderItem({
      orderId: order.id,
      productId: "prod-muzza",
    });
    await api.confirmOrder({ orderId: order.id });
    await api.payOrder({
      orderId: order.id,
      collectedByDriver: true,
      payments: [{ methodCode: "CASH", amountMinor: populated.totalMinor }],
    });
    await api.updateOrderStatus({
      orderId: order.id,
      status: "OUT_FOR_DELIVERY",
    });
    await api.updateOrderStatus({ orderId: order.id, status: "DELIVERED" });
    const pending = (await api.bootstrap()).deliveryLedger.find(
      (row) => row.orderId === order.id,
    )!;
    expect(pending.amountDueMinor).toBe(populated.totalMinor - 250_000);

    const current = await api.bootstrap();
    await api.saveSettings({
      ...current.settings,
      deliveryFeeBelongsToDriver: false,
    });
    expect(
      (await api.bootstrap()).deliveryLedger.find(
        (row) => row.id === pending.id,
      )?.status,
    ).toBe("PENDING");
    const settled = await api.settleDelivery({
      ledgerIds: [pending.id],
      reason: "Rendición de deuda existente",
      authorizerPin: "1234",
    });
    expect(settled[0]?.status).toBe("SETTLED");
  });

  it("preserva la titularidad capturada en un pago parcial aunque cambien los ajustes", async () => {
    const storage = new MemoryStorage();
    const api = createDemoApi(storage);
    const bootstrap = await api.bootstrap();
    const driver = bootstrap.users.find(
      (u) => u.roleCode === "DELIVERY_DRIVER",
    )!;
    const order = await api.createOrder({
      type: "DELIVERY",
      customerName: "Pago parcial",
      customerPhone: "11 7777-4444",
      deliveryAddress: "Calle 987",
      deliveryFeeMinor: 250_000,
      driverUserId: driver.id,
    });
    const populated = await api.addOrderItem({
      orderId: order.id,
      productId: "prod-muzza",
    });
    await api.confirmOrder({ orderId: order.id });

    // Seed a legacy/ongoing partial payment state: normal checkout accepts the
    // remaining balance in one tender operation, but persisted orders can be partial.
    const saved = JSON.parse(storage.getItem(DEMO_STORAGE_KEY)!);
    const storedOrder = saved.data.orders.find(
      (item: { id: string }) => item.id === order.id,
    );
    const partialMinor = 100_000;
    storedOrder.deliveryFeeBelongsToDriver = true;
    storedOrder.paidMinor = partialMinor;
    storedOrder.paymentStatus = "PARTIALLY_PAID";
    storedOrder.cashSessionPaidId = bootstrap.cashSession!.id;
    storedOrder.payments = [
      {
        id: "partial-payment",
        methodCode: "TRANSFER",
        methodName: "Transferencia",
        amountMinor: partialMinor,
        receivedMinor: null,
        reference: null,
        createdAt: new Date().toISOString(),
        refundedMinor: 0,
        refundableMinor: partialMinor,
        status: "ACTIVE",
      },
    ];
    storage.setItem(DEMO_STORAGE_KEY, JSON.stringify(saved));

    const resumedApi = createDemoApi(storage);
    const current = await resumedApi.bootstrap();
    await resumedApi.saveSettings({
      ...current.settings,
      deliveryFeeBelongsToDriver: false,
    });
    const completed = await resumedApi.payOrder({
      orderId: order.id,
      payDriverNow: true,
      payments: [
        {
          methodCode: "TRANSFER",
          amountMinor: populated.totalMinor - partialMinor,
        },
      ],
    });
    expect(completed.deliveryFeeBelongsToDriver).toBe(true);
    const after = await resumedApi.bootstrap();
    const ledger = after.deliveryLedger.find((row) => row.orderId === order.id);
    expect(ledger?.status).toBe("SETTLED");
    expect(ledger?.settledAmountMinor).toBe(250_000);
    expect(after.cashSession?.cashExpenseMinor).toBe(250_000);
  });

  it("permite agregar pizza mitad y mitad combinando dos variedades", async () => {
    const api = createDemoApi(new MemoryStorage());
    const order = await api.createOrder({
      type: "DINE_IN",
      tableId: "table-1",
      waiterUserId: "user-waiter",
    });

    const updated = await api.addHalfAndHalfItem({
      orderId: order.id,
      firstProductId: "prod-muzza",
      secondProductId: "prod-napo",
    });

    expect(updated.items).toHaveLength(1);
    const item = updated.items[0]!;
    expect(item.halves).toHaveLength(2);
    expect(item.halves[0]?.productId).toBe("prod-muzza");
    expect(item.halves[1]?.productId).toBe("prod-napo");
    expect(item.halfAndHalfGroupNameSnapshot).toBe("Pizza grande");
    expect(item.productNameSnapshot).toContain("mitad y mitad");
    expect(item.lineTotalMinor).toBeGreaterThan(0);
  });

  it("permite generar una variante de un producto con precios y stock propios", async () => {
    const api = createDemoApi(new MemoryStorage());
    const bootstrap = await api.bootstrap();
    const baseProduct = bootstrap.products.find((p) => p.id === "prod-muzza")!;
    expect(baseProduct).toBeDefined();

    const baseSalonPrice =
      baseProduct.prices.find((p) => p.priceListCode === "SALON")
        ?.amountMinor ?? 0;
    const variantSalonPrice = baseSalonPrice + 300_000;
    const variantDeliveryPrice = variantSalonPrice + 50_000;

    const variantName = `${baseProduct.name} Doble`;
    const variantCode = "MUZ-DOBLE";

    const variantProduct = await api.createProduct({
      categoryId: baseProduct.categoryId,
      name: variantName,
      code: variantCode,
      parentProductId: baseProduct.id,
      stockMinor: 15_000,
      stockMinMinor: 2_000,
      imageDataUrl: baseProduct.imageDataUrl,
      prices: [
        { priceListCode: "SALON", amountMinor: variantSalonPrice },
        { priceListCode: "TAKEAWAY", amountMinor: variantDeliveryPrice },
        { priceListCode: "DELIVERY", amountMinor: variantDeliveryPrice },
      ],
    });

    expect(variantProduct.name).toBe(variantName);
    expect(variantProduct.code).toBe(variantCode);
    expect(variantProduct.parentProductId).toBe(baseProduct.id);
    expect(variantProduct.categoryId).toBe(baseProduct.categoryId);
    expect(variantProduct.stockMinor).toBe(15_000);
    expect(
      variantProduct.prices.find((p) => p.priceListCode === "SALON")
        ?.amountMinor,
    ).toBe(variantSalonPrice);
    expect(
      variantProduct.prices.find((p) => p.priceListCode === "DELIVERY")
        ?.amountMinor,
    ).toBe(variantDeliveryPrice);

    const order = await api.createOrder({
      type: "DINE_IN",
      tableId: "table-1",
      waiterUserId: "user-waiter",
    });
    const orderWithVariant = await api.addOrderItem({
      orderId: order.id,
      productId: variantProduct.id,
    });
    expect(orderWithVariant.items).toHaveLength(1);
    expect(orderWithVariant.items[0]?.productNameSnapshot).toBe(variantName);
    expect(orderWithVariant.items[0]?.unitPriceMinorSnapshot).toBe(
      variantSalonPrice,
    );
    expect(orderWithVariant.items[0]?.lineTotalMinor).toBe(variantSalonPrice);
  });

  it("rechaza que una variante tenga variantes y que un producto con variantes se convierta en variante", async () => {
    const api = createDemoApi(new MemoryStorage());
    const baseProduct = (await api.bootstrap()).products[0]!;

    const variant = await api.createProduct({
      categoryId: baseProduct.categoryId,
      name: "Variante Nivel 1",
      parentProductId: baseProduct.id,
      prices: [
        { priceListCode: "SALON", amountMinor: 10_000 },
        { priceListCode: "TAKEAWAY", amountMinor: 10_000 },
        { priceListCode: "DELIVERY", amountMinor: 10_000 },
      ],
    });

    await expect(
      api.createProduct({
        categoryId: baseProduct.categoryId,
        name: "Subvariante Nivel 2",
        parentProductId: variant.id,
        prices: [
          { priceListCode: "SALON", amountMinor: 10_000 },
          { priceListCode: "TAKEAWAY", amountMinor: 10_000 },
          { priceListCode: "DELIVERY", amountMinor: 10_000 },
        ],
      }),
    ).rejects.toThrow("Una variante no puede tener variantes.");

    const validPrices = [
      { priceListCode: "SALON" as const, amountMinor: 10_000 },
      { priceListCode: "TAKEAWAY" as const, amountMinor: 10_000 },
      { priceListCode: "DELIVERY" as const, amountMinor: 10_000 },
    ];

    await expect(
      api.updateProduct({
        productId: baseProduct.id,
        categoryId: baseProduct.categoryId,
        name: baseProduct.name,
        active: true,
        parentProductId: variant.id,
        prices: validPrices,
        reason: "Prueba subvariante",
        authorizerPin: "1234",
      }),
    ).rejects.toThrow("Una variante no puede tener variantes.");

    const anotherBase = (await api.bootstrap()).products.find(
      (p) => p.id !== baseProduct.id && !p.parentProductId,
    )!;

    await expect(
      api.updateProduct({
        productId: baseProduct.id,
        categoryId: baseProduct.categoryId,
        name: baseProduct.name,
        active: true,
        parentProductId: anotherBase.id,
        prices: validPrices,
        reason: "Prueba convertir padre con hijos en variante",
        authorizerPin: "1234",
      }),
    ).rejects.toThrow(
      "Un producto con variantes no puede convertirse en variante.",
    );
  });

  it("permite liquidar envíos de múltiples repartidores en una misma operación", async () => {
    const api = createDemoApi(new MemoryStorage());
    const driverA = await api.createDriver({
      fullName: "Repartidor Alpha",
      authorizerPin: "1234",
    });
    const driverB = await api.createDriver({
      fullName: "Repartidor Beta",
      authorizerPin: "1234",
    });

    const order1 = await api.createOrder({
      type: "DELIVERY",
      deliveryFeeMinor: 200_000,
      driverUserId: driverA.id,
      customerName: "Cliente A",
      customerPhone: "1122334455",
      deliveryAddress: "Calle Falsa 123",
    });
    const order2 = await api.createOrder({
      type: "DELIVERY",
      deliveryFeeMinor: 300_000,
      driverUserId: driverB.id,
      customerName: "Cliente B",
      customerPhone: "1122334466",
      deliveryAddress: "Calle Falsa 456",
    });

    await api.addOrderItem({ orderId: order1.id, productId: "prod-muzza" });
    await api.addOrderItem({ orderId: order2.id, productId: "prod-muzza" });

    await api.confirmOrder({ orderId: order1.id });
    await api.confirmOrder({ orderId: order2.id });

    const currentOrders = (await api.bootstrap()).orders;
    const freshOrder1 = currentOrders.find((o) => o.id === order1.id)!;
    const freshOrder2 = currentOrders.find((o) => o.id === order2.id)!;

    await api.payOrder({
      orderId: order1.id,
      payments: [
        { methodCode: "TRANSFER", amountMinor: freshOrder1.totalMinor },
      ],
    });
    await api.payOrder({
      orderId: order2.id,
      payments: [
        { methodCode: "TRANSFER", amountMinor: freshOrder2.totalMinor },
      ],
    });

    await api.updateOrderStatus({ orderId: order1.id, status: "DELIVERED" });
    await api.updateOrderStatus({ orderId: order2.id, status: "DELIVERED" });

    const before = await api.bootstrap();
    const ledger1 = before.deliveryLedger.find((l) => l.orderId === order1.id)!;
    const ledger2 = before.deliveryLedger.find((l) => l.orderId === order2.id)!;
    expect(ledger1.status).toBe("PENDING");
    expect(ledger2.status).toBe("PENDING");
    expect(ledger1.driverUserId).not.toBe(ledger2.driverUserId);

    const settled = await api.settleDelivery({
      ledgerIds: [ledger1.id, ledger2.id],
      reason: "Liquidación combinada fin de turno",
      authorizerPin: "1234",
    });

    expect(settled).toHaveLength(2);
    expect(settled.every((s) => s.status === "SETTLED")).toBe(true);

    const after = await api.bootstrap();
    expect(after.deliveryLedger.find((l) => l.id === ledger1.id)?.status).toBe(
      "SETTLED",
    );
    expect(after.deliveryLedger.find((l) => l.id === ledger2.id)?.status).toBe(
      "SETTLED",
    );
  });

  it("unifica productos duplicados al agregar y permite modificar la cantidad con updateOrderItemQuantity", async () => {
    const api = createDemoApi(new MemoryStorage());
    const order = await api.createOrder({
      type: "TAKEAWAY",
      customerName: "Juan Perez",
      customerPhone: "11 2233-4455",
      waiterUserId: "user-waiter",
    });

    // 1. Agregar primera vez
    const orderWithFirst = await api.addOrderItem({
      orderId: order.id,
      productId: "prod-muzza",
      quantity: 1,
    });
    expect(orderWithFirst.items).toHaveLength(1);
    expect(orderWithFirst.items[0]?.quantity).toBe(1);
    const itemId = orderWithFirst.items[0]!.id;

    // 2. Agregar el mismo producto -> debe sumar cantidad en lugar de duplicar línea
    const orderWithSecond = await api.addOrderItem({
      orderId: order.id,
      productId: "prod-muzza",
      quantity: 3,
    });
    expect(orderWithSecond.items).toHaveLength(1);
    expect(orderWithSecond.items[0]?.id).toBe(itemId);
    expect(orderWithSecond.items[0]?.quantity).toBe(4);

    // 3. Modificar cantidad con updateOrderItemQuantity
    const orderUpdated = await api.updateOrderItemQuantity({
      orderId: order.id,
      itemId,
      quantity: 6,
    });
    expect(orderUpdated.items).toHaveLength(1);
    expect(orderUpdated.items[0]?.quantity).toBe(6);

    // 4. Rechazar cantidades no válidas
    await expect(
      api.updateOrderItemQuantity({
        orderId: order.id,
        itemId,
        quantity: 0,
      }),
    ).rejects.toThrow("La cantidad debe ser mayor que cero.");
  });
});
