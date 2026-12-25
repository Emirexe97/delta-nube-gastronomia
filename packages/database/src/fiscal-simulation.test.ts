import { test } from "node:test";
import assert from "node:assert/strict";
import type { FiscalScenario } from "@gastronomy/contracts";
import { fixture, profile } from "./fiscal-test-helper";
import { rewindPurchaseTestSchema } from "./purchase-migration-test-helper";
import { SqliteGastronomyRepository } from "./sqlite-repository";

test("doble envío y otra conexión a la misma base jamás crean dos aprobaciones; sin cambios en la venta", (t) => {
  const { repo, connect, sale, send, run, count } = fixture(t, true);
  const input = sale();
  const other = connect();
  const request = send(input, "APPROVE");
  const before = repo.getOrder(input.orderId);
  const cash = repo.bootstrap().cashSession?.expectedAmountMinor;
  const first = run(request);
  assert.equal(first.state, "AUTHORIZED");
  assert.equal(first.serial, 1);
  assert.deepEqual(run(request), first);
  assert.deepEqual(other.fiscalSimulation(request), [first]);
  assert.deepEqual(run({ action: "CONSULT", id: first.id }), first);
  assert.throws(
    () =>
      run(
        send(
          { ...input, receiverDocumentType: "DNI", receiverTaxId: "12345678" },
          "APPROVE",
        ),
      ),
    /Ya hay/,
  );
  assert.deepEqual(count(), [1, 1]);
  assert.deepEqual(repo.getOrder(input.orderId), before);
  assert.equal(repo.bootstrap().cashSession?.expectedAmountMinor, cash);
  const second = run(send(sale(), "APPROVE"));
  assert.equal(second.serial, 2);
});

test("respuesta perdida tras aprobar: persiste al cerrar y reabrir SQLite, consulta sin reenviar ni depender del perfil activo", (t) => {
  const { repo, connect, close, sale, send, run, count } = fixture(t, true);
  const input = sale(),
    other = sale();
  const req = send(input, "TIMEOUT");
  const pending = run(req);
  assert.equal(pending.state, "PENDING");
  assert.deepEqual(count(), [1, 1]);
  assert.deepEqual(run(req), pending);
  assert.throws(() => run(send(other, "APPROVE")), /serie/);
  assert.throws(() => run(send(input, "APPROVE", pending.id)), /Ya hay/);
  repo.saveFiscalProfile({ ...profile, enabled: false });
  close();
  const reopened = connect();
  const list = reopened.fiscalSimulation({ action: "LIST" });
  assert.deepEqual(list, [pending]);
  const checked = reopened.fiscalSimulation({
    action: "CONSULT",
    id: pending.id,
  })[0]!;
  assert.equal(checked.state, "AUTHORIZED");
  assert.equal(checked.serial, pending.serial);
  assert.equal(checked.id, pending.id);
  assert.deepEqual(
    reopened.fiscalSimulation({ action: "CONSULT", id: pending.id }),
    [checked],
  );
  assert.equal(
    reopened.db
      .prepare("SELECT COUNT(*) FROM fiscal_sim_responses")
      .pluck()
      .get(),
    1,
  );
});

test("corte previo: consultar antes de reintentar; una consulta fallida no prueba ausencia", (t) => {
  const { repo, sale, send, run, count } = fixture(t);
  const input = sale();
  const offline = run(send(input, "OFFLINE"));
  assert.equal(offline.state, "PENDING");
  assert.deepEqual(count(), [1, 0]);
  const consult = { action: "CONSULT", id: offline.id } as const;
  repo.db.exec("ALTER TABLE fiscal_sim_responses RENAME TO offline_responses");
  assert.throws(() => run(consult));
  assert.equal(
    run({ action: "LIST", orderId: input.orderId }).state,
    "PENDING",
  );
  repo.db.exec("ALTER TABLE offline_responses RENAME TO fiscal_sim_responses");
  assert.equal(run(consult).state, "NOT_FOUND");
  assert.deepEqual(count(), [1, 0]);
  assert.equal(run(send(input, "APPROVE")).state, "NOT_FOUND");
  const retry = send(input, "APPROVE", offline.id);
  const ok = run(retry);
  assert.equal(ok.state, "AUTHORIZED");
  assert.equal(ok.serial, 1);
  assert.deepEqual(run(retry), ok);
  assert.deepEqual(count(), [2, 1]);
});

