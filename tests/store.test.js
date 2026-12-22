import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MemoryStorage, migrate, Store, STORAGE_KEY } from '../js/store.js';

test('starts empty and persists between loads', () => {
  const storage = new MemoryStorage();
  const a = new Store(storage);
  assert.equal(a.invoices.length, 0);
  a.updateBusiness({ name: 'Studio' });
  const { record } = a.upsertInvoice({ number: 'INV-0001', items: [], issueDate: '2026-01-01' });
  assert.match(record.id, /^inv_/);
  const b = new Store(storage);
  assert.equal(b.business.name, 'Studio');
  assert.equal(b.getInvoice(record.id).number, 'INV-0001');
});

test('survives corrupt storage', () => {
  const storage = new MemoryStorage();
  storage.setItem(STORAGE_KEY, '{not json');
  const s = new Store(storage);
  assert.deepEqual(s.invoices, []);
  assert.equal(s.business.defaultCurrency, 'USD');
});

test('migrate fills defaults and drops broken records', () => {
  const m = migrate({ business: { name: 'X' }, clients: [null, { id: 'c1' }], invoices: [{ id: 'i1' }, {}] });
  assert.equal(m.business.name, 'X');
  assert.equal(m.business.numberPrefix, 'INV-');
  assert.equal(m.clients.length, 1);
  assert.deepEqual(m.invoices[0].items, []);
  assert.equal(m.invoices.length, 1);
});

test('clients are sorted and can be updated and deleted', () => {
  const s = new Store(new MemoryStorage());
  const z = s.upsertClient({ name: 'Zeta' });
  s.upsertClient({ name: 'Alpha' });
  assert.deepEqual(s.clients.map((c) => c.name), ['Alpha', 'Zeta']);
  s.upsertClient({ ...z, name: 'Beta' });
  assert.deepEqual(s.clients.map((c) => c.name), ['Alpha', 'Beta']);
  s.deleteClient(z.id);
  assert.equal(s.clients.length, 1);
});

test('invoices sort newest first and numbers must be unique', () => {
  const s = new Store(new MemoryStorage());
  const { record: first } = s.upsertInvoice({ number: 'INV-0001', issueDate: '2026-01-01' });
  s.upsertInvoice({ number: 'INV-0002', issueDate: '2026-02-01' });
  assert.deepEqual(s.invoices.map((i) => i.number), ['INV-0002', 'INV-0001']);
  assert.equal(s.isNumberTaken('inv-0002 '), true);
  assert.equal(s.isNumberTaken('INV-0001', first.id), false);
  s.deleteInvoice(first.id);
  assert.equal(s.invoices.length, 1);
});

test('reports a failed save when storage is full', () => {
  const full = { getItem: () => null, setItem: () => { throw new Error('QuotaExceededError'); } };
  const s = new Store(full);
  assert.equal(s.updateBusiness({ logo: 'data:...' }), false);
  assert.equal(s.upsertInvoice({ number: '1' }).ok, false);
});

test('export and import round-trip, merge and replace', () => {
  const a = new Store(new MemoryStorage());
  a.updateBusiness({ name: 'Me' });
  a.upsertClient({ id: 'c1', name: 'One' });
  a.upsertInvoice({ id: 'i1', number: 'INV-0001' });
  const backup = a.exportJSON();

  const b = new Store(new MemoryStorage());
  b.upsertInvoice({ id: 'i2', number: 'INV-0100' });
  assert.deepEqual(b.importJSON(backup, 'merge'), { clients: 1, invoices: 1 });
  assert.equal(b.invoices.length, 2);
  assert.equal(b.business.name, 'Me');

  const c = new Store(new MemoryStorage());
  c.upsertInvoice({ id: 'i3', number: 'X' });
  c.importJSON(backup, 'replace');
  assert.deepEqual(c.invoices.map((i) => i.id), ['i1']);
});

test('import rejects files that are not backups', () => {
  const s = new Store(new MemoryStorage());
  assert.throws(() => s.importJSON('nope'), /not valid JSON/);
  assert.throws(() => s.importJSON('{"invoices":[]}'), /not an InvoiceFlow backup/);
});
