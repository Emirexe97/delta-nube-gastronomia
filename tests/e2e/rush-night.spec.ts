import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import { setTimeout as pause } from "node:timers/promises";
import type { OrderDto } from "../../packages/contracts/src";
import {
  localLab,
  prepare,
  sampleResources,
  kitchen,
  bill,
  type Line,
} from "./rush-lab";
import {
  pair,
  plan,
  stage,
  send,
  group,
  type Lab,
  type Setup,
  type Send,
} from "./rush-phones";
import { runCounter } from "./rush-register";

type Table = {
  origin: number;
  current: number;
  id: string;
  number: number;
  rounds: Send[];
  total: number;
  method?: string;
  cancelled?: boolean;
  bill?: Line[];
};
type Counter = Awaited<ReturnType<typeof runCounter>>;
const contents = (o: OrderDto) =>
  group(
    o.items.map((item) => ({
      name: item.productNameSnapshot,
      quantity: item.quantity,
    })),
  );
const expected = (t: Table) => group(t.rounds.flatMap((r) => r.lines));
const distribution = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  const at = (p: number) => sorted[Math.ceil(sorted.length * p) - 1]!;
  return { n: sorted.length, p50: at(0.5), p95: at(0.95), max: at(1) };
};

async function checkRound(
  lab: Lab,
  setup: Setup,
  tables: Map<number, Table>,
  round: Send[],
  count: number,
) {
  await expect
    .poll(
      async () =>
        (await lab.slips()).filter((s) => s.device === kitchen).length,
      { timeout: 18000 },
    )
    .toBe(count);
  const orders = (await lab.pos.evaluate(() => window.gastronomy.bootstrap()))
    .orders;
  const received = await lab.slips();
  for (const batch of round) {
    const matches = orders.filter((o) => o.tableNumber === batch.table);
    expect(matches, "Pedidos en la mesa " + batch.table).toHaveLength(1);
    const o = matches[0]!;
    const known = tables.get(batch.table);
    expect(batch.wire[0]!.expectedOrderId ?? null).toBe(known?.id ?? null);
    const t: Table = known ?? {
      origin: batch.table,
      current: batch.table,
      id: o.id,
      number: o.number,
      rounds: [],
      total: 0,
    };
    t.rounds.push(batch);
    t.total += batch.price;
    tables.set(batch.table, t);
    expect(o).toMatchObject({
      id: t.id,
      number: t.number,
      type: "DINE_IN",
      waiterUserId: setup.staff[batch.waiter]!.id,
      totalMinor: t.total,
      paymentStatus: "UNPAID",
      cashSessionCreatedId: setup.session,
    });
    expect(contents(o), "Pedido acumulado mesa " + t.origin).toEqual(
      expected(t),
    );
    const tickets = received.filter(
      (s) =>
        s.device === kitchen && s.order === t.number && s.table === t.origin,
    );
    expect(tickets, "Comandas para mesa " + t.origin).toHaveLength(
      t.rounds.length,
    );
    expect(group(tickets.at(-1)!.lines), "Agregados mesa " + t.origin).toEqual(
      group(batch.lines),
    );
    expect(
      group(tickets.flatMap((ticket) => ticket.lines)),
      "Cocina acumulada mesa " + t.origin,
    ).toEqual(expected(t));
  }
  return orders.filter(
    (o) =>
      o.type === "DINE_IN" &&
      !["DELIVERED", "CANCELLED"].includes(o.operationalStatus),
  ).length;
}

async function charge(lab: Lab, t: Table, replay: boolean) {
  const orderId = t.id;
  await lab.pos.evaluate(
    (orderId) =>
      window.gastronomy.printOrder({ orderId, kind: "CUSTOMER_BILL" }),
    orderId,
  );
  const tickets = (await lab.slips()).filter(
    (s) => s.device === bill && s.order === t.number,
  );
  expect(tickets, "Cuenta del pedido " + t.number).toHaveLength(1);
  expect(tickets[0]!.table).toBe(t.current);
  t.bill = tickets[0]!.lines;
  expect(group(t.bill), "Cuenta impresa mesa " + t.current).toEqual(
    expected(t),
  );
  const methodCode = ["CASH", "DEBIT", "TRANSFER", "CREDIT"][t.origin % 4]!;
  const input = {
    orderId,
    idempotencyKey: randomUUID(),
    finalStatus: "DELIVERED" as const,
    payments: [{ methodCode, amountMinor: t.total }],
  };
  const collect = () =>
    lab.pos.evaluate((input) => window.gastronomy.completeOrder(input), input);
  const start = Date.now();
  const paid = await collect();
  const end = Date.now();
  if (replay) expect((await collect()).payments).toEqual(paid.payments);
  expect(paid).toMatchObject({
    id: t.id,
    tableNumber: t.current,
    operationalStatus: "DELIVERED",
    paymentStatus: "PAID",
    totalMinor: t.total,
  });
  expect(contents(paid)).toEqual(expected(t));
  expect(
    paid.payments.map((p) => ({
      methodCode: p.methodCode,
      amountMinor: p.amountMinor,
    })),
  ).toEqual(input.payments);
  t.method = methodCode;
  return { start, end };
}

