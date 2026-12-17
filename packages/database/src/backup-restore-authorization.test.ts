import assert from "node:assert/strict";
import test from "node:test";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { randomUUID } from "node:crypto";
import { SqliteGastronomyRepository } from "./sqlite-repository";
import { configuredTestRepository } from "./configured-test-repository";

function withRepository(run: (repo: SqliteGastronomyRepository) => void) {
  const path = join(tmpdir(), `restore-auth-${randomUUID()}.sqlite`);
  const repo = new SqliteGastronomyRepository(path, { adminPin: "2468", seedStarterCatalog: true });
  try { run(repo); } finally {
    repo.close();
    for (const suffix of ["", "-wal", "-shm"]) rmSync(`${path}${suffix}`, { force: true });
  }
}

test("restore authorization requires a confirmed active ADMIN and closed cash", () => {
  withRepository((repo) => {
    assert.throws(() => repo.authorizeBackupRestore("2468"), /ADMIN sin PIN activo/i);
    repo.db.prepare("UPDATE users SET must_change_pin=0 WHERE id='user-admin'").run();
    repo.db.prepare("UPDATE users SET active=0 WHERE id='user-admin'").run();
    assert.throws(() => repo.authorizeBackupRestore("2468"), /administrador activo/i);
    repo.db.prepare("UPDATE users SET active=1 WHERE id='user-admin'").run();
    assert.equal(repo.authorizeBackupRestore("2468"), true);
    assert.throws(() => repo.authorizeBackupRestore("0000"), /PIN incorrecto/i);
    assert.throws(() => repo.authorizeBackupRestore("123"), /PIN de un ADMIN/i);
    repo.openCashSession({ openingAmountMinor: 0 });
    assert.throws(() => repo.authorizeBackupRestore("2468"), /Cerrá la caja/i);
  });
});

test("restore authorization accepts an active confirmed ADMIN regardless of settings.manage", () => {
  withRepository((repo) => {
    repo.db.prepare("UPDATE users SET must_change_pin=0 WHERE id='user-admin'").run();
    repo.db.prepare("DELETE FROM role_permissions WHERE role_id='role-admin' AND permission_code='settings.manage'").run();
    assert.equal(repo.authorizeBackupRestore("2468"), true);
  });
});

test("restoring a shared terminal revokes both mobile roles without unlocking it", async () => {
  const path = join(tmpdir(), `restore-locked-${randomUUID()}.sqlite`);
  let repo = configuredTestRepository(path, { adminPin: "2468" });
  try {
    repo.openCashSession({ openingAmountMinor: 0 });
    function pair(roleCode: "CASHIER" | "WAITER", pin: string) {
      const { id } = repo.createUser({
        fullName: roleCode, roleCode, pin, authorizerPin: "2468",
      });
      const { challengeId } = repo.createWaiterChallenge(id, roleCode);
      return repo.pairWaiterSession({ challengeId, pin }).sessionToken;
    }
    const waiter = pair("WAITER", "1357");
    const cashier = pair("CASHIER", "3651");
    repo.lockOperator();
    repo.close();

    // An ordinary restart during a shift is not a restore.
    repo = new SqliteGastronomyRepository(path);
    assert.equal(repo.getOperatorSession().locked, true);
    assert.throws(() => repo.resetWaiterAccess(), /bloqueado/i);
    await repo.switchOperator({ userId: "user-admin", pin: "2468" });
    assert.equal(repo.listWaiterDevices().length, 1);
    assert.equal(repo.listWaiterDevices("CASHIER").length, 1);
    repo.close();

    repo = new SqliteGastronomyRepository(path, { restoringBackup: true });
    assert.equal(repo.getOperatorSession().locked, true);
    assert.throws(() => repo.currentUser(), /bloqueado/i);
    assert.throws(() => repo.resetWaiterAccess(), /bloqueado/i);
    await repo.switchOperator({ userId: "user-admin", pin: "2468" });
    assert.deepEqual(repo.listWaiterDevices(), []);
    assert.deepEqual(repo.listWaiterDevices("CASHIER"), []);
    assert.throws(() => repo.getWaiterSessionState(waiter));
    assert.throws(() => repo.requireCashierSession(cashier));
  } finally {
    if (repo.db.open) repo.close();
    for (const suffix of ["", "-wal", "-shm"]) rmSync(path + suffix, { force: true });
  }
});
