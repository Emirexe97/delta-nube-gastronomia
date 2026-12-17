import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, readdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
// @ts-expect-error Node runs TS directly.
import { AutomaticBackups } from "./automatic-backups.ts";

async function fixture() {
  const root = await mkdtemp(join(tmpdir(), "gastronomy-auto-backup-"));
  const profile = join(root, "profile"); await mkdir(profile);
  const writes: string[] = [];
  const service = (clock: () => Date) => new AutomaticBackups(profile, async path => { writes.push(path); await writeFile(path, "SQLite snapshot"); }, clock);
  return { root, profile, writes, service };
}

test("defaults on, persists preferences outside the database, and clamps malformed stored values", async () => {
  const f = await fixture();
  try {
    const service = f.service(() => new Date("2026-12-12T12:00:00Z"));
    const defaults = await service.status();
    assert.deepEqual([defaults.daily, defaults.onClose, defaults.keep], [true, true, 10]);
    assert.equal(defaults.directory, join(f.profile, "automatic-backups"));
    const changed = await service.configure({ daily: false, onClose: true, keep: 17 });
    assert.equal(changed.keep, 17);
    assert.equal((await f.service(() => new Date()).status()).daily, false);
    await writeFile(join(f.profile, "automatic-backups.json"), JSON.stringify({ version: 1, daily: "yes", onClose: false, keep: 900, directory: "relative", lastFile: "bad" }));
    const recovered = await f.service(() => new Date()).status();
    assert.equal(recovered.daily, true); assert.equal(recovered.keep, 10);
    assert.equal(recovered.directory, join(f.profile, "automatic-backups")); assert.equal(recovered.lastFile, null);
  } finally { await rm(f.root, { recursive: true, force: true }); }
});

test("daily is idempotent by Argentina date, while failed daily attempts can retry that date", async () => {
  const f = await fixture();
  try {
    let current = new Date("2026-12-12T02:00:00Z");
    let fail = true;
    const svc = new AutomaticBackups(f.profile, async path => { if (fail) throw new Error("volume busy"); f.writes.push(path); await writeFile(path, "db"); }, () => current);
    let status = await svc.run("daily"); assert.match(status.lastError ?? "", /volume busy/);
    fail = false; status = await svc.run("daily"); assert.equal(status.lastError, null); assert.equal(f.writes.length, 1);
    await svc.run("daily"); assert.equal(f.writes.length, 1);
    current = new Date("2026-12-13T02:00:00Z"); await svc.run("daily"); assert.equal(f.writes.length, 2);
  } finally { await rm(f.root, { recursive: true, force: true }); }
});

test("changing destination never credits a previous folder's success or skips today's backup", async () => {
  const f = await fixture();
  try {
    const clock = () => new Date("2026-12-12T12:00:00Z");
    const svc = f.service(clock);
    const first = await svc.run("daily");
    assert.equal(first.defaultDirectory, true);
    const directory = join(f.root, "external");
    await mkdir(directory);
    const next = await svc.configure({ ...first, directory });
    assert.equal(next.defaultDirectory, false);
    assert.deepEqual([next.lastFile, next.lastSuccessAt, next.lastTrigger, next.lastError], [null, null, null, null]);
    const daily = await f.service(clock).run("daily");
    assert.equal(daily.lastTrigger, "daily");
    assert.equal(daily.lastFile, f.writes[1]);
    assert.equal(await readFile(first.lastFile!, "utf8"), "SQLite snapshot");
    await svc.configure({ ...daily, keep: 4 });
    assert.equal((await svc.run("daily")).lastFile, daily.lastFile);
    assert.equal(f.writes.length, 2);

    const path = join(f.profile, "automatic-backups.json");
    const legacy = JSON.parse(await readFile(path, "utf8"));
    await writeFile(path, JSON.stringify({ ...legacy, directory: first.directory, lastError: "unidad desconectada" }));
    const previous = await svc.status();
    assert.equal(previous.lastSuccessAt, null);
    assert.equal(previous.lastError, "unidad desconectada");
    assert.equal((await svc.run("daily")).lastFile, f.writes[2]);
    assert.equal(f.writes.length, 3);
  } finally { await rm(f.root, { recursive: true, force: true }); }
});