function verifyRows(file: string, tables: Table[], sales: number) {
  // Cross-check every original line, not just the totals: a swapped product can have the same price.
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const saved = db
      .prepare(
        `SELECT b.request_id AS requestId, b.order_id AS orderId,
      l.line_id AS lineId, l.product_id AS productId, l.quantity
      FROM waiter_batches b JOIN waiter_batch_lines l USING(request_id) ORDER BY l.line_id`,
      )
      .all();
    const planned = tables
      .flatMap((t) =>
        t.rounds.flatMap((batch) => {
          const data = batch.wire[0]!;
          return data.lines.map((l) => ({
            orderId: t.id,
            requestId: data.requestId,
            lineId: l.lineId,
            productId: l.productId,
            quantity: l.quantity,
          }));
        }),
      )
      .sort((a, b) => (a.lineId < b.lineId ? -1 : a.lineId > b.lineId ? 1 : 0));
    expect(saved).toEqual(planned);
    expect(db.prepare("SELECT count(*) AS n FROM payments").get()?.n).toBe(
      sales,
    );
    return saved.length;
  } finally {
    db.close();
  }
}

async function reconcile(
  lab: Lab,
  setup: Setup,
  tables: Table[],
  counter: Counter,
) {
  const snapshot = await lab.pos.evaluate(() => window.gastronomy.bootstrap());
  const orderCount = tables.length + counter.length - 2;
  expect(snapshot.orders).toHaveLength(orderCount + 2);
  expect(
    snapshot.orders.filter((o) => o.operationalStatus === "CANCELLED"),
  ).toHaveLength(2);
  expect(
    snapshot.orders.filter((o) => o.operationalStatus === "DELIVERED"),
  ).toHaveLength(orderCount);
  expect(
    await lab.pos.evaluate(() => window.gastronomy.listDelayedWaiterBatches()),
  ).toHaveLength(0);
  const byMethod: Record<string, number> = {};
  const sold: Line[] = [{ name: "Muzzarella grande", quantity: 9 }];
  for (const row of counter)
    byMethod[row.method] = (byMethod[row.method] ?? 0) + row.totalMinor;
  for (const t of tables) {
    const actual = snapshot.orders.find((o) => o.id === t.id)!;
    if (t.cancelled) {
      expect(actual.operationalStatus).toBe("CANCELLED");
      expect(actual.payments).toHaveLength(0);
      continue;
    }
    expect(actual.cashSessionPaidId).toBe(setup.session);
    expect(contents(actual)).toEqual(expected(t));
    expect(actual.payments).toHaveLength(1);
    byMethod[t.method!] = (byMethod[t.method!] ?? 0) + t.total;
    sold.push(...t.rounds.flatMap((r) => r.lines));
  }
  const sales = Object.values(byMethod).reduce((a, b) => a + b, 0);
  const counted = setup.opening + byMethod.CASH!;
  const closed = await lab.pos.evaluate(
    (input) => window.gastronomy.closeCashSession(input),
    { countedAmountMinor: counted, closingFloatAmountMinor: setup.opening },
  );
  expect(closed).toMatchObject({
    id: setup.session,
    status: "CLOSED",
    expectedAmountMinor: counted,
    countedAmountMinor: counted,
    differenceMinor: 0,
  });
  const { register, report } = await lab.pos.evaluate(
    async ({ cashSessionId, dateFrom }) => ({
      register: await window.gastronomy.getCashSessionReport({ cashSessionId }),
      report: await window.gastronomy.getDetailedReport({
        dateFrom,
        dateTo: dateFrom,
      }),
    }),
    { cashSessionId: setup.session, dateFrom: closed.businessDate },
  );
  expect(register.session).toMatchObject({
    cashRemovedAmountMinor: byMethod.CASH,
    closingFloatAmountMinor: setup.opening,
    differenceMinor: 0,
  });
  expect(register.totals).toMatchObject({ orderCount, salesMinor: sales });
  expect(report.orderCount).toBe(orderCount);
  expect(report.salesTotalMinor).toBe(sales);
  expect(
    Object.fromEntries(
      report.byPaymentMethod
        .filter((m) => m.amountMinor)
        .map((m) => [m.code, m.amountMinor]),
    ),
  ).toEqual(byMethod);
  expect(group(register.byProduct)).toEqual(group(sold));
  expect(group(report.byProduct)).toEqual(group(sold));
  return {
    salesMinor: sales,
    byMethodMinor: byMethod,
    openingMinor: setup.opening,
    expectedMinor: closed.expectedAmountMinor,
    countedMinor: closed.countedAmountMinor,
    differenceMinor: closed.differenceMinor,
    sold: group(sold),
  };
}

