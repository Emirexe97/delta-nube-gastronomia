import assert from "node:assert/strict";
import test from "node:test";
import { configuredTestRepository } from "./configured-test-repository";

test("new profiles detect paper while legacy JSON keeps its separate manual sizes", () => {
  const repo = configuredTestRepository(":memory:", {});
  try {
    const settings = repo.getSettings();
    assert.equal(settings.printing.kitchen.autoPaper, true);
    assert.equal(settings.printing.bill.autoPaper, true);
    delete settings.printing.kitchen.autoPaper;
    delete settings.printing.bill.autoPaper;
    settings.printing.kitchen.paperWidth = "58mm";
    settings.printing.bill.paperWidth = "A5";
    repo.db.prepare("UPDATE settings SET value_json=? WHERE key='app'").run(JSON.stringify(settings));
    const updated = repo.getSettings();
    assert.equal(updated.printing.kitchen.autoPaper, false);
    assert.equal(updated.printing.bill.autoPaper, false);
    assert.equal(updated.printing.kitchen.paperWidth, "58mm");
    updated.printing.kitchen.autoPaper = true;
    repo.saveSettings(updated);
    assert.deepEqual(repo.getSettings().printing, updated.printing);
  } finally { repo.close(); }
});
