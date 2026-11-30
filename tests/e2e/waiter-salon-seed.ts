import { strict as assert } from "node:assert";
import { basename, dirname, join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { existsSync } from "node:fs";
import { configuredTestRepository } from "../../packages/database/src/configured-test-repository";

// Runs under Electron's Node ABI, before the POS opens this disposable profile.
const profile = resolve(process.argv[2] ?? ".");
assert.equal(dirname(profile), resolve(tmpdir()));
assert.match(basename(profile), /^gastronomy-waiter-salon-/);
const path = join(profile, "gastronomy.sqlite");
assert.equal(existsSync(path), false);
const pin = "748259";
const repo = configuredTestRepository(path, {
  seedStarterCatalog: true,
  adminPin: pin,
});
try {
  const waiter = repo.createUser({
    fullName: "Lucía Fernández",
    roleCode: "WAITER",
    pin: "629041",
    authorizerPin: pin,
  });
  repo.openCashSession({ openingAmountMinor: 0 });
  const { sessionToken } = repo.pairWaiterSession({
    challengeId: repo.createWaiterChallenge(waiter.id).challengeId,
    pin: "629041",
  });
  for (const number of [4, 7]) {
    const receipt = repo.submitWaiterBatch(sessionToken, {
      requestId: "salon-waiter-review-table-" + number,
      tableId: repo.ensureTable(number).id,
      submittedAt: new Date(Date.now() - 120_000).toISOString(),
      printMode: "NONE",
      lines: [
        {
          lineId: "pizza-" + number,
          productId: "starter-muzza-grande",
          quantity: 2,
          note: "Sin aceitunas",
        },
        {
          lineId: "empanada-" + number,
          productId: "starter-emp-carne",
          quantity: 1,
          note: "Bien dorada",
        },
      ],
    });
    assert.equal(receipt.status, "PENDING_REVIEW");
  }
  if (process.argv[3] === "closed")
    repo.closeCashSession({
      countedAmountMinor: 0,
      idempotencyKey: "qa-close-waiter",
      terminalId: "qa-terminal",
    });
} finally {
  repo.close();
}
