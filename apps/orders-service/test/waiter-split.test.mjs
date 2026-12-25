import { test } from 'node:test';
import assert from 'node:assert/strict';
import { waiterSplitScript, waiterSplitHtml } from '../src/waiter-split.ts';
import { waiterHtml } from '../src/waiter-page.ts';

function helper(name) {
  const match = waiterSplitScript.match(new RegExp('function ' + name + '\\(([^)]*)\\) \\{([\\s\\S]*?)\\n        \\}'));
  assert.ok(match, name);
  return new Function(...match[1].split(',').map(s => s.trim()), match[2]);
}
test('free amounts accept cents and reject malformed or unsafe input', () => {
  const minor = helper('splitMinor');
  assert.equal(minor('12,34'), 1234);
  assert.equal(minor('12.3'), 1230);
  for (const v of ['0', '-1', '1,234', '1e3', 'Infinity', '999999999999999999999']) assert.equal(minor(v), null);
});
test('quarter pricing respects refunded quarters and remaining cents', () => {
  const amount = helper('splitItemAmount');
  const item = {totalMinor:1001,totalQuarters:4,paidQuarters:1,paidItemsMinor:250};
  assert.equal(amount(item, 1), 250);
  assert.equal(amount(item, 3), 751);
  assert.equal(amount(item, 4), null);
  assert.equal(amount({...item, paidQuarters:4}, 1), null);
  assert.equal(amount({...item, paidItemsMinor:1002}, 1), null);
});
test('equal parts round upward and enforce bounds', () => {
  const equal = helper('splitEqualAmount');
  assert.equal(equal(1001, 2), 501);
  assert.equal(equal(1001, 3), 334);
  for (const parts of [1, 100, 2.5, NaN]) assert.equal(equal(1001, parts), null);
});
test('split UI is integrated and browser script parses', () => {
  assert.match(waiterHtml, /id="openSplit"/);
  assert.match(waiterSplitHtml, /id="splitDialog"/);
  assert.match(waiterSplitScript, /requestId:newRequestId\(\)/);
  assert.match(waiterSplitScript, /rpc\('waiter.tablePayment', payload, payload.requestId\)/);
  const script = waiterHtml.match(/<script>([\s\S]*?)<\/script>/)?.[1];
  assert.ok(script);
  assert.doesNotThrow(() => new Function(script));
});
