import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { fixture, profile } from "./fiscal-test-helper";
import { rewindPurchaseTestSchema } from "./purchase-migration-test-helper";
import type { FiscalAccess, FiscalSimulation } from "@gastronomy/contracts";

const credit = (d: FiscalSimulation, amount = 100) => ({
  invoiceId: d.id,
  expectedBalanceMinor: d.amountMinor,
  amountMinor: amount,
  reason: "PRICE" as const,
  requestId: randomUUID(),
});

test("nota parcial y saldo: dos conexiones, reintentos, serie separada y cobro intacto", (t) => {
  const { repo, connect, sale, run, send } = fixture(t, true);
  const order = sale(),
    d = run(send(order, "APPROVE"));
  const old = repo.getOrder(order.orderId),
    cash = repo.bootstrap().cashSession;
  const other = connect();
  const input = credit(d);
  for (const bad of [
    0,
    -1,
    0.5,
    Number.MAX_SAFE_INTEGER + 1,
    d.amountMinor + 1,
  ])
    assert.throws(
      () => repo.fiscalCredit({ ...input, amountMinor: bad }),
      /importe/,
    );
  const partial = repo.fiscalCredit(input);
  assert.deepEqual(other.fiscalCredit(input), partial);
  assert.throws(
    () => other.fiscalCredit({ ...input, amountMinor: 50 }),
    /confirmación/,
  );
  assert.throws(() => other.fiscalCredit(credit(d)), /saldo cambió/);
  assert.throws(
    () => other.fiscalCredit({ ...credit(d), invoiceId: partial.id }),
    /verificar/,
  );
  assert.equal(partial.originalId, d.id);
  assert.equal(partial.invoiceClass, d.invoiceClass);
  assert.equal(partial.serial, 1);
  const remaining = d.amountMinor - 100;
  const full = other.fiscalCredit({
    ...credit(d, remaining),
    expectedBalanceMinor: remaining,
  });
  assert.equal(full.serial, 2);
  assert.deepEqual(repo.fiscalCredit(input), partial);
  assert.throws(() => repo.fiscalCredit(credit(d)), /saldo cambió/);
  assert.equal(
    repo.fiscalHistory({ filter: "APPROVED" }).rows[0]?.creditedMinor,
    d.amountMinor,
  );
  assert.equal(repo.fiscalHistory({ filter: "CREDIT" }).rows.length, 2);
  assert.deepEqual(repo.getOrder(order.orderId), old);
  assert.deepEqual(repo.bootstrap().cashSession, cash);
  assert.equal(run(send(sale(), "APPROVE")).serial, 2);
});

test("no hay notas ni copias sin aprobación coincidente", (t) => {
  const { repo, sale, run, send } = fixture(t);
  for (const scenario of ["REJECT", "APPROVE", "TIMEOUT"] as const) {
    const d = run(send(sale(), scenario));
    if (scenario === "APPROVE")
      repo.db
        .prepare(
          "UPDATE fiscal_sim_responses SET amount_minor=1 WHERE attempt_id=?",
        )
        .run(d.id);
    assert.throws(() => repo.fiscalCredit(credit(d)), /verificar/);
    assert.throws(() => repo.beginFiscalCopy(d.id), /verificar/);
  }
  assert.equal(repo.fiscalHistory({ filter: "PENDING" }).rows.length, 1);
  assert.equal(repo.fiscalHistory({ filter: "REJECTED" }).rows.length, 1);
  assert.equal(repo.fiscalHistory({ filter: "CREDIT" }).rows.length, 0);
});

