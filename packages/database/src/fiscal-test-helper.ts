import { type TestContext } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import type {
  FiscalReviewInput,
  FiscalScenario,
  FiscalSimulationRequest,
} from "@gastronomy/contracts";
import { configuredTestRepository } from "./configured-test-repository";
import { SqliteGastronomyRepository } from "./sqlite-repository";

export const profile = {
  enabled: true,
  taxpayerName: "Simulador QA",
  taxId: "30123456781",
  issuerTaxCondition: "RESPONSABLE_INSCRIPTO",
  pointOfSaleNumber: 7,
} as const;
type Send = Extract<FiscalSimulationRequest, { action: "SUBMIT" }>;
export function fixture(t: TestContext, file = false) {
  const path = file
    ? join(tmpdir(), "gastronomy-fiscal-sim-" + randomUUID() + ".sqlite")
    : ":memory:";
  const connections = new Set<SqliteGastronomyRepository>();
  function connect() {
    const r = configuredTestRepository(path, { seedStarterCatalog: true });
    connections.add(r);
    return r;
  }
  t.after(() => {
    for (const r of connections) r.close();
    if (file)
      for (const suffix of ["", "-wal", "-shm"])
        rmSync(path + suffix, { force: true });
  });
  const repo = connect();
  repo.saveFiscalProfile(profile);
  repo.openCashSession({ openingAmountMinor: 0 });
  repo.saveFiscalVatRules([
    {
      kind: "PRODUCT",
      id: "starter-muzza-grande",
      code: "IVA_21",
      previous: null,
    },
  ]);
  function sale(productId = "starter-muzza-grande"): FiscalReviewInput {
    const { id: orderId } = repo.createOrder({
      type: "TAKEAWAY",
      customerName: "Pedido QA",
      customerPhone: "0000000000",
    });
    repo.addOrderItem({ orderId, productId });
    const { totalMinor } = repo.confirmOrder({ orderId });
    const order = repo.payOrder({
      orderId,
      payments: [{ methodCode: "CASH", amountMinor: totalMinor }],
    });
    return { orderId, version: order.version!, receiver: "CONSUMIDOR_FINAL" };
  }
  function send(
    input: FiscalReviewInput,
    scenario: FiscalScenario,
    retryOf?: string,
  ): Send {
    const review = repo.reviewFiscalOrder(input);
    assert.ok(review.previewKey);
    return {
      action: "SUBMIT",
      input,
      scenario,
      previewKey: review.previewKey,
      retryOf,
    };
  }
  function run(request: FiscalSimulationRequest) {
    return repo.fiscalSimulation(request)[0]!;
  }
  const count = () =>
    ["fiscal_sim_attempts", "fiscal_sim_responses"].map((table) =>
      repo.db
        .prepare("SELECT COUNT(*) FROM " + table)
        .pluck()
        .get(),
    );
  return {
    repo,
    connect,
    close() {
      repo.close();
      connections.delete(repo);
    },
    path,
    sale,
    send,
    run,
    count,
  };
}
