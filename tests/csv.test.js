import { test } from 'node:test';
import assert from 'node:assert/strict';
import { csvCell, invoicesToCSV } from '../js/csv.js';

test('csvCell quotes commas, quotes and newlines', () => {
  assert.equal(csvCell('plain'), 'plain');
  assert.equal(csvCell('a,b'), '"a,b"');
  assert.equal(csvCell('say "hi"'), '"say ""hi"""');
  assert.equal(csvCell('line1\nline2'), '"line1\nline2"');
  assert.equal(csvCell(null), '');
  assert.equal(csvCell(12), '12');
});

test('csvCell defuses spreadsheet formulas', () => {
  assert.equal(csvCell('=HYPERLINK("x")'), '"\'=HYPERLINK(""x"")"');
  assert.equal(csvCell('+1'), "'+1");
  assert.equal(csvCell('@cmd'), "'@cmd");
});

test('invoicesToCSV writes one row per invoice with totals', () => {
  const csv = invoicesToCSV([{
    number: 'INV-0001', clientId: 'c1', issueDate: '2026-01-01', dueDate: '2026-01-15', currency: 'JPY', status: 'sent',
    items: [{ quantity: '2', unitPrice: '1000', taxRate: '10' }], discount: { type: 'percent', value: '' }, shipping: '', amountPaid: '',
  }], { c1: { name: 'Tanaka, K.K.' } }, '2026-01-10');
  const [header, row] = csv.split('\r\n');
  assert.ok(header.startsWith('Number,Client,'));
  assert.equal(row, 'INV-0001,"Tanaka, K.K.",2026-01-01,2026-01-15,JPY,2000,0,200,0,2200,0,2200,sent');
});
