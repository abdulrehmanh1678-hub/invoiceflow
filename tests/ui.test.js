import { JSDOM } from 'jsdom';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';

// End-to-end check of the real UI in a simulated browser (jsdom).
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(join(root, 'index.html'), 'utf8').replace(/<script[^>]*><\/script>/g, '');
const dom = new JSDOM(html, { url: 'https://example.test/', pretendToBeVisual: true });
const w = dom.window;
w.matchMedia = () => ({ matches: false, addEventListener() {} });
w.scrollTo = () => {};
w.print = () => { w.__printed = (w.__printed || 0) + 1; };
w.confirm = () => true;
w.URL.createObjectURL = () => 'blob:x'; w.URL.revokeObjectURL = () => {};
for (const k of ['window', 'document', 'location', 'history', 'localStorage', 'Node', 'HTMLElement', 'Blob', 'FileReader', 'Event', 'URL']) {
  Object.defineProperty(globalThis, k, { value: k === 'window' ? w : w[k], configurable: true, writable: true });
}
const errors = [];
w.addEventListener('error', (e) => errors.push(e.message));
const tick = () => new Promise((r) => setTimeout(r, 20));
const $ = (s) => w.document.querySelector(s);
const $$ = (s) => [...w.document.querySelectorAll(s)];
const go = async (hash) => { w.location.hash = hash; await tick(); };
const type = (el, v) => { el.value = v; el.dispatchEvent(new w.Event('input', { bubbles: true })); };
const btn = (text) => $$('button').find((b) => b.textContent.trim() === text);

test('user can create, save, print and manage invoices', async () => {
  await import(pathToFileURL(join(root, 'js', 'app.js')).href);
  await tick();
  assert.match($('#view').textContent, /Create professional invoices/, 'empty state');

  // Load sample data
  btn('Load sample data').click(); await tick();
  assert.equal($$('tbody tr').length, 3, 'three sample invoices');
  assert.match($('.stats').textContent, /GBP/);
  assert.match($('.stats').textContent, /Overdue/);

  // Search filter
  const search = $('input[type=search]'); type(search, 'acme'); await tick();
  assert.equal($$('tbody tr').length, 1, 'search filters');
  type(search, ''); await tick();

  // New invoice
  await go('#/new');
  assert.equal($('h1').textContent, 'New invoice');
  const number = $$('input').find((i) => i.value === 'INV-0004');
  assert.ok(number, 'auto number INV-0004');
  type($('input[placeholder="Client or company name"]'), 'Test <b>Client</b>');
  const line = $$('.items tbody tr')[0].querySelectorAll('input');
  type(line[0], 'Logo design'); type(line[1], '2'); type(line[2], '150'); type(line[3], '10');
  btn('+ Add line').click(); await tick();
  const line2 = $$('.items tbody tr')[1].querySelectorAll('input');
  type(line2[0], 'Revisions'); type(line2[1], '1.5'); type(line2[2], '40');
  type($('#disc'), '10');
  await tick();
  const paper = $('.paper').textContent;
  assert.match(paper, /Test <b>Client<\/b>/, 'client name rendered as text, not HTML');
  assert.equal($('.paper b'), null, 'no injected element');
  // subtotal 300+60=360, discount 36, tax 10% on 270 = 27, total 351
  assert.match(paper, /\$360\.00/); assert.match(paper, /\$351\.00/);
  assert.match(paper, /Tax 10% on \$270\.00/);

  // Save
  $('form.editor-form').dispatchEvent(new w.Event('submit', { cancelable: true })); await tick();
  assert.match(w.location.hash, /^#\/invoice\/inv_/, 'url updated after save');
  const saved = JSON.parse(w.localStorage.getItem('invoiceflow:v1'));
  assert.equal(saved.invoices.length, 4);
  assert.equal(saved.clients.length, 3, 'client saved');

  // Print
  btn('Print / PDF').click(); await tick();
  assert.equal(w.__printed, 1);

  // Duplicate number rejected
  await go('#/new');
  type($$('input').find((i) => i.value === 'INV-0005'), 'INV-0001');
  $('form.editor-form').dispatchEvent(new w.Event('submit', { cancelable: true })); await tick();
  assert.match($('#toast').textContent, /already used/);

  // Duplicate invoice
  await go('#/invoices');
  $$('a').find((a) => a.textContent === 'Duplicate').click(); await tick();
  assert.equal($('h1').textContent, 'New invoice');

  // Mark paid
  const id = saved.invoices.find((i) => i.number === 'INV-0004').id;
  await go(`#/invoice/${id}`);
  btn('Mark paid').click(); await tick();
  assert.equal($('.paper-title .stamp').textContent, 'PAID');
  assert.match($('.paper-foot').textContent, /Paid in full$/, 'nothing is due on a paid invoice');

  // Clients page
  await go('#/clients');
  assert.match($('#view').textContent, /Clients \(3\)/);
  assert.match($('#view').textContent, /outstanding/);

  // Settings page and export
  await go('#/settings');
  btn('Save settings').click(); await tick();
  assert.match($('#toast').textContent, /Settings saved/);

  // Unknown route
  await go('#/nope');
  await tick();
  assert.equal(w.location.hash, '#/invoices');

  assert.deepEqual(errors, []);
});
