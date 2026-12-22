// Pure invoice arithmetic. No DOM, no storage: everything here is unit tested.
import { allocate, parseScaled, roundHalfAwayFromZero, toMinor } from './money.js';

/** Quantities and tax rates keep up to this many decimal places. */
const QTY_SCALE = 4;
const RATE_SCALE = 4;

/**
 * Normalise a discount description.
 * { type: 'percent', value: '10' } or { type: 'fixed', value: '25.00' }.
 */
function discountMinor(discount, subtotal, currency) {
  if (!discount || discount.value === '' || discount.value == null) return 0;
  if (discount.type === 'fixed') {
    const fixed = toMinor(discount.value, currency);
    if (!Number.isFinite(fixed) || fixed <= 0) return 0;
    return Math.min(fixed, Math.max(subtotal, 0));
  }
  const pct = parseScaled(discount.value, RATE_SCALE);
  if (!Number.isFinite(pct) || pct <= 0) return 0;
  const capped = Math.min(pct, 100 * 10 ** RATE_SCALE);
  return Math.min(roundHalfAwayFromZero((subtotal * capped) / (100 * 10 ** RATE_SCALE)), Math.max(subtotal, 0));
}

/** Amount of one line in minor units: quantity x unit price, rounded once. */
export function lineAmount(item, currency) {
  const qty = parseScaled(item.quantity, QTY_SCALE);
  const price = toMinor(item.unitPrice, currency);
  if (!Number.isFinite(qty) || !Number.isFinite(price)) return 0;
  return roundHalfAwayFromZero((qty * price) / 10 ** QTY_SCALE);
}

/** Tax rate of a line as an integer scaled by 10^4 (7.5% -> 75000). */
function lineRate(item) {
  const rate = parseScaled(item.taxRate ?? '', RATE_SCALE);
  return Number.isFinite(rate) && rate > 0 ? rate : 0;
}

/**
 * Calculate every total of an invoice.
 *
 * Rules (documented in the README):
 *  1. Each line amount is quantity x unit price, rounded to the currency's minor unit.
 *  2. An invoice-level discount is spread across lines in proportion to their amounts,
 *     so tax is charged on what the client actually pays.
 *  3. Tax is computed per line on the discounted amount, then grouped by rate.
 *  4. Shipping is added last and is not taxed.
 *
 * @returns {{ lines: Array, subtotal: number, discount: number, taxableBase: number,
 *   taxes: Array<{rate: string, base: number, amount: number}>, taxTotal: number,
 *   shipping: number, total: number, amountPaid: number, balanceDue: number, errors: string[] }}
 */
export function calculateInvoice(invoice) {
  const currency = invoice.currency || 'USD';
  const items = Array.isArray(invoice.items) ? invoice.items : [];
  const errors = [];

  items.forEach((item, i) => {
    if (!Number.isFinite(parseScaled(item.quantity, QTY_SCALE))) errors.push(`Line ${i + 1}: quantity is not a number`);
    if (!Number.isFinite(toMinor(item.unitPrice, currency))) errors.push(`Line ${i + 1}: unit price is not a number`);
    if (!Number.isFinite(parseScaled(item.taxRate ?? '', RATE_SCALE))) errors.push(`Line ${i + 1}: tax rate is not a number`);
  });

  const amounts = items.map((item) => lineAmount(item, currency));
  const subtotal = amounts.reduce((a, b) => a + b, 0);
  const discount = discountMinor(invoice.discount, subtotal, currency);
  const discountShares = allocate(discount, amounts.map((a) => Math.max(a, 0)));

  const byRate = new Map();
  const lines = items.map((item, i) => {
    const net = amounts[i] - (discountShares[i] || 0);
    const rate = lineRate(item);
    const tax = roundHalfAwayFromZero((net * rate) / (100 * 10 ** RATE_SCALE));
    if (rate > 0) {
      const entry = byRate.get(rate) || { base: 0, amount: 0 };
      entry.base += net;
      entry.amount += tax;
      byRate.set(rate, entry);
    }
    return { amount: amounts[i], discount: discountShares[i] || 0, net, tax };
  });

  const taxes = [...byRate.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([rate, { base, amount }]) => ({ rate: formatRate(rate), base, amount }));
  const taxTotal = taxes.reduce((a, t) => a + t.amount, 0);

  let shipping = toMinor(invoice.shipping ?? '', currency);
  if (!Number.isFinite(shipping)) {
    errors.push('Shipping is not a number');
    shipping = 0;
  }
  let amountPaid = toMinor(invoice.amountPaid ?? '', currency);
  if (!Number.isFinite(amountPaid)) {
    errors.push('Amount paid is not a number');
    amountPaid = 0;
  }

  const total = subtotal - discount + taxTotal + shipping;
  return {
    lines,
    subtotal,
    discount,
    taxableBase: subtotal - discount,
    taxes,
    taxTotal,
    shipping,
    total,
    amountPaid,
    balanceDue: total - amountPaid,
    errors,
  };
}

