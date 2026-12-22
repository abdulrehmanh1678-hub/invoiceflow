import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  addDays, calculateInvoice, formatRate, invoiceStatus, lineAmount, nextInvoiceNumber, summarize,
} from '../js/calc.js';

const inv = (over = {}) => ({
  currency: 'USD',
  items: [],
  discount: { type: 'percent', value: '' },
  shipping: '',
  amountPaid: '',
  status: 'sent',
  issueDate: '2026-01-01',
  dueDate: '2026-01-31',
  ...over,
});

describe('lineAmount', () => {
  test('multiplies quantity by unit price and rounds once', () => {
    assert.equal(lineAmount({ quantity: '3', unitPrice: '19.99' }, 'USD'), 5997);
    assert.equal(lineAmount({ quantity: '1.5', unitPrice: '45' }, 'USD'), 6750);
    assert.equal(lineAmount({ quantity: '0.333', unitPrice: '10' }, 'USD'), 333);
    assert.equal(lineAmount({ quantity: '2.5', unitPrice: '0.01' }, 'USD'), 3); // 2.5 cents -> 3
  });
  test('treats bad input as zero', () => {
    assert.equal(lineAmount({ quantity: 'x', unitPrice: '10' }, 'USD'), 0);
    assert.equal(lineAmount({ quantity: '', unitPrice: '' }, 'USD'), 0);
  });
  test('works for zero-decimal currencies', () => {
    assert.equal(lineAmount({ quantity: '3', unitPrice: '1500' }, 'JPY'), 4500);
  });
});

describe('calculateInvoice', () => {
  test('empty invoice is all zeros', () => {
    const t = calculateInvoice(inv());
    assert.equal(t.subtotal, 0);
    assert.equal(t.total, 0);
    assert.deepEqual(t.taxes, []);
    assert.deepEqual(t.errors, []);
  });

  test('classic float trap: 0.1 + 0.2 is exactly 0.30', () => {
    const t = calculateInvoice(inv({ items: [{ quantity: '1', unitPrice: '0.1' }, { quantity: '1', unitPrice: '0.2' }] }));
    assert.equal(t.total, 30);
  });

  test('per-line tax grouped by rate', () => {
    const t = calculateInvoice(inv({
      items: [
        { quantity: '2', unitPrice: '100', taxRate: '20' },
        { quantity: '1', unitPrice: '50', taxRate: '5' },
        { quantity: '1', unitPrice: '30', taxRate: '20' },
      ],
    }));
    assert.equal(t.subtotal, 28000);
    assert.deepEqual(t.taxes, [
      { rate: '5', base: 5000, amount: 250 },
      { rate: '20', base: 23000, amount: 4600 },
    ]);
    assert.equal(t.taxTotal, 4850);
    assert.equal(t.total, 32850);
  });

  test('percent discount is applied before tax', () => {
    const t = calculateInvoice(inv({
      items: [{ quantity: '1', unitPrice: '1000', taxRate: '10' }],
      discount: { type: 'percent', value: '10' },
    }));
    assert.equal(t.discount, 10000);
    assert.equal(t.taxTotal, 9000); // 10% of 900
    assert.equal(t.total, 99000);
  });

  test('fixed discount is spread across lines in proportion', () => {
    const t = calculateInvoice(inv({
      items: [
        { quantity: '1', unitPrice: '300', taxRate: '20' },
        { quantity: '1', unitPrice: '100', taxRate: '0' },
      ],
      discount: { type: 'fixed', value: '40' },
    }));
    assert.equal(t.discount, 4000);
    assert.deepEqual(t.lines.map((l) => l.discount), [3000, 1000]);
    assert.equal(t.taxTotal, 5400); // 20% of 270
    assert.equal(t.total, 30000 + 10000 - 4000 + 5400);
  });

  test('line discounts always add up to the invoice discount', () => {
    const t = calculateInvoice(inv({
      items: [{ quantity: '1', unitPrice: '10' }, { quantity: '1', unitPrice: '10' }, { quantity: '1', unitPrice: '10' }],
      discount: { type: 'fixed', value: '10' },
    }));
    assert.equal(t.lines.reduce((a, l) => a + l.discount, 0), 1000);
    assert.equal(t.total, 2000);
  });

  test('discount can never exceed the subtotal or go negative', () => {
    const big = calculateInvoice(inv({ items: [{ quantity: '1', unitPrice: '50' }], discount: { type: 'fixed', value: '80' } }));
    assert.equal(big.discount, 5000);
    assert.equal(big.total, 0);
    const pct = calculateInvoice(inv({ items: [{ quantity: '1', unitPrice: '50' }], discount: { type: 'percent', value: '150' } }));
    assert.equal(pct.discount, 5000);
    const neg = calculateInvoice(inv({ items: [{ quantity: '1', unitPrice: '50' }], discount: { type: 'percent', value: '-10' } }));
    assert.equal(neg.discount, 0);
  });

  test('shipping is added untaxed; amount paid gives balance due', () => {
    const t = calculateInvoice(inv({
      items: [{ quantity: '1', unitPrice: '100', taxRate: '10' }],
      shipping: '15',
      amountPaid: '50',
    }));
    assert.equal(t.taxTotal, 1000);
    assert.equal(t.total, 12500);
    assert.equal(t.balanceDue, 7500);
  });

  test('fractional tax rates and rounding per line', () => {
    const t = calculateInvoice(inv({ items: [{ quantity: '1', unitPrice: '9.99', taxRate: '8.875' }] }));
    assert.equal(t.taxes[0].rate, '8.875');
    assert.equal(t.taxTotal, 89); // 0.8866 -> 0.89
    assert.equal(t.total, 1088);
  });

  test('JPY invoices have no fractional yen', () => {
    const t = calculateInvoice(inv({
      currency: 'JPY',
      items: [{ quantity: '3', unitPrice: '1333', taxRate: '10' }],
      discount: { type: 'percent', value: '5' },
    }));
    assert.equal(t.subtotal, 3999);
    assert.equal(t.discount, 200); // 199.95 -> 200
    assert.equal(t.taxTotal, 380); // 10% of 3799 = 379.9 -> 380
    assert.equal(t.total, 4179);
  });

  test('KWD keeps three decimals', () => {
    const t = calculateInvoice(inv({ currency: 'KWD', items: [{ quantity: '1', unitPrice: '12.345' }] }));
    assert.equal(t.total, 12345);
  });

  test('credit lines (negative amounts) reduce the total', () => {
    const t = calculateInvoice(inv({ items: [{ quantity: '1', unitPrice: '100' }, { quantity: '1', unitPrice: '-20' }] }));
    assert.equal(t.total, 8000);
  });

  test('reports invalid input without throwing', () => {
    const t = calculateInvoice(inv({ items: [{ quantity: 'two', unitPrice: '1O', taxRate: 'x' }], shipping: 'free', amountPaid: '?' }));
    assert.equal(t.errors.length, 5);
    assert.equal(t.total, 0);
  });

  test('missing items array is handled', () => {
    assert.equal(calculateInvoice({ currency: 'EUR' }).total, 0);
  });
});

