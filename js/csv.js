// CSV export of the invoice list.
import { calculateInvoice, invoiceStatus } from './calc.js';
import { fromMinor, currencyDigits } from './money.js';

/**
 * Quote a CSV cell. Cells starting with = + - @ (or tab/CR) are prefixed with a
 * quote so spreadsheet apps do not run them as formulas (CSV injection).
 */
export function csvCell(value) {
  let text = value == null ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  if (/[",\n\r]/.test(text)) text = `"${text.replace(/"/g, '""')}"`;
  return text;
}

export function invoicesToCSV(invoices, clientsById, today) {
  const header = ['Number', 'Client', 'Issue date', 'Due date', 'Currency', 'Subtotal', 'Discount', 'Tax', 'Shipping', 'Total', 'Paid', 'Balance due', 'Status'];
  const rows = invoices.map((inv) => {
    const t = calculateInvoice(inv);
    const money = (m) => fromMinor(m, inv.currency).toFixed(currencyDigits(inv.currency));
    const client = inv.client?.name || clientsById[inv.clientId]?.name || '';
    return [inv.number, client, inv.issueDate, inv.dueDate, inv.currency, money(t.subtotal), money(t.discount),
      money(t.taxTotal), money(t.shipping), money(t.total), money(t.amountPaid), money(t.balanceDue), invoiceStatus(inv, today, t)];
  });
  return [header, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n');
}