test("Noche de alta demanda: mozos, comandas, cuentas y cierre de caja", async ({
  browser,
}, info) => {
  const mode = process.env.GASTRONOMY_QA_RUSH;
  const large = mode === "large";
  test.skip(
    mode !== "burst" && mode !== "paced" && !large,
    "Simulación manual: GASTRONOMY_QA_RUSH=burst, paced o large",
  );
  test.setTimeout(600_000);
  const lab = await localLab();
  const pos = lab.pos;
  const verified: {
    wave: number;
    open: number;
    accepted: number;
    verifiedBatches: number;
    at: number;
  }[] = [];
  try {
    const setup = await prepare(pos, large);
    const phones = await Promise.all(
      setup.staff.map((staff, i) => pair(browser, lab, staff, i)),
    );
    await pos.getByRole("link", { name: "Salón", exact: true }).click();
    const stop = await sampleResources(lab.app);
    const started = Date.now();
    const tables = new Map<number, Table>();
    const payments: { start: number; end: number }[] = [];
    const history: Send[] = [];
    const active: number[] = [];
    let counter: Counter = [];
    const collect = async (numbers: number[]) => {
      for (const n of numbers)
        payments.push(await charge(lab, tables.get(n)!, n === 45));
    };
    async function cashier(wave: number, round: Send[]) {
      if (![2, 5, 6].includes(wave)) return;
      await expect
        .poll(() => round.some((b) => b.sentAt > 0), {
          intervals: [10, 20, 30],
        })
        .toBe(true);
      if (wave === 2) counter = await runCounter(pos);
      if (wave === 5) {
        await collect([45, 46, 47, 48, 49]);
        for (const n of [41, 42]) {
          const t = tables.get(n)!;
          const result = await pos.evaluate(
            (orderId) =>
              window.gastronomy.cancelOrder({
                orderId,
                reason: "Cliente se retiró",
                authorizerPin: "",
              }),
            t.id,
          );
          expect(result.operationalStatus).toBe("CANCELLED");
          t.cancelled = true;
        }
        for (const n of [43, 44]) {
          const t = tables.get(n)!;
          const moved = await pos.evaluate(
            (input) => window.gastronomy.changeOrderTable(input),
            {
              orderId: t.id,
              targetTableId: setup.tables[n + (large ? 48 : 38)]!,
              reason: "Cambio de sector",
              authorizerPin: "",
            },
          );
          t.current = n + (large ? 48 : 38);
          expect(moved.tableNumber).toBe(t.current);
          expect(contents(moved)).toEqual(expected(t));
        }
      }
      if (wave === 6) await collect([43, 44, 50, 51, 52, 53, 54, 55]);
    }

    let pauseMs = 0;
    for (let wave = 0; wave < 7; wave++) {
      // Paced: two rounds, two more and a final group of three. Use wall time,
      // not fake clocks, altered limits or a replacement for the relay.
      if (mode === "paced" && (wave === 2 || wave === 4)) {
        const wait = 125_000;
        console.log("Pausa entre grupos de mesas (s):", wait / 1000);
        await pause(wait);
        pauseMs += wait;
      }
      const round = phones.map((_, i) => plan(setup, wave, i));
      await Promise.all(phones.map((p, i) => stage(p, round[i]!)));
      const results = await Promise.allSettled([
        ...phones.map((p, i) => send(p, round[i]!, lab, setup)),
        cashier(wave, round),
      ]);
      for (const r of results) if (r.status === "rejected") throw r.reason;
      history.push(...round);
      const open = await checkRound(lab, setup, tables, round, history.length);
      active.push(open);
      verified.push({
        wave: wave + 1,
        open,
        accepted: lab.accepted.length,
        verifiedBatches: history.length,
        at: Date.now(),
      });
      console.log(
        "Ronda",
        wave + 1,
        "| mesas abiertas",
        open,
        "| tandas verificadas",
        history.length,
        "aceptadas",
        lab.accepted.length,
      );
      if (wave === 4) {
        expect(open).toBe(large ? 50 : 25);
        await pos.reload();
        await pos.getByRole("link", { name: "Salón", exact: true }).click();
        await expect(
          pos.getByRole("button", {
            name: "Abrir pedido de mesa " + (large ? 90 : 65),
            exact: true,
          }),
        ).toBeVisible();
        await pos.screenshot({
          path: info.outputPath("salon.png"),
          animations: "disabled",
        });
      }
    }
    await collect(Array.from({ length: large ? 35 : 10 }, (_, i) => 56 + i));
    expect(new Set(history.map((b) => b.wire[0]!.requestId)).size).toBe(
      large ? 70 : 35,
    );
    const all = [...tables.values()];
    const register = await reconcile(lab, setup, all, counter);
    const usage = await stop();
    const persistedLines = verifyRows(lab.dbFile, all, large ? 53 : 28);
    const slips = await lab.slips();
    const tickets = slips.filter((s) => s.device === kitchen);
    const bills = slips.filter((s) => s.device === bill);
    expect(tickets).toHaveLength(large ? 70 : 35);
    expect(bills).toHaveLength(large ? 48 : 23);
    const batches = all.flatMap((t) =>
      t.rounds.map((b, index) => {
        const slip = tickets.filter((s) => s.table === t.origin)[index]!;
        return {
          table: t.origin,
          waiter: b.waiter + 1,
          round: b.wave + 1,
          order: t.number,
          fault: b.fault,
          relayAttempts: b.attempts,
          planned: group(b.lines),
          kitchen: group(slip.lines),
          toKitchenMs: slip.at - b.sentAt,
          toMobileMs: b.ackAt - b.sentAt,
        };
      }),
    );
    const regular = batches.filter((b) => b.fault === "normal");
    const overlap = payments.filter((p) =>
      history.some((b) => p.start <= b.ackAt && p.end >= b.sentAt),
    ).length;
    expect(overlap).toBeGreaterThan(0);
    const summary = {
      mode,
      pauseMs,
      elapsedMs: Date.now() - started,
      phones: phones.length,
      active,
      requests: history.length,
      persistedLines,
      kitchenTickets: tickets.length,
      kitchenUnits: tickets
        .flatMap((t) => t.lines)
        .reduce((n, l) => n + l.quantity, 0),
      bills: bills.length,
      cancelled: 2,
      moved: 2,
      pickups: 3,
      delivery: 2,
      sales: payments.length + counter.length,
      overlap,
      ms: {
        normalToKitchen: distribution(regular.map((b) => b.toKitchenMs)),
        normalToMobile: distribution(regular.map((b) => b.toMobileMs)),
        payment: distribution(payments.map((p) => p.end - p.start)),
      },
      usage,
      register,
    };
    const ledger = all.map((t) => ({
      table: t.origin,
      finalTable: t.current,
      order: t.number,
      kitchen: group(
        tickets.filter((s) => s.order === t.number).flatMap((s) => s.lines),
      ),
      bill: t.bill ? group(t.bill) : null,
      method: t.method ?? "CANCELLED",
      paidMinor: t.cancelled ? 0 : t.total,
    }));
    await writeFile(
      info.outputPath("noche.json"),
      JSON.stringify({ summary, batches, ledger }, null, 2) + "\n",
    );
    console.log(JSON.stringify(summary));
    expect(
      lab.rejected,
      "Respuestas HTTP fallidas del servicio de mozos",
    ).toHaveLength(0);
    await Promise.all(phones.map((p) => p.page.context().close()));
  } finally {
    try {
      const origin = lab.accepted[0] ?? Date.now();
      const relative = <T extends { at: number }>(event: T) => ({
        ...event,
        at: event.at - origin,
      });
      const report = {
        mode,
        msFromFirstPairing: true,
        verified: verified.map(relative),
        rejected: lab.rejected.map(relative),
      };
      await writeFile(
        info.outputPath("servicio.json"),
        JSON.stringify(report, null, 2) + "\n",
      );
    } finally {
      await lab.close();
    }
  }
});