describe('helpers', () => {
  test('formatRate trims trailing zeros', () => {
    assert.equal(formatRate(200000), '20');
    assert.equal(formatRate(75000), '7.5');
    assert.equal(formatRate(88750), '8.875');
  });

  test('addDays crosses months, years and leap days', () => {
    assert.equal(addDays('2026-01-31', 1), '2026-02-01');
    assert.equal(addDays('2026-12-22', 14), '2027-01-05');
    assert.equal(addDays('2028-02-28', 1), '2028-02-29');
    assert.equal(addDays('2026-03-10', 0), '2026-03-10');
    assert.equal(addDays('2026-03-10', -10), '2026-02-28');
  });

  test('nextInvoiceNumber keeps prefix, padding and suffix', () => {
    assert.equal(nextInvoiceNumber([]), 'INV-0001');
    assert.equal(nextInvoiceNumber([], 'AB-'), 'AB-0001');
    assert.equal(nextInvoiceNumber(['INV-0009', 'INV-0041', 'INV-0002']), 'INV-0042');
    assert.equal(nextInvoiceNumber(['2026/9']), '2026/10');
    assert.equal(nextInvoiceNumber(['INV-0099']), 'INV-0100');
    assert.equal(nextInvoiceNumber(['INV-9999']), 'INV-10000');
    assert.equal(nextInvoiceNumber(['A7-2026']), 'A7-2027');
    assert.equal(nextInvoiceNumber(['DRAFT', null]), 'INV-0001');
  });
});

describe('invoiceStatus', () => {
  const items = [{ quantity: '1', unitPrice: '100' }];
  test('draft, sent, overdue, partial and paid', () => {
    assert.equal(invoiceStatus(inv({ items, status: 'draft', dueDate: '2020-01-01' }), '2026-06-01'), 'draft');
    assert.equal(invoiceStatus(inv({ items }), '2026-01-15'), 'sent');
    assert.equal(invoiceStatus(inv({ items }), '2026-02-01'), 'overdue');
    assert.equal(invoiceStatus(inv({ items }), '2026-01-31'), 'sent');
    assert.equal(invoiceStatus(inv({ items, amountPaid: '40' }), '2026-01-15'), 'partial');
    assert.equal(invoiceStatus(inv({ items, amountPaid: '100' }), '2026-02-15'), 'paid');
    assert.equal(invoiceStatus(inv({ items, status: 'paid' }), '2026-02-15'), 'paid');
  });
});

describe('summarize', () => {
  test('keeps currencies apart and skips drafts', () => {
    const items = [{ quantity: '1', unitPrice: '100' }];
    const s = summarize([
      inv({ items }),
      inv({ items, amountPaid: '30' }),
      inv({ items, status: 'paid' }),
      inv({ items, status: 'draft' }),
      inv({ items, currency: 'EUR', dueDate: '2025-12-01' }),
      inv({ items, currency: 'GBP', status: 'draft' }),
    ], '2026-01-10');
    assert.deepEqual(Object.keys(s).sort(), ['EUR', 'USD']);
    assert.deepEqual(s.USD, { invoiced: 30000, paid: 13000, outstanding: 17000, overdue: 0, count: 3 });
    assert.deepEqual(s.EUR, { invoiced: 10000, paid: 0, outstanding: 10000, overdue: 10000, count: 1 });
  });
});