test("rechazo explícito no consume número; corregir receptor requiere una nueva revisión y reintento trazable", (t) => {
  const { repo, sale, send, run, count } = fixture(t);
  const input = sale();
  const req = send(input, "REJECT");
  const rejected = run(req);
  assert.equal(rejected.state, "REJECTED");
  assert.deepEqual(run(req), rejected);
  assert.deepEqual(count(), [1, 1]);
  const corrected = {
    ...input,
    receiverDocumentType: "DNI" as const,
    receiverTaxId: "12345678",
  };
  assert.throws(
    () => run({ ...req, input: corrected, retryOf: rejected.id }),
    /Cambió/,
  );
  assert.throws(() => run(send(corrected, "APPROVE")), /Ya hay/);
  const approved = run(send(corrected, "APPROVE", rejected.id));
  assert.equal(approved.serial, rejected.serial);
  assert.equal(approved.state, "AUTHORIZED");
  assert.notEqual(approved.id, rejected.id);
  assert.deepEqual(repo.fiscalSimulation({ action: "LIST" }), [
    approved,
    rejected,
  ]);
  assert.deepEqual(count(), [2, 2]);
});

test("inconsistencia de importe o de identidad bloquea serie y pedido, sin adjudicar la autorización", (t) => {
  const { repo, sale, send, run, count } = fixture(t);
  const input = sale();
  const pending = run(send(input, "TIMEOUT"));
  repo.db
    .prepare(
      "UPDATE fiscal_sim_responses SET amount_minor=amount_minor+1 WHERE attempt_id=?",
    )
    .run(pending.id);
  const mismatch = run({ action: "CONSULT", id: pending.id });
  assert.equal(mismatch.state, "MISMATCH");
  assert.throws(() => run(send(input, "APPROVE", pending.id)), /Ya hay/);
  const other = sale();
  assert.throws(() => run(send(other, "APPROVE")), /serie/);
  assert.deepEqual(count(), [1, 1]);
  repo.saveFiscalProfile({ ...profile, pointOfSaleNumber: 8 });
  assert.equal(run(send(other, "APPROVE")).serial, 1);
  assert.throws(() => run(send(input, "APPROVE")), /Ya hay/);
});

test("se comprueban revisión, escenario, versión y emisor en el servidor; sin IVA o revisión no hay intento", (t) => {
  const { repo, sale, send, run, count } = fixture(t);
  const input = sale();
  const req = send(input, "APPROVE");
  assert.throws(() => run({ ...req, previewKey: "inventada" }), /Cambió/);
  assert.throws(
    () => run({ ...req, scenario: "PRODUCTION" as FiscalScenario }),
    /escenario/,
  );
  assert.throws(
    () => run({ ...req, input: { ...input, version: 0 } }),
    /cambió/,
  );
  assert.throws(() => run({ ...req, retryOf: "ajeno" }), /reintento/);
  assert.throws(
    () => run({ ...req, input: sale("starter-napo-grande") }),
    /pendientes/,
  );
  repo.saveFiscalProfile({ ...profile, pointOfSaleNumber: 9 });
  assert.throws(() => run(req), /Cambió/);
  repo.saveFiscalProfile({ ...profile, enabled: false });
  assert.throws(() => run(req), /desactivada/);
  assert.deepEqual(count(), [0, 0]);
});