/** 75000 -> "7.5" */
export function formatRate(scaledRate) {
  return (scaledRate / 10 ** RATE_SCALE).toFixed(RATE_SCALE).replace(/\.?0+$/, '');
}

/** Add `days` to an ISO date (YYYY-MM-DD) without timezone surprises. */
export function addDays(isoDate, days) {
  const [y, m, d] = isoDate.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d + Number(days || 0)));
  return date.toISOString().slice(0, 10);
}

/**
 * Status shown in the invoice list. Paid wins, then draft; a sent invoice past
 * its due date with money still owed is overdue.
 */
export function invoiceStatus(invoice, today, totals = calculateInvoice(invoice)) {
  if (invoice.status === 'paid' || (totals.total > 0 && totals.balanceDue <= 0)) return 'paid';
  if (invoice.status === 'draft') return 'draft';
  if (invoice.dueDate && today > invoice.dueDate && totals.balanceDue > 0) return 'overdue';
  if (totals.amountPaid > 0) return 'partial';
  return 'sent';
}

/**
 * Next invoice number following the last one used: "INV-0041" -> "INV-0042",
 * "2026/9" -> "2026/10". Falls back to `${prefix}0001`.
 */
export function nextInvoiceNumber(existingNumbers, prefix = 'INV-') {
  let best = null;
  for (const raw of existingNumbers) {
    const match = /^(.*?)(\d+)(\D*)$/.exec(String(raw || ''));
    if (!match) continue;
    const n = Number(match[2]);
    if (!best || n > best.n) best = { head: match[1], n, width: match[2].length, tail: match[3] };
  }
  if (!best) return `${prefix}0001`;
  return `${best.head}${String(best.n + 1).padStart(best.width, '0')}${best.tail}`;
}

/** Sum balances per currency, for the dashboard. Currencies are never mixed. */
export function summarize(invoices, today) {
  const byCurrency = {};
  for (const inv of invoices) {
    const totals = calculateInvoice(inv);
    const status = invoiceStatus(inv, today, totals);
    const bucket = (byCurrency[inv.currency] ||= { invoiced: 0, paid: 0, outstanding: 0, overdue: 0, count: 0 });
    if (status === 'draft') continue;
    bucket.count += 1;
    bucket.invoiced += totals.total;
    if (status === 'paid') {
      bucket.paid += totals.total;
    } else {
      bucket.paid += Math.min(Math.max(totals.amountPaid, 0), totals.total);
      bucket.outstanding += Math.max(totals.balanceDue, 0);
    }
    if (status === 'overdue') bucket.overdue += Math.max(totals.balanceDue, 0);
  }
  for (const code of Object.keys(byCurrency)) {
    if (byCurrency[code].count === 0) delete byCurrency[code];
  }
  return byCurrency;
}
