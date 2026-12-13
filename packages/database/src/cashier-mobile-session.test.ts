import { configuredTestRepository } from "./configured-test-repository";
import assert from "node:assert/strict";
import test from "node:test";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { randomUUID } from "node:crypto";

test("cashier mobile challenge creates an isolated role- and shift-bound session", () => {
  const path = join(tmpdir(), `cashier-mobile-${randomUUID()}.sqlite`);
  const repo = configuredTestRepository(path, {
    adminPin: "2468",
    seedStarterCatalog: true,
  });
  try {
    repo.openCashSession({ openingAmountMinor: 0 });
    const cashier = repo.createUser({
      fullName: "Caja móvil",
      roleCode: "CASHIER",
      pin: "1357",
      authorizerPin: "2468",
    });
    const challenge = repo.createWaiterChallenge(cashier.id, "CASHIER");
    assert.equal(
      (
        repo.db.prepare("SELECT mode FROM waiter_challenges").get() as {
          mode: string;
        }
      ).mode,
      "CASHIER",
    );
    const paired = repo.pairWaiterSession({
      challengeId: challenge.challengeId,
      pin: "1357",
    });
    const identity = repo.requireCashierSession(paired.sessionToken);
    assert.deepEqual(identity, {
      userId: cashier.id,
      name: "Caja móvil",
      cashSessionId: paired.cashSessionId,
      sessionId: identity.sessionId,
    });
    assert.notEqual(
      identity.sessionId,
      paired.sessionToken,
      "sessionId exposes only the token hash",
    );
    assert.throws(
      () => repo.getWaiterSessionState(paired.sessionToken),
      /Sesión de mozo inválida|sesión de mozo venció/i,
    );
    assert.throws(
      () => repo.requireCashierSession("not-a-token"),
      /sesión de caja venció o fue revocada/i,
    );
    assert.equal(repo.listWaiterDevices("WAITER").length, 0);
    assert.equal(repo.listWaiterDevices("CASHIER").length, 1);
    repo.revokeWaiterDevice(identity.sessionId);
    assert.throws(
      () => repo.requireCashierSession(paired.sessionToken),
      /venció o fue revocada/,
    );
  } finally {
    repo.close();
    for (const suffix of ["", "-wal", "-shm"])
      rmSync(`${path}${suffix}`, { force: true });
  }
});
