import { test } from "node:test";
import assert from "node:assert/strict";
import { cashierHtml } from "../dist/cashier-page.js";
import vm from "node:vm";

test("cashier page exports a Spanish mobile-first screen and consumes QR data only from fragment", () => {
  assert.match(cashierHtml, /lang="es"/);
  assert.match(cashierHtml, /name="viewport"/);
  assert.match(cashierHtml, /Modo cajero/);
  assert.match(cashierHtml, /URLSearchParams/);
  assert.match(cashierHtml, /history\.replaceState/);
  assert.doesNotMatch(cashierHtml, /location\.search/);
  assert.match(cashierHtml, /inputmode="numeric"/);
});

test("cashier workflow exposes shared inbox ownership, multi-order intake and safe command revisions", () => {
  for (const token of [
    "cashier.getState",
    "cashier.getMenu",
    "cashier.getCustomers",
    "cashier.command",
    "CREATE",
    "REPEAT",
    "DETAILS",
    "ADD",
    "CONFIRM",
    "DISCARD",
    "CLAIM",
    "RELEASE",
  ])
    assert.ok(cashierHtml.includes(token), `missing ${token}`);
  assert.match(cashierHtml, /intake\.mine/);
  assert.match(cashierHtml, /intake\.revision/);
  assert.match(cashierHtml, /requestId:\s*id/);
  assert.match(cashierHtml, /type="datetime-local"/);
  assert.match(cashierHtml, /Confirmar pedido/);
});

test("embedded cashier JavaScript parses independently", () => {
  const script = cashierHtml.match(/<script>([\s\S]*?)<\/script>/)?.[1];
  assert.ok(script);
  assert.doesNotThrow(() => new vm.Script(script));
});