test("identificación del comprador no se registra en intento, respuesta, vista previa ni auditoría", (t) => {
  const { repo, sale, send, run } = fixture(t);
  const input = {
    ...sale(),
    receiver: "MONOTRIBUTO" as const,
    receiverTaxId: "20123456786",
    receiverName: "Receptor Confidencial",
    receiverAddress: "Dirección privada 592",
  };
  const preview = repo.reviewFiscalOrder(input);
  const req = send(input, "APPROVE");
  assert.throws(
    () =>
      run({
        ...req,
        input: { ...input, receiverAddress: "Otro domicilio 42" },
      }),
    /Cambió/,
  );
  const ok = run(req);
  assert.equal(ok.invoiceClass, "A");
  assert.equal(ok.state, "AUTHORIZED");
  const records = [
    "audit_log",
    "fiscal_sim_attempts",
    "fiscal_sim_responses",
    "fiscal_sim_snapshots",
  ].map((table) => repo.db.prepare("SELECT * FROM " + table).all());
  const raw = JSON.stringify([preview, ok, records]);
  for (const sensitive of [
    input.receiverName,
    input.receiverAddress,
    input.receiverTaxId,
    profile.taxId,
  ])
    assert.ok(!raw.includes(sensitive));
  assert.ok(!JSON.stringify(ok).includes(req.previewKey));
});

test("si falla el guardado de la respuesta local se recupera la aprobación confirmada sin emitir otra", (t) => {
  const { repo, send, sale, run, count } = fixture(t);
  const request = send(sale(), "APPROVE");
  repo.db
    .exec(`CREATE TEMP TRIGGER qa_drop_ack BEFORE UPDATE OF state ON fiscal_sim_attempts
    WHEN NEW.state='AUTHORIZED' BEGIN SELECT RAISE(ABORT,'QA: interrupción'); END;`);
  const pending = run(request);
  assert.equal(pending.state, "PENDING");
  assert.deepEqual(count(), [1, 1]);
  assert.deepEqual(run(request), pending);
  repo.db.exec("DROP TRIGGER qa_drop_ack");
  assert.equal(run({ action: "CONSULT", id: pending.id }).state, "AUTHORIZED");
  assert.deepEqual(count(), [1, 1]);
});

test("si cambió la venta mientras faltaba la respuesta, no se aplica la autorización a la versión nueva", (t) => {
  const { repo, send, sale, run, count } = fixture(t);
  const input = sale();
  const pending = run(send(input, "TIMEOUT"));
  repo.db
    .prepare("UPDATE orders SET version=version+1 WHERE id=?")
    .run(input.orderId);
  assert.equal(run({ action: "CONSULT", id: pending.id }).state, "MISMATCH");
  assert.deepEqual(count(), [1, 1]);
});

test("no se ejecuta el proveedor si falla el registro durable ni se puede usar una transacción exterior", (t) => {
  const { repo, send, sale, run, count } = fixture(t);
  const request = send(sale(), "APPROVE");
  assert.throws(
    () => repo.db.transaction(() => run(request))(),
    /otra operación/,
  );
  repo.db
    .exec(`CREATE TEMP TRIGGER qa_intent_error BEFORE INSERT ON fiscal_sim_attempts
    BEGIN SELECT RAISE(ABORT,'QA: interrupción'); END;`);
  assert.throws(() => run(request), /QA/);
  assert.deepEqual(count(), [0, 0]);
});

test("actualiza una base v67 sin inventar ensayos para ventas previas", (t) => {
  const { repo, path, close, sale } = fixture(t, true);
  const input = sale();
  const order = repo.getOrder(input.orderId);
  rewindPurchaseTestSchema(repo.db, 67);
  close();
  const reopened = new SqliteGastronomyRepository(path);
  try {
    assert.equal(
      reopened.db
        .prepare("SELECT COUNT(*) FROM schema_migrations WHERE version=68")
        .pluck()
        .get(),
      1,
    );
    assert.equal(
      reopened.db
        .prepare("SELECT COUNT(*) FROM fiscal_sim_attempts")
        .pluck()
        .get(),
      0,
    );
    // The fixture records today's operator, but v67 had no name snapshot.
    // The migration must not attribute old payments to the current operator.
    assert.ok(order.payments[0]?.operatorName);
    assert.deepEqual(reopened.getOrder(input.orderId), {
      ...order,
      payments: order.payments.map(({ operatorName: _, ...payment }) => payment),
    });
    assert.deepEqual(reopened.db.prepare("PRAGMA foreign_key_check").all(), []);
  } finally {
    reopened.close();
  }
});
