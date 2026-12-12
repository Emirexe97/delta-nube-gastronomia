import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
// @ts-expect-error Node 24 runs the TypeScript source directly.
import * as recovery from "./windows-update-recovery.ts";
// @ts-expect-error Node 24 runs the TypeScript source directly.
import { createUpdateInstallRequest } from "./update-install-request.ts";
// @ts-expect-error Node 24 runs the TypeScript source directly.
import { UpdateInstallGate } from "./update-install-gate.ts";

const { WindowsUpdateRecovery, updateSpaceReserve } = recovery;
const prefix = "gastronomy-before-update-";

test("startup failure offers an explicit retry or instructions without automatically restoring data", async (t) => {
  const { profile, service, path } = await fixture(t);
  const questions: string[] = [];
  assert.equal(
    await service.guideFailedStart(async () => {
      throw Error("Unexpected startup prompt");
    }),
    false,
  );
  await service.prepare("1.0.0", "1.0.1", source("prior"));
  const restart = new WindowsUpdateRecovery(profile);
  await restart.initialize("1.0.1");
  assert.equal(
    await restart.guideFailedStart(async (options) => {
      questions.push(options.detail ?? "");
      if (questions.length === 1) assert.equal(options.cancelId, 2);
      return { response: 1 };
    }),
    false,
  );
  assert.equal(questions.length, 2);
  assert.match(questions[1]!, /caja cerrada y PIN/);
  assert.equal(
    await restart.guideFailedStart(async () => ({ response: 2 })),
    false,
  );
  assert.equal(
    await restart.guideFailedStart(async () => ({ response: 0 })),
    true,
  );
  assert.equal(await readFile(path, "utf8"), "prior");
  assert.equal(restart.awaitingStartup, true);
});
async function fixture(t: TestContext) {
  const profile = await mkdtemp(join(tmpdir(), prefix));
  t.after(async () => {
    if (
      dirname(resolve(profile)) !== resolve(tmpdir()) ||
      !basename(profile).startsWith(prefix)
    )
      throw Error("Expected disposable profile");
    await rm(profile, { recursive: true, force: true, maxRetries: 3 });
  });
  const dir = join(profile, "update-recovery");
  return {
    profile,
    dir,
    path: join(dir, "antes-de-actualizar.sqlite"),
    service: new WindowsUpdateRecovery(profile),
  };
}

function source(bytes: string) {
  return {
    databaseBytes: BigInt(bytes.length),
    backupTo: (path: string) => writeFile(path, bytes),
    validate: async (path: string) => {
      assert.equal(await readFile(path, "utf8"), bytes);
    },
  };
}

test("ordinary starts do not create backups; repeated installs keep one validated file", async (t) => {
  const { service, profile, path, dir } = await fixture(t);
  await service.initialize("1.0.0");
  assert.deepEqual(await readdir(profile), []);
  for (let i = 1; i <= 5; i++) {
    await service.prepare("1.0.0", "1.0.1", source("turno " + i));
    const boot = new WindowsUpdateRecovery(profile);
    await boot.initialize("1.0.1");
    assert.equal(boot.awaitingStartup, true);
    assert.equal(boot.status.previousUpdateIncomplete, undefined);
    assert.ok(boot.status.preUpdateBackupAt);
    await boot.clearPending();
    assert.deepEqual(await readdir(dir), [basename(path)]);
    assert.equal(
      await readFile(await boot.restoreSource(), "utf8"),
      "turno " + i,
    );
  }
});

test("insufficient space before or during the copy, validation and partial writes preserve the prior snapshot", async (t) => {
  const { profile, service, path, dir } = await fixture(t);
  await service.prepare("1", "2", source("verified"));
  await service.clearPending();
  let calls = 0;
  let writes = 0;
  const old = source("new");
  const snapshot = {
    ...old,
    backupTo: async (file: string) => {
      writes++;
      await old.backupTo(file);
    },
  };
  for (const [space, expected] of [
    [0, 0],
    [1, 1],
  ] as const) {
    calls = 0;
    const low = new WindowsUpdateRecovery(profile, async () =>
      calls++ < space ? updateSpaceReserve + 100n : updateSpaceReserve - 1n,
    );
    await assert.rejects(low.prepare("1", "2", snapshot), /Liberá espacio/);
    assert.equal(writes, expected);
    assert.equal(await readFile(path, "utf8"), "verified");
  }
  for (const fail of ["backupTo", "validate"] as const) {
    const bad = {
      ...old,
      [fail]: async (file: string) => {
        await writeFile(file, "partial");
        throw Error("internal path");
      },
    };
    await assert.rejects(
      service.prepare("1", "2", bad),
      /No se pudo guardar la copia previa/,
    );
    assert.equal(await readFile(path, "utf8"), "verified");
    assert.deepEqual(await readdir(dir), [basename(path)]);
  }
});