test("close trigger deduplicates session IDs; manual always runs and never overwrites", async () => {
  const f = await fixture();
  try {
    const svc = f.service(() => new Date("2026-12-12T12:00:00Z"));
    const first = await svc.run("close", "shift-1"); await svc.run("close", "shift-1"); await svc.run("manual");
    assert.equal(f.writes.length, 2); assert.notEqual(f.writes[0], f.writes[1]);
    assert.equal(first.lastTrigger, "close");
  } finally { await rm(f.root, { recursive: true, force: true }); }
});

test("parallel triggers serialize, disabled triggers stay off and close receipts survive a restart", async () => {
  const f = await fixture();
  try {
    const clock = () => new Date("2026-12-12T12:00:00Z");
    const svc = f.service(clock);
    await Promise.all([svc.run("close", "turno-1"), svc.run("daily"), svc.run("close", "turno-1"), svc.run("daily")]);
    const next = f.service(clock);
    await next.run("close", "turno-1");
    await next.run("daily");
    assert.equal(f.writes.length, 2);
    await next.configure({ daily: false, onClose: false, keep: 2 });
    const tomorrow = f.service(() => new Date("2026-12-13T12:00:00Z"));
    await tomorrow.run("daily");
    await tomorrow.run("close", "turno-2");
    assert.equal(f.writes.length, 2);
    const result = await tomorrow.run("manual");
    assert.equal(result.lastFile, f.writes[2]);
    assert.equal(await readFile(result.lastFile!, "utf8"), "SQLite snapshot");
  } finally { await rm(f.root, { recursive: true, force: true }); }
});

test("a directory junction is rejected before following it to another destination", async () => {
  const f = await fixture();
  try {
    const link = join(f.root, "redirected");
    await symlink(f.profile, link, process.platform === "win32" ? "junction" : "dir");
    const svc = f.service(() => new Date());
    await svc.configure({ daily: true, onClose: true, keep: 10, directory: link });
    assert.ok((await svc.run("daily")).lastError);
    assert.equal(f.writes.length, 0);
  } finally { await rm(f.root, { recursive: true, force: true }); }
});

test("selected missing destination fails without creating it or falling back; rotation only removes own regular files", async () => {
  const f = await fixture();
  try {
    const svc = f.service(() => new Date("2026-12-12T12:00:00Z"));
    const missing = join(f.root, "removable-not-mounted");
    await svc.configure({ daily: true, onClose: true, keep: 2, directory: missing });
    const failed = await svc.run("manual"); assert.ok(failed.lastError); assert.equal(f.writes.length, 0);
    await assert.rejects(readFile(missing));
    await mkdir(missing);
    await svc.run("manual"); await svc.run("manual"); await svc.run("manual");
    const files = await readdir(missing); assert.equal(files.filter(x => x.endsWith(".sqlite")).length, 2);
    await writeFile(join(missing, "gastronomy-backup-other-installation-keep.sqlite"), "foreign");
    await writeFile(join(missing, "notes.sqlite"), "foreign");
    await svc.run("manual");
    assert.equal((await readFile(join(missing, "gastronomy-backup-other-installation-keep.sqlite"), "utf8")), "foreign");
    assert.equal((await readFile(join(missing, "notes.sqlite"), "utf8")), "foreign");
  } finally { await rm(f.root, { recursive: true, force: true }); }
});

test("a symlink named like an owned backup is never traversed or removed", async t => {
  const f = await fixture();
  try {
    const svc = f.service(() => new Date("2026-12-12T12:00:00Z"));
    const status = await svc.run("manual");
    const config = JSON.parse(await readFile(join(f.profile, "automatic-backups.json"), "utf8"));
    const target = join(f.root, "precious.sqlite"); await writeFile(target, "keep");
    const link = join(status.directory, `gastronomy-backup-${config.installationId}-20261212T120000Z-00000000-0000-4000-8000-000000000000.sqlite`);
    try { await symlink(target, link); }
    catch (error) { if ((error as NodeJS.ErrnoException).code === "EPERM") { t.skip("Windows symlink privilege unavailable"); return; } throw error; }
    await svc.configure({ daily: true, onClose: true, keep: 2 });
    await svc.run("manual"); await svc.run("manual"); await svc.run("manual");
    assert.equal(await readFile(target, "utf8"), "keep");
    assert.equal(await readFile(link, "utf8"), "keep");
  } finally { await rm(f.root, { recursive: true, force: true }); }
});
