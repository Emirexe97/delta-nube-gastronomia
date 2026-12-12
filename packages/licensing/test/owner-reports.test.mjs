import assert from "node:assert/strict";
import test from "node:test";
import { licenseAllowsMethod } from "../dist/index.js";

test("los indicadores de dueño son de lectura; con licencia vencida no se modifican comensales", () => {
  for (const read of ["getOwnerExceptions", "getOwnerPace", "getDiningPerformance"])
    assert.equal(licenseAllowsMethod(read, false), true);
  assert.equal(licenseAllowsMethod("setDiningGuests", false), false);
  assert.equal(licenseAllowsMethod("setDiningGuests", true), true);
});