test("interrupted writes are reclaimed on retry without deleting other files or rotating ordinary backups", async (t) => {
  const { dir, service, profile } = await fixture(t);
  const scratch = join(dir, ".gastronomy-backup-aB12de");
  const foreign = join(dir, ".gastronomy-backup-aB12dX");
  await mkdir(scratch, { recursive: true });
  await mkdir(foreign);
  await writeFile(join(scratch, "backup.sqlite"), "partial");
  await writeFile(join(foreign, "manual.sqlite"), "keep");
  await writeFile(join(profile, "automatic-backups.json"), "unchanged");
  await service.prepare("1", "2", source("fresh"));
  assert.equal((await readdir(dir)).includes(basename(scratch)), false);
  assert.equal(await readFile(join(foreign, "manual.sqlite"), "utf8"), "keep");
  assert.equal(
    await readFile(join(profile, "automatic-backups.json"), "utf8"),
    "unchanged",
  );
});

test("rejects redirected recovery directory and refuses to use a snapshot with external database sidecars", async (t) => {
  const { dir, profile, service } = await fixture(t);
  const dest = join(profile, "other");
  await mkdir(dest);
  await symlink(dest, dir, process.platform === "win32" ? "junction" : "dir");
  await service.initialize("1");
  assert.deepEqual(service.status, {});
  await assert.rejects(service.prepare("1", "2", source("test")), /No se pudo/);
  await assert.rejects(service.restoreSource(), /no está disponible/);
  assert.deepEqual(await readdir(dest), []);
  const other = await fixture(t);
  await other.service.prepare("1", "2", source("old"));
  await writeFile(other.path + "-wal", "pending");
  await assert.rejects(
    other.service.prepare("1", "2", source("new")),
    /No se pudo/,
  );
  assert.equal(await readFile(other.path, "utf8"), "old");
});

test("a launch that stays on the old version is reported for one session, without an automatic restore", async (t) => {
  const { profile, service, path } = await fixture(t);
  await service.prepare("1.0.0", "1.0.1", source("old"));
  const retry = new WindowsUpdateRecovery(profile);
  await retry.initialize("1.0.0");
  assert.equal(retry.status.previousUpdateIncomplete, true);
  await retry.clearPending();
  assert.equal(retry.awaitingStartup, false);
  const another = new WindowsUpdateRecovery(profile);
  await another.initialize("1.0.0");
  assert.equal(another.status.previousUpdateIncomplete, undefined);
  assert.equal(await readFile(path, "utf8"), "old");
});

test("failure or changed version after preflight never launches or blocks the next sale; installer failure disarms pending marker", async (t) => {
  const { service, profile } = await fixture(t);
  const gate = new UpdateInstallGate();
  let launches = 0;
  let mode = "space";
  let version = "2";
  const ready = () => ({
    state: "READY" as const,
    currentVersion: "1",
    availableVersion: version,
    progress: 100,
    message: "",
  });
  const install = createUpdateInstallRequest({
    updater: {
      getStatus: ready,
      install: async () => {
        launches++;
        return { ...ready(), state: "ERROR" };
      },
    },
    gate,
    readState: () => ({ permitted: true, cashOpen: false }),
    confirm: async () => true,
    prepareInstall: async (to) => {
      assert.throws(() => gate.enterOperation(), /actualización/);
      if (mode === "space") throw Error("espacio insuficiente");
      await service.prepare("1", to, source("test"));
      if (mode === "changed") version = "3";
    },
    onAborted: () => service.clearPending(),
  });
  await assert.rejects(install(), /espacio/);
  gate.enterOperation()();
  mode = "changed";
  await assert.rejects(install(), /ya no está lista/);
  assert.equal(launches, 0);
  gate.enterOperation()();
  mode = "installer";
  assert.equal((await install()).state, "ERROR");
  assert.equal(launches, 1);
  gate.enterOperation()();
  const restart = new WindowsUpdateRecovery(profile);
  await restart.initialize("1");
  assert.equal(restart.awaitingStartup, false);
  assert.ok(restart.status.preUpdateBackupAt);
});