test("paginación, fecha local y búsqueda por serie o pedido; no depende del perfil actual", (t) => {
  const { repo, sale, run, send } = fixture(t);
  const d = run(send(sale(), "APPROVE"));
  for (let i = 0; i < 21; i++)
    repo.fiscalCredit({
      ...credit(d, 1),
      expectedBalanceMinor: d.amountMinor - i,
    });
  const first = repo.fiscalHistory({ filter: "CREDIT" }),
    last = repo.fiscalHistory({ filter: "CREDIT", offset: 20 });
  assert.equal(first.more, true);
  assert.equal(last.more, false);
  assert.equal(last.rows.length, 1);
  assert.equal(
    new Set([...first.rows, ...last.rows].map((d) => d.id)).size,
    21,
  );
  assert.equal(
    repo.fiscalHistory({ query: "#" + d.orderNumber, filter: "APPROVED" })
      .rows[0]?.id,
    d.id,
  );
  assert.equal(
    repo.fiscalHistory({ query: "00007-00000002" }).rows[0]?.kind,
    "CREDIT",
  );
  assert.equal(repo.fiscalHistory({ query: "9-2" }).rows.length, 0);
  repo.db
    .prepare("UPDATE fiscal_sim_attempts SET created_at=? WHERE id=?")
    .run(new Date(2025, 9, 9, 23, 59, 59).toISOString(), d.id);
  assert.equal(
    repo.fiscalHistory({ from: "2025-10-09", to: "2025-10-09" }).rows[0]?.id,
    d.id,
  );
  assert.equal(repo.fiscalHistory({ to: "2025-10-08" }).rows.length, 0);
  assert.throws(() => repo.fiscalHistory({ from: "2025-02-30" }), /fechas/);
  assert.throws(() => repo.fiscalHistory({ offset: -1 }), /filtros/);
  assert.throws(
    () => repo.fiscalHistory({ filter: "toString" as never }),
    /filtros/,
  );
  repo.saveFiscalProfile({
    ...profile,
    enabled: false,
    taxpayerName: "Otro emisor",
  });
  assert.equal(repo.bootstrap().fiscalHistoryAvailable, true);
  const invoice = repo.beginFiscalCopy(d.id);
  assert.equal(invoice.snapshot?.issuer, profile.taxpayerName);
  assert.ok(invoice.snapshot?.items[0]?.name);
  assert.equal(invoice.snapshot?.items[0]?.totalMinor, d.amountMinor);
  assert.ok(!JSON.stringify(invoice).includes("Pedido QA"));
  repo.finishFiscalCopy(invoice.copyId, "CANCELED");
  assert.throws(
    () => repo.finishFiscalCopy(invoice.copyId, "PRINTED"),
    /registrar/,
  );
  const note = repo.beginFiscalCopy(last.rows[0]!.id);
  assert.equal(note.document.originalSerial, d.serial);
  repo.finishFiscalCopy(note.copyId, "PRINTED");
  assert.equal(repo.fiscalHistory({ filter: "APPROVED" }).rows[0]?.copies, 0);
  assert.equal(
    repo.fiscalHistory({ filter: "CREDIT", offset: 20 }).rows[0]?.copies,
    1,
  );
});

test("migración 68 con factura existente: solo resumen sin reconstruir el pedido", (t) => {
  const { repo, sale, run, send, close, connect } = fixture(t, true);
  const d = run(send(sale(), "APPROVE"));
  rewindPurchaseTestSchema(repo.db, 68);
  close();
  const next = connect();
  assert.equal(next.beginFiscalCopy(d.id).snapshot, null);
  assert.equal(
    next.fiscalCredit(credit(d, d.amountMinor)).amountMinor,
    d.amountMinor,
  );
  assert.deepEqual(next.db.prepare("PRAGMA foreign_key_check").all(), []);
});

test("los permisos se validan por persona, no se amplían al cambiar de rol ni al editar sin cambios", async (t) => {
  const { repo, sale, run, send } = fixture(t);
  const admin = repo.currentUser().id;
  const d = run(send(sale(), "APPROVE"));
  const member = repo.createUser({
    fullName: "Caja QA",
    pin: "3812",
    roleCode: "CASHIER",
    authorizerPin: "2468",
    fiscalAccess: ["fiscal.history", "fiscal.reprint"],
  });
  const update = (
    fiscalAccess?: FiscalAccess[],
    roleCode: "WAITER" | "CASHIER" | "MANAGER" = "CASHIER",
  ) =>
    repo.updateUser({
      userId: member.id,
      roleCode,
      authorizerPin: "2468",
      active: true,
      reason: "Control QA",
      fiscalAccess,
    });
  assert.throws(() => update(["fiscal.credit"]), /permisos/);
  assert.throws(
    () => update(["fiscal.history", "settings.manage" as never]),
    /permisos/,
  );
  assert.throws(
    () => update(["fiscal.history", "fiscal.credit"], "WAITER"),
    /permisos/,
  );
  assert.deepEqual(update().permissions, member.permissions);
  const enter = () => repo.switchOperator({ userId: member.id, pin: "3812" });
  const leave = () => repo.switchOperator({ userId: admin, pin: "2468" });
  await enter();
  assert.equal(repo.fiscalHistory({}).rows[0]?.id, d.id);
  assert.ok(repo.beginFiscalCopy(d.id));
  assert.throws(() => repo.fiscalCredit(credit(d)), /permiso/);
  assert.throws(() => repo.fiscalSimulation({ action: "LIST" }), /permiso/);
  assert.throws(() => repo.saveFiscalProfile(profile), /permiso/);
  await leave();
  update(["fiscal.history", "fiscal.credit", "fiscal.simulate"]);
  await enter();
  assert.ok(repo.fiscalCredit(credit(d)));
  assert.throws(() => repo.beginFiscalCopy(d.id), /permiso/);
  assert.ok(repo.fiscalSimulation({ action: "LIST" }).length);
  assert.ok(!repo.currentUser().permissions.includes("settings.manage"));
  await leave();
  assert.ok(
    !update(undefined, "WAITER").permissions.includes("fiscal.history"),
  );
  update([], "MANAGER");
  await enter();
  assert.equal(repo.bootstrap().fiscalHistoryAvailable, undefined);
  assert.throws(() => repo.fiscalHistory({}), /permiso/);
  assert.throws(() => repo.fiscalSimulation({ action: "LIST" }), /permiso/);
});
