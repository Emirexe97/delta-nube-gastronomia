import { configuredTestRepository } from "./configured-test-repository";
import assert from "node:assert/strict";
import test from "node:test";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { randomUUID } from "node:crypto";

test("heartbeat is shift-bound, bounded and retains the last incident after recovery", () => {
  const path = join(tmpdir(), `waiter-heartbeat-${randomUUID()}.sqlite`);
  const repo = configuredTestRepository(path, { adminPin: "2468", seedStarterCatalog: true });
  try {
    const cash = repo.openCashSession({ openingAmountMinor: 0 });
    const waiter = repo.createUser({ fullName: "Moza Uno", roleCode: "WAITER", pin: "1357", authorizerPin: "2468" });
    const token = repo.pairWaiterSession({ challengeId: repo.createWaiterChallenge(waiter.id).challengeId, pin: "1357" }).sessionToken;
    const changes = () => (repo.db.prepare("SELECT total_changes() AS n").get() as {n: number}).n;
    const before = changes();
    assert.equal(repo.getWaiterTableState(token).waiterHeartbeat, true);
    const at = new Date(Date.now() - 10000).toISOString();
    const response = repo.recordWaiterHeartbeat(token, { pendingCount: 2, lastIssue: "network", lastIssueAt: at });
    assert.equal(response.cashSessionId, cash.id);
    assert.equal(response.waiterId, waiter.id);
    assert.equal(changes(), before);
    repo.recordWaiterHeartbeat(token, { pendingCount: 0 });
    const contact = repo.listWaiterDevices()[0]!.contact!;
    assert.equal(contact.pendingCount, 0);
    assert.equal(contact.lastIssue, "network");
    assert.equal(contact.lastIssueAt, at);
    assert.throws(() => repo.recordWaiterHeartbeat(token, { pendingCount: -1 }));
    assert.throws(() => repo.recordWaiterHeartbeat(token, { pendingCount: 10001 }));
    assert.throws(() => repo.recordWaiterHeartbeat(token, { pendingCount: 1, lastIssue: "private text" }));
    assert.throws(() => repo.recordWaiterHeartbeat(token, { pendingCount: 1, lastIssue: "network", lastIssueAt: "not-a-date" }));
    repo.revokeWaiterDevice(repo.listWaiterDevices()[0]!.id);
    assert.throws(() => repo.recordWaiterHeartbeat(token, { pendingCount: 0 }));
  } finally {
    repo.close();
    for (const suffix of ["", "-wal", "-shm"]) rmSync(path + suffix, { force: true });
  }
});
