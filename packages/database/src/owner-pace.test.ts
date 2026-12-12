import assert from "node:assert/strict";
import test from "node:test";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { randomUUID } from "node:crypto";
import { configuredTestRepository } from "./configured-test-repository";
import { ownerPaceHasCoverage } from "@gastronomy/contracts";
import { readOwnerPace } from "./owner-pace";

test("cash reference must cover a cross-midnight window; sequential boxes can cover it together", () => {
  const start = new Date(2026, 11, 4, 18).getTime();
  const cutoff = new Date(2026, 11, 5, 1).getTime();
  assert.equal(
    ownerPaceHasCoverage(
      [{ start, end: new Date(2026, 11, 4, 23).getTime() }],
      { start, end: cutoff },
    ),
    false,
  );
  assert.equal(
    ownerPaceHasCoverage(
      [
        { start, end: new Date(2026, 11, 4, 22).getTime() },
        { start: new Date(2026, 11, 4, 22).getTime(), end: cutoff },
      ],
      { start, end: cutoff },
    ),
    true,
  );
});

test("owner pace needs an open shift and rejects invalid clock values", () => {
  const path = join(tmpdir(), `owner-pace-${randomUUID()}.sqlite`);
  const repo = configuredTestRepository(path, { seedStarterCatalog: true });
  try {
    assert.deepEqual(
      readOwnerPace(repo.db, {
        now: new Date(2026, 11, 11, 21, 0).toISOString(),
      }),
      {
        status: "no-open-session",
        businessDate: null,
        currentOrders: 0,
        comparisonOrders: null,
        difference: null,
        percent: null,
        sampleSize: 0,
        sampleDates: [],
        cutoffAt: null,
        explanation: "Abrí una caja para comparar el ritmo de este turno.",
      },
    );
    assert.throws(
      () => readOwnerPace(repo.db, { now: "fecha" }),
      /fecha de consulta no es válida/i,
    );
  } finally {
    repo.close();
    for (const suffix of ["", "-shm", "-wal"]) {
      try {
        rmSync(path + suffix);
      } catch {
        /* absent journal */
      }
    }
  }
});

test("SQLite owner pace returns a ready comparison across four real Friday cash shifts", () => {
  const path = join(tmpdir(), `owner-pace-ready-${randomUUID()}.sqlite`);
  const repo = configuredTestRepository(path, { seedStarterCatalog: true });
  try {
    const opened = repo.openCashSession({ openingAmountMinor: 0 });
    const db = repo.db;
    const now = new Date(2026, 11, 12, 1);
    const nowIso = now.toISOString();
    const anchor = new Date(2026, 11, 11, 18).toISOString();
    const currentRow = db
      .prepare("SELECT * FROM cash_sessions WHERE id=?")
      .get(opened.id) as Record<string, unknown>;
    db.prepare(
      "UPDATE cash_sessions SET business_date=?,opened_at=? WHERE id=?",
    ).run("2026-12-11", anchor, opened.id);
    const addHistory =
      db.prepare(`INSERT INTO cash_sessions(id,number,business_date,opened_at,closed_at,opened_by_user_id,closed_by_user_id,opening_amount_minor,expected_amount_minor,counted_amount_minor,difference_minor,status,note)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`);
    const addBox = (
      id: string,
      number: number,
      date: string,
      start: string,
      end: string,
    ) =>
      addHistory.run(
        id,
        number,
        date,
        start,
        end,
        currentRow.opened_by_user_id,
        currentRow.opened_by_user_id,
        0,
        0,
        0,
        0,
        "CLOSED",
        null,
      );
    const lunchId = `lunch-${randomUUID()}`;
    addBox(
      lunchId,
      99,
      "2026-12-11",
      new Date(2026, 11, 11, 12).toISOString(),
      new Date(2026, 11, 11, 14).toISOString(),
    );
    const lunchDraft = repo.createOrder({
      type: "TAKEAWAY",
      customerName: "Lunch",
      customerPhone: "1112345678",
      deliveryAddress: "QA lunch",
    });
    repo.addOrderItem({
      orderId: lunchDraft.id,
      productId: "starter-muzza-grande",
    });
    repo.confirmOrder({ orderId: lunchDraft.id });
    db.prepare(
      "UPDATE orders SET cash_session_created_id=?,created_at=? WHERE id=?",
    ).run(lunchId, new Date(2026, 11, 11, 13).toISOString(), lunchDraft.id);
    const dates = ["2026-12-04", "2026-11-27", "2026-11-20", "2026-11-13"];
    dates.forEach((date, index) => {
      const [y, m, d] = date.split("-").map(Number);
      const id = `history-${index}-${randomUUID()}`;
      const endHour = index === 0 ? 22 : 1;
      addBox(
        id,
        100 + index * 2,
        date,
        new Date(y!, m! - 1, d!, 18).toISOString(),
        new Date(
          y!,
          m! - 1,
          d! + (endHour === 1 ? 1 : 0),
          endHour,
        ).toISOString(),
      );
      if (index === 0)
        addBox(
          `${id}-late`,
          101 + index * 2,
          date,
          new Date(y!, m! - 1, d!, 23).toISOString(),
          new Date(y!, m! - 1, d! + 1, 1).toISOString(),
        );
      const draft = repo.createOrder({
        type: "TAKEAWAY",
        customerName: `Hist ${index}`,
        customerPhone: "1112345678",
        deliveryAddress: "QA 1",
      });
      repo.addOrderItem({
        orderId: draft.id,
        productId: "starter-muzza-grande",
      });
      repo.confirmOrder({ orderId: draft.id });
      db.prepare(
        "UPDATE orders SET cash_session_created_id=?,created_at=? WHERE id=?",
      ).run(id, new Date(y!, m! - 1, d!, 20).toISOString(), draft.id);
    });
    const draft = repo.createOrder({
      type: "TAKEAWAY",
      customerName: "Actual",
      customerPhone: "1112345678",
      deliveryAddress: "QA actual",
    });
    repo.addOrderItem({ orderId: draft.id, productId: "starter-muzza-grande" });
    repo.confirmOrder({ orderId: draft.id });
    db.prepare("UPDATE orders SET created_at=? WHERE id=?").run(
      new Date(2026, 11, 11, 23).toISOString(),
      draft.id,
    );
    const pace = readOwnerPace(db, { now: nowIso });
    assert.equal(pace.status, "ready");
    assert.equal(pace.currentOrders, 1);
    assert.equal(pace.sampleSize, 3);
    assert.deepEqual(pace.sampleDates, dates.slice(1));
    assert.ok((pace.comparisonOrders ?? 0) > 0);
    assert.match(pace.explanation, /excluye borradores y cancelados/i);
  } finally {
    repo.close();
    for (const suffix of ["", "-shm", "-wal"]) {
      try {
        rmSync(path + suffix);
      } catch {
        /* absent journal */
      }
    }
  }
});
