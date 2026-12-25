import { test } from 'node:test';
import assert from 'node:assert/strict';
import { waiterHtml } from '../src/waiter-page.ts';
import { waiterRedesignCss } from '../src/waiter-redesign-style.ts';

function helper(name) {
  const match = waiterHtml.match(new RegExp('function ' + name + '\\(([^)]*)\\) \\{([\\s\\S]*?)\\n        \\}'));
  assert.ok(match, name);
  return new Function(...match[1].split(',').map(s => s.trim()), match[2]);
}
const enabled = helper('collectionEnabled');
const state = helper('tableCollectionState');
const age = helper('collectionAge');

test('legacy POS is not interpreted as having no outstanding balances', () => {
  assert.equal(enabled({ tables: [{openOrderId:'order'}] }), false);
  assert.equal(state({openOrderId:'order'}, false), 'UNKNOWN');
  assert.equal(enabled({collectionTracking:true, tables:[]}), true);
  assert.equal(enabled({tables:[{collection:{state:'DUE'}}]}), true);
});
test('collection takes precedence over open order and distinguishes partial and paid', () => {
  assert.equal(state({}, true), 'FREE');
  assert.equal(state({openOrderId:'a'}, true), 'OCCUPIED');
  for (const key of ['DUE','PARTIAL','PAID']) {
    assert.equal(state({openOrderId:'a', collection:{state:key}}, true), key);
  }
});
test('elapsed clock uses printing time and flags ten minutes without assuming invalid dates', () => {
  const start = '2026-12-24T12:00:00Z', ms = Date.parse(start);
  assert.deepEqual(age(start, ms + 599000), {minutes:9,late:false});
  assert.deepEqual(age(start, ms + 600000), {minutes:10,late:true});
  assert.deepEqual(age(start, ms - 1000), {minutes:0,late:false});
  assert.equal(age(null, ms), null);
  assert.equal(age('invalid', ms), null);
});
test('collection controls, refresh guard and state colors are present', () => {
  assert.match(waiterHtml, /data-filter="due"/);
  assert.match(waiterHtml, /Actualizar cuenta/);
  assert.match(waiterHtml, /function refreshTableCollections/);
  assert.match(waiterHtml, /draft\.tableId \|\| busy \|\| pending\(\)/);
  for (const key of ['FREE','OCCUPIED','DUE','PARTIAL','PAID'])
    assert.ok(waiterRedesignCss.includes('data-collection-state="' + key + '"'));
});
