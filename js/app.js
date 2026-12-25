// InvoiceFlow UI. Plain DOM, no framework, no build step.
import {
  addDays, calculateInvoice, invoiceStatus, nextInvoiceNumber, summarize,
} from './calc.js';
import { CURRENCIES, currencyDigits, formatMoney, fromMinor } from './money.js';
import { MemoryStorage, Store } from './store.js';
import { invoicesToCSV } from './csv.js';
import { sampleData } from './sample.js';

// ---------------------------------------------------------------------------
// Setup

function safeStorage() {
  try {
    const probe = '__invoiceflow_probe__';
    window.localStorage.setItem(probe, '1');
    window.localStorage.removeItem(probe);
    return window.localStorage;
  } catch {
    return new MemoryStorage();
  }
}

const store = new Store(safeStorage());
const view = document.getElementById('view');
const todayISO = () => {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};
const MAX_LOGO_BYTES = 250 * 1024;
let dirty = false;

// ---------------------------------------------------------------------------
// Tiny DOM helper: h('div', { class: 'x', onclick: fn }, 'text', child)
// Text is always set through text nodes, so user input is never parsed as HTML.

function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs || {})) {
    if (value == null || value === false) continue;
    if (key.startsWith('on') && typeof value === 'function') el.addEventListener(key.slice(2), value);
    else if (key === 'class') el.className = value;
    else if (key === 'dataset') Object.assign(el.dataset, value);
    else if (key === 'value') el.value = value;
    else if (key in el && typeof value !== 'string') el[key] = value;
    else el.setAttribute(key, value === true ? '' : value);
  }
  for (const child of children.flat(Infinity)) {
    if (child == null || child === false) continue;
    el.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return el;
}

function toast(message, kind = 'ok') {
  const el = document.getElementById('toast');
  el.textContent = message;
  el.className = `toast no-print show ${kind}`;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { el.className = 'toast no-print'; }, 2600);
}

function download(filename, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = h('a', { href: url, download: filename });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function field(label, input, hint) {
  const id = input.id || `f_${Math.random().toString(36).slice(2, 9)}`;
  input.id = id;
  return h('div', { class: 'field' }, h('label', { for: id }, label), input, hint ? h('small', { class: 'hint' }, hint) : null);
}

function currencySelect(value, onchange) {
  const codes = CURRENCIES.includes(value) || !value ? CURRENCIES : [value, ...CURRENCIES];
  return h('select', { onchange }, codes.map((c) => h('option', { value: c, selected: c === value }, c)));
}

function multiline(text) {
  const lines = String(text || '').split('\n');
  return lines.flatMap((line, i) => (i ? [h('br'), line] : [line]));
}

const STATUS_LABEL = { draft: 'Draft', sent: 'Sent', partial: 'Part paid', paid: 'Paid', overdue: 'Overdue' };
const badge = (status) => h('span', { class: `badge badge-${status}` }, STATUS_LABEL[status] || status);

// ---------------------------------------------------------------------------
// Routing

const routes = [
  [/^#\/invoices$/, () => renderInvoices()],
  [/^#\/new$/, () => renderEditor(null)],
  [/^#\/invoice\/([\w-]+)$/, (m) => renderEditor(m[1])],
  [/^#\/duplicate\/([\w-]+)$/, (m) => renderEditor(null, m[1])],
  [/^#\/clients$/, () => renderClients()],
  [/^#\/settings$/, () => renderSettings()],
];

let lastHash = location.hash;
function router() {
  if (dirty && location.hash !== lastHash) {
    // eslint-disable-next-line no-alert
    if (!window.confirm('You have unsaved changes on this invoice. Leave without saving?')) {
      history.replaceState(null, '', lastHash);
      return;
    }
  }
  dirty = false;
  const hash = location.hash || '#/invoices';
  lastHash = hash;
  const route = routes.find(([re]) => re.test(hash));
  if (!route) { location.hash = '#/invoices'; return; }
  document.querySelectorAll('[data-nav]').forEach((a) => {
    a.classList.toggle('active', hash.startsWith(`#/${a.dataset.nav}`));
  });
  document.title = 'InvoiceFlow · Invoices for freelancers';
  view.replaceChildren();
  route[1](route[0].exec(hash));
  window.scrollTo(0, 0);
}

window.addEventListener('hashchange', router);
window.addEventListener('beforeunload', (e) => { if (dirty) { e.preventDefault(); e.returnValue = ''; } });

// ---------------------------------------------------------------------------
// Invoice list + dashboard

function renderInvoices() {
  const today = todayISO();
  const invoices = store.invoices;
  if (invoices.length === 0) {
    view.append(h('section', { class: 'empty' },
      h('h1', {}, 'Create professional invoices in a minute'),
      h('p', {}, 'Add your clients, pick a currency, and export a clean PDF. Your data never leaves this browser.'),
      h('div', { class: 'row gap' },
        h('a', { class: 'btn btn-primary', href: '#/new' }, 'Create your first invoice'),
        h('button', { type: 'button', class: 'btn', onclick: loadSample }, 'Load sample data')),
      h('ul', { class: 'features' },
        h('li', {}, 'Any currency, with correct rounding (JPY, KWD, PKR, ...)'),
        h('li', {}, 'Per-line tax, discounts, shipping and part payments'),
        h('li', {}, 'Saved clients and auto-numbered invoices'),
        h('li', {}, 'Print or save as PDF, export CSV and JSON backups'))));
    return;
  }

  const summary = summarize(invoices, today);
  const cards = Object.entries(summary).map(([code, s]) => h('div', { class: 'card stat' },
    h('div', { class: 'stat-head' }, code, h('span', { class: 'muted' }, ` · ${s.count} invoice${s.count === 1 ? '' : 's'}`)),
    h('div', { class: 'stat-grid' },
      h('div', {}, h('span', { class: 'muted' }, 'Outstanding'), h('strong', {}, formatMoney(s.outstanding, code))),
      h('div', {}, h('span', { class: 'muted' }, 'Overdue'), h('strong', { class: s.overdue ? 'danger' : '' }, formatMoney(s.overdue, code))),
      h('div', {}, h('span', { class: 'muted' }, 'Paid'), h('strong', {}, formatMoney(s.paid, code))))));

  const search = h('input', { type: 'search', placeholder: 'Search number or client', 'aria-label': 'Search invoices' });
  const filter = h('select', { 'aria-label': 'Filter by status' },
    h('option', { value: '' }, 'All statuses'),
    Object.entries(STATUS_LABEL).map(([v, l]) => h('option', { value: v }, l)));
  const tbody = h('tbody');

  const rows = invoices.map((inv) => {
    const totals = calculateInvoice(inv);
    return { inv, totals, status: invoiceStatus(inv, today, totals), client: inv.client?.name || store.getClient(inv.clientId)?.name || '—' };
  });

  function draw() {
    const q = search.value.trim().toLowerCase();
    const shown = rows.filter((r) => (!filter.value || r.status === filter.value)
      && (!q || `${r.inv.number} ${r.client}`.toLowerCase().includes(q)));
    tbody.replaceChildren(...shown.map((r) => h('tr', {},
      h('td', {}, h('a', { href: `#/invoice/${r.inv.id}` }, r.inv.number || '(no number)')),
      h('td', {}, r.client),
      h('td', { class: 'hide-sm' }, r.inv.issueDate || ''),
      h('td', { class: 'hide-sm' }, r.inv.dueDate || ''),
      h('td', { class: 'num' }, formatMoney(r.totals.total, r.inv.currency)),
      h('td', {}, badge(r.status)),
      h('td', { class: 'actions' },
        h('a', { class: 'btn btn-sm', href: `#/duplicate/${r.inv.id}`, title: 'Duplicate' }, 'Duplicate')))));
    if (shown.length === 0) tbody.append(h('tr', {}, h('td', { colspan: 7, class: 'muted center' }, 'No invoices match.')));
  }
  search.addEventListener('input', draw);
  filter.addEventListener('change', draw);
  draw();

  const exportCSV = () => {
    const byId = Object.fromEntries(store.clients.map((c) => [c.id, c]));
    download(`invoices-${today}.csv`, invoicesToCSV(invoices, byId, today), 'text/csv');
  };

  view.append(
    h('div', { class: 'page-head' }, h('h1', {}, 'Invoices'),
      h('div', { class: 'row gap' }, h('button', { type: 'button', class: 'btn', onclick: exportCSV }, 'Export CSV'))),
    h('div', { class: 'stats' }, cards),
    h('div', { class: 'card' },
      h('div', { class: 'toolbar' }, search, filter),
      h('div', { class: 'table-wrap' }, h('table', { class: 'table' },
        h('thead', {}, h('tr', {}, ['Number', 'Client', 'Issued', 'Due', 'Total', 'Status', ''].map((t, i) => h('th', { class: [i === 2 || i === 3 ? 'hide-sm' : '', i === 4 ? 'num' : ''].join(' ').trim() || null }, t)))),
        tbody))),
  );
}

function loadSample() {
  const data = sampleData(todayISO());
  store.updateBusiness(data.business);
  data.clients.forEach((c) => store.upsertClient(c));
  data.invoices.forEach((inv) => store.upsertInvoice(inv));
  toast('Sample data loaded. Edit or delete it any time.');
  router();
}

// ---------------------------------------------------------------------------
// Invoice editor with live preview

function blankInvoice() {
  const b = store.business;
  const issueDate = todayISO();
  const terms = Number(b.defaultTerms) || 14;
  return {
    id: null,
    number: nextInvoiceNumber(store.invoices.map((i) => i.number), b.numberPrefix || 'INV-'),
    status: 'draft',
    clientId: '',
    client: { name: '', email: '', address: '', taxId: '' },
    currency: b.defaultCurrency || 'USD',
    issueDate,
    dueDate: addDays(issueDate, terms),
    items: [{ description: '', quantity: '1', unitPrice: '', taxRate: b.defaultTaxRate || '' }],
    discount: { type: 'percent', value: '' },
    shipping: '',
    amountPaid: '',
    notes: '',
    terms: '',
  };
}

function renderEditor(id, duplicateOf) {
  let inv;
  if (id) {
    const found = store.getInvoice(id);
    if (!found) { toast('That invoice no longer exists.', 'warn'); location.hash = '#/invoices'; return; }
    inv = structuredClone(found);
  } else if (duplicateOf) {
    const src = store.getInvoice(duplicateOf);
    inv = blankInvoice();
    if (src) {
      const keep = structuredClone(src);
      const issue = todayISO();
      const gap = (Date.parse(src.dueDate) - Date.parse(src.issueDate)) / 86400000;
      const span = Number.isFinite(gap) && gap >= 0 ? gap : Number(store.business.defaultTerms) || 14;
      inv = { ...keep, id: null, number: inv.number, status: 'draft', issueDate: issue, dueDate: addDays(issue, span), amountPaid: '' };
    }
  } else {
    inv = blankInvoice();
  }
  inv.items ||= [];
  inv.client ||= { name: '', email: '', address: '', taxId: '' };
  inv.discount ||= { type: 'percent', value: '' };

  const preview = h('div', { class: 'preview-wrap' });
  const totalsBox = h('div', { class: 'totals-mini' });
  const errorsBox = h('div', { class: 'errors', role: 'alert' });

  function refresh() {
    const totals = calculateInvoice(inv);
    preview.replaceChildren(renderPaper(inv, store.business, totals));
    totalsBox.replaceChildren(
      h('span', {}, 'Total ', h('strong', {}, formatMoney(totals.total, inv.currency))),
      h('span', {}, 'Balance due ', h('strong', {}, formatMoney(totals.balanceDue, inv.currency))));
    errorsBox.replaceChildren(...totals.errors.map((e) => h('div', {}, e)));
    return totals;
  }
  const change = () => { dirty = true; refresh(); };
  const bind = (obj, key, attrs = {}) => h(attrs.tag || 'input', {
    ...attrs,
    tag: null,
    value: obj[key] ?? '',
    oninput: (e) => { obj[key] = e.target.value; change(); },
  });

  // ---- client
  const clientName = bind(inv.client, 'name', { placeholder: 'Client or company name', autocomplete: 'off' });
  const clientEmail = bind(inv.client, 'email', { type: 'email', placeholder: 'billing@client.com' });
  const clientAddress = bind(inv.client, 'address', { tag: 'textarea', rows: 3, placeholder: 'Street, city, country' });
  const clientTax = bind(inv.client, 'taxId', { placeholder: 'VAT / NTN / GST number' });
  const saveClient = h('input', { type: 'checkbox', checked: !inv.clientId });
  const clientPicker = h('select', {
    onchange: (e) => {
      const c = store.getClient(e.target.value);
      inv.clientId = c ? c.id : '';
      if (c) {
        Object.assign(inv.client, { name: c.name || '', email: c.email || '', address: c.address || '', taxId: c.taxId || '' });
        if (c.currency && !inv.items.some((it) => it.unitPrice)) inv.currency = c.currency;
        clientName.value = inv.client.name; clientEmail.value = inv.client.email;
        clientAddress.value = inv.client.address; clientTax.value = inv.client.taxId;
        currency.value = inv.currency;
        saveClient.checked = false;
      }
      change();
    },
  }, h('option', { value: '' }, store.clients.length ? 'Choose a saved client…' : 'No saved clients yet'),
  store.clients.map((c) => h('option', { value: c.id, selected: c.id === inv.clientId }, c.name)));

  // ---- details
  const currency = currencySelect(inv.currency, (e) => { inv.currency = e.target.value; change(); });
  const issueDate = bind(inv, 'issueDate', { type: 'date', required: true });
  const dueDate = bind(inv, 'dueDate', { type: 'date' });
  const termsPick = h('select', {
    'aria-label': 'Payment terms',
    onchange: (e) => {
      if (!e.target.value) return;
      inv.dueDate = e.target.value === '0' ? inv.issueDate : addDays(inv.issueDate, Number(e.target.value));
      dueDate.value = inv.dueDate;
      change();
    },
  }, h('option', { value: '' }, 'Set due date…'),
  [['0', 'Due on receipt'], ['7', 'Net 7'], ['14', 'Net 14'], ['15', 'Net 15'], ['30', 'Net 30'], ['45', 'Net 45'], ['60', 'Net 60']]
    .map(([v, l]) => h('option', { value: v }, l)));
  const numberInput = bind(inv, 'number', { required: true });
  const statusSel = h('select', { onchange: (e) => { inv.status = e.target.value; change(); } },
    [['draft', 'Draft'], ['sent', 'Sent'], ['paid', 'Paid']].map(([v, l]) => h('option', { value: v, selected: inv.status === v }, l)));

  // ---- items
  const itemsBody = h('tbody');
  function drawItems() {
    itemsBody.replaceChildren(...inv.items.map((item, i) => {
      const amount = h('td', { class: 'num amount' });
      const updateAmount = () => {
        const t = calculateInvoice(inv);
        amount.textContent = formatMoney(t.lines[i]?.amount ?? 0, inv.currency);
      };
      const cell = (key, attrs) => h('td', { class: attrs.cls || '' }, h('input', {
        ...attrs,
        cls: null,
        value: item[key] ?? '',
        oninput: (e) => { item[key] = e.target.value; change(); updateAmount(); },
      }));
      const row = h('tr', {},
        cell('description', { placeholder: 'Description of work', 'aria-label': `Line ${i + 1} description`, cls: 'desc' }),
        cell('quantity', { inputmode: 'decimal', 'aria-label': `Line ${i + 1} quantity`, cls: 'qty' }),
        cell('unitPrice', { inputmode: 'decimal', placeholder: '0.00', 'aria-label': `Line ${i + 1} unit price`, cls: 'price' }),
        cell('taxRate', { inputmode: 'decimal', placeholder: '0', 'aria-label': `Line ${i + 1} tax percent`, cls: 'tax' }),
        amount,
        h('td', { class: 'line-actions' },
          h('button', { type: 'button', class: 'icon-btn', title: 'Move up', 'aria-label': `Move line ${i + 1} up`, disabled: i === 0, onclick: () => move(i, -1) }, '↑'),
          h('button', { type: 'button', class: 'icon-btn', title: 'Remove line', 'aria-label': `Remove line ${i + 1}`, onclick: () => { inv.items.splice(i, 1); drawItems(); change(); } }, '×')));
      updateAmount();
      return row;
    }));
  }
  function move(i, dir) {
    const j = i + dir;
    if (j < 0 || j >= inv.items.length) return;
    [inv.items[i], inv.items[j]] = [inv.items[j], inv.items[i]];
    drawItems(); change();
  }
  const addItem = () => {
    inv.items.push({ description: '', quantity: '1', unitPrice: '', taxRate: store.business.defaultTaxRate || '' });
    drawItems(); change();
    itemsBody.lastElementChild?.querySelector('input')?.focus();
  };
  drawItems();

  // ---- adjustments
  const discountType = h('select', { 'aria-label': 'Discount type', onchange: (e) => { inv.discount.type = e.target.value; change(); } },
    h('option', { value: 'percent', selected: inv.discount.type !== 'fixed' }, '%'),
    h('option', { value: 'fixed', selected: inv.discount.type === 'fixed' }, 'Amount'));
  const discountValue = bind(inv.discount, 'value', { inputmode: 'decimal', placeholder: '0', 'aria-label': 'Discount value' });

  // ---- actions
  function save({ quiet = false } = {}) {
    if (!String(inv.number || '').trim()) { toast('Give the invoice a number first.', 'warn'); numberInput.focus(); return false; }
    if (store.isNumberTaken(inv.number, inv.id)) { toast(`Invoice number ${inv.number} is already used.`, 'warn'); numberInput.focus(); return false; }
    if (!inv.issueDate) { toast('Pick an issue date.', 'warn'); issueDate.focus(); return false; }
    if (inv.dueDate && inv.dueDate < inv.issueDate) { toast('The due date is before the issue date.', 'warn'); dueDate.focus(); return false; }
    if (saveClient.checked && inv.client.name.trim()) {
      const c = store.upsertClient({ ...inv.client, currency: inv.currency });
      inv.clientId = c.id;
      saveClient.checked = false;
    }
    const { record, ok } = store.upsertInvoice(inv);
    if (!ok) { toast('Your browser storage is full. Export a backup and remove old invoices or the logo.', 'warn'); return false; }
    const wasNew = !inv.id;
    inv.id = record.id;
    dirty = false;
    if (!quiet) toast('Invoice saved.');
    if (wasNew) { history.replaceState(null, '', `#/invoice/${record.id}`); lastHash = location.hash; }
    deleteBtn.disabled = false;
    return true;
  }
  function printInvoice() {
    if (!save({ quiet: true })) return;
    const prev = document.title;
    document.title = `${inv.number} ${inv.client.name || ''}`.trim();
    window.addEventListener('afterprint', () => { document.title = prev; }, { once: true });
    window.print();
  }
  function markPaid() {
    const t = calculateInvoice(inv);
    inv.status = 'paid';
    inv.amountPaid = fromMinor(t.total, inv.currency).toFixed(currencyDigits(inv.currency));
    statusSel.value = 'paid';
    amountPaid.value = inv.amountPaid;
    refresh();
    save();
  }
  const deleteBtn = h('button', {
    type: 'button',
    class: 'btn btn-danger',
    disabled: !inv.id,
    onclick: () => {
      // eslint-disable-next-line no-alert
      if (!inv.id || !window.confirm(`Delete invoice ${inv.number}? This cannot be undone.`)) return;
      store.deleteInvoice(inv.id);
      dirty = false;
      toast('Invoice deleted.');
      location.hash = '#/invoices';
    },
  }, 'Delete');
  const amountPaid = bind(inv, 'amountPaid', { inputmode: 'decimal', placeholder: '0.00' });

  const form = h('form', { class: 'editor-form card', novalidate: true, onsubmit: (e) => { e.preventDefault(); save(); } },
    h('div', { class: 'grid-2' },
      field('Invoice number', numberInput),
      field('Status', statusSel),
      field('Issue date', issueDate),
      h('div', { class: 'field' }, h('label', { for: 'due' }, 'Due date'), h('div', { class: 'row gap-sm due' }, Object.assign(dueDate, { id: 'due' }), termsPick)),
      field('Currency', currency)),
    h('fieldset', {}, h('legend', {}, 'Bill to'),
      field('Saved client', clientPicker),
      h('div', { class: 'grid-2' }, field('Name', clientName), field('Email', clientEmail)),
      field('Address', clientAddress),
      h('div', { class: 'grid-2' }, field('Tax ID', clientTax),
        h('label', { class: 'check' }, saveClient, ' Save to my clients'))),
    h('fieldset', {}, h('legend', {}, 'Line items'),
      h('div', { class: 'table-wrap' }, h('table', { class: 'items' },
        h('thead', {}, h('tr', {}, h('th', {}, 'Description'), h('th', {}, 'Qty'), h('th', {}, 'Unit price'), h('th', {}, 'Tax %'), h('th', { class: 'num' }, 'Amount'), h('th', {}, h('span', { class: 'sr-only' }, 'Actions')))),
        itemsBody)),
      h('button', { type: 'button', class: 'btn btn-sm', onclick: addItem }, '+ Add line')),
    h('fieldset', {}, h('legend', {}, 'Adjustments'),
      h('div', { class: 'grid-3' },
        h('div', { class: 'field' }, h('label', { for: 'disc' }, 'Discount'), h('div', { class: 'row gap-sm' }, Object.assign(discountValue, { id: 'disc' }), discountType)),
        field('Shipping', bind(inv, 'shipping', { inputmode: 'decimal', placeholder: '0.00' })),
        field('Amount paid', amountPaid))),
    h('fieldset', {}, h('legend', {}, 'Notes'),
      field('Notes to client', bind(inv, 'notes', { tag: 'textarea', rows: 2, placeholder: 'Thank you for your business!' })),
      field('Terms', bind(inv, 'terms', { tag: 'textarea', rows: 2, placeholder: 'Payment due within 14 days. Late payments may incur a fee.' }),
        store.business.paymentDetails ? 'Your payment details from Settings are printed automatically.' : 'Tip: add your bank or PayPal details once in Settings.')),
    errorsBox,
    h('div', { class: 'editor-actions' },
      totalsBox,
      h('div', { class: 'row gap-sm wrap' },
        h('button', { type: 'submit', class: 'btn btn-primary' }, 'Save'),
        h('button', { type: 'button', class: 'btn', onclick: printInvoice }, 'Print / PDF'),
        h('button', { type: 'button', class: 'btn', onclick: markPaid }, 'Mark paid'),
        deleteBtn)));

  view.append(
    h('div', { class: 'page-head no-print' },
      h('h1', {}, id ? `Invoice ${inv.number}` : 'New invoice'),
      h('a', { class: 'btn btn-ghost', href: '#/invoices' }, '← All invoices')),
    h('div', { class: 'editor' }, h('div', { class: 'no-print' }, form), h('div', { class: 'preview-col' }, h('div', { class: 'preview-label no-print' }, 'Live preview'), preview)),
  );
  refresh();
  if (duplicateOf) dirty = true;
}

/** The printable invoice "paper". */
function renderPaper(inv, business, totals) {
  const money = (m) => formatMoney(m, inv.currency);
  const status = invoiceStatus(inv, todayISO(), totals);
  const owed = status === 'paid' ? 'Paid in full' : `${money(totals.balanceDue)} due${inv.dueDate ? ` by ${inv.dueDate}` : ''}`;
  return h('article', { class: 'paper', 'aria-label': 'Invoice preview' },
    h('header', { class: 'paper-head' },
      h('div', {},
        business.logo ? h('img', { class: 'logo', src: business.logo, alt: `${business.name || 'Business'} logo` }) : null,
        h('div', { class: 'biz-name' }, business.name || 'Your business name'),
        h('div', { class: 'muted small' }, multiline(business.address)),
        business.email ? h('div', { class: 'muted small' }, business.email) : null,
        business.phone ? h('div', { class: 'muted small' }, business.phone) : null,
        business.taxId ? h('div', { class: 'muted small' }, `Tax ID: ${business.taxId}`) : null),
      h('div', { class: 'paper-title' },
        h('h2', {}, 'INVOICE'),
        status === 'paid' ? h('div', { class: 'stamp' }, 'PAID') : null,
        h('dl', { class: 'meta' },
          h('dt', {}, 'Number'), h('dd', {}, inv.number || '—'),
          h('dt', {}, 'Issued'), h('dd', {}, inv.issueDate || '—'),
          inv.dueDate ? [h('dt', {}, 'Due'), h('dd', {}, inv.dueDate)] : null))),
    h('section', { class: 'bill-to' },
      h('div', { class: 'label' }, 'Bill to'),
      h('div', { class: 'strong' }, inv.client?.name || 'Client name'),
      h('div', { class: 'muted small' }, multiline(inv.client?.address)),
      inv.client?.email ? h('div', { class: 'muted small' }, inv.client.email) : null,
      inv.client?.taxId ? h('div', { class: 'muted small' }, `Tax ID: ${inv.client.taxId}`) : null),
    h('table', { class: 'paper-items' },
      h('thead', {}, h('tr', {}, h('th', {}, 'Description'), h('th', { class: 'num' }, 'Qty'), h('th', { class: 'num' }, 'Price'), h('th', { class: 'num' }, 'Tax'), h('th', { class: 'num' }, 'Amount'))),
      h('tbody', {}, inv.items.length
        ? inv.items.map((item, i) => h('tr', {},
          h('td', {}, item.description || h('span', { class: 'muted' }, 'Item')),
          h('td', { class: 'num' }, item.quantity || '0'),
          h('td', { class: 'num' }, money(totals.lines[i] ? priceMinor(item, inv.currency) : 0)),
          h('td', { class: 'num' }, item.taxRate ? `${item.taxRate}%` : '—'),
          h('td', { class: 'num' }, money(totals.lines[i]?.amount ?? 0))))
        : h('tr', {}, h('td', { colspan: 5, class: 'muted center' }, 'No line items yet')))),
    h('section', { class: 'paper-totals' },
      h('dl', {},
        h('dt', {}, 'Subtotal'), h('dd', {}, money(totals.subtotal)),
        totals.discount ? [h('dt', {}, inv.discount?.type === 'percent' ? `Discount (${inv.discount.value}%)` : 'Discount'), h('dd', {}, `−${money(totals.discount)}`)] : null,
        totals.taxes.map((t) => [h('dt', {}, `Tax ${t.rate}% on ${money(t.base)}`), h('dd', {}, money(t.amount))]),
        totals.shipping ? [h('dt', {}, 'Shipping'), h('dd', {}, money(totals.shipping))] : null,
        h('dt', { class: 'grand' }, 'Total'), h('dd', { class: 'grand' }, money(totals.total)),
        totals.amountPaid ? [h('dt', {}, 'Paid'), h('dd', {}, `−${money(totals.amountPaid)}`),
          h('dt', { class: 'grand' }, 'Balance due'), h('dd', { class: 'grand' }, money(totals.balanceDue))] : null)),
    inv.notes ? h('section', { class: 'paper-notes' }, h('div', { class: 'label' }, 'Notes'), h('p', {}, multiline(inv.notes))) : null,
    business.paymentDetails ? h('section', { class: 'paper-notes' }, h('div', { class: 'label' }, 'Payment details'), h('p', {}, multiline(business.paymentDetails))) : null,
    inv.terms ? h('section', { class: 'paper-notes' }, h('div', { class: 'label' }, 'Terms'), h('p', {}, multiline(inv.terms))) : null,
    h('footer', { class: 'paper-foot muted small' }, `${inv.number || ''} · ${owed}`));
}

function priceMinor(item, currency) {
  // Re-use the line calculation with quantity 1 to get the rounded unit price.
  return calculateInvoice({ currency, items: [{ quantity: '1', unitPrice: item.unitPrice }] }).subtotal;
}

// ---------------------------------------------------------------------------
// Clients

function renderClients() {
  const today = todayISO();
  let editing = null;
  const listCol = h('div', { class: 'card' });
  const formCol = h('div', { class: 'card' });

  function stats(clientId) {
    const invs = store.invoices.filter((i) => i.clientId === clientId);
    const owed = {};
    invs.forEach((inv) => {
      const t = calculateInvoice(inv);
      const s = invoiceStatus(inv, today, t);
      if (s !== 'paid' && s !== 'draft' && t.balanceDue > 0) owed[inv.currency] = (owed[inv.currency] || 0) + t.balanceDue;
    });
    const owedText = Object.entries(owed).map(([c, m]) => formatMoney(m, c)).join(' + ');
    return `${invs.length} invoice${invs.length === 1 ? '' : 's'}${owedText ? ` · ${owedText} outstanding` : ''}`;
  }

  function drawList() {
    const clients = store.clients;
    listCol.replaceChildren(h('h2', {}, `Clients (${clients.length})`),
      clients.length === 0 ? h('p', { class: 'muted' }, 'No clients yet. Add one here, or tick “Save to my clients” on an invoice.') : null,
      h('ul', { class: 'client-list' }, clients.map((c) => h('li', {},
        h('button', { type: 'button', class: 'client-item', onclick: () => drawForm(c) },
          h('strong', {}, c.name || '(no name)'),
          h('span', { class: 'muted small' }, [c.email, stats(c.id)].filter(Boolean).join(' · ')))))));
  }

  function drawForm(client) {
    editing = client ? { ...client } : { name: '', email: '', phone: '', address: '', taxId: '', currency: store.business.defaultCurrency || 'USD', notes: '' };
    const inp = (key, attrs = {}) => h(attrs.tag || 'input', { ...attrs, tag: null, value: editing[key] || '', oninput: (e) => { editing[key] = e.target.value; } });
    formCol.replaceChildren(
      h('h2', {}, client ? 'Edit client' : 'Add client'),
      h('form', {
        novalidate: true,
        onsubmit: (e) => {
          e.preventDefault();
          if (!editing.name.trim()) { toast('A client needs a name.', 'warn'); return; }
          store.upsertClient(editing);
          toast('Client saved.');
          drawList(); drawForm(null);
        },
      },
      field('Name', inp('name', { required: true })),
      h('div', { class: 'grid-2' }, field('Email', inp('email', { type: 'email' })), field('Phone', inp('phone', { type: 'tel' }))),
      field('Address', inp('address', { tag: 'textarea', rows: 3 })),
      h('div', { class: 'grid-2' }, field('Tax ID', inp('taxId')), field('Default currency', currencySelect(editing.currency, (e) => { editing.currency = e.target.value; }))),
      field('Private notes', inp('notes', { tag: 'textarea', rows: 2 }), 'Only you see these.'),
      h('div', { class: 'row gap-sm wrap' },
        h('button', { type: 'submit', class: 'btn btn-primary' }, 'Save client'),
        client ? h('button', { type: 'button', class: 'btn', onclick: () => drawForm(null) }, 'Cancel') : null,
        client ? h('button', {
          type: 'button',
          class: 'btn btn-danger',
          onclick: () => {
            // eslint-disable-next-line no-alert
            if (!window.confirm(`Delete ${client.name}? Their past invoices keep the details they were sent with.`)) return;
            store.deleteClient(client.id);
            toast('Client deleted.');
            drawList(); drawForm(null);
          },
        }, 'Delete') : null)));
  }

  drawList();
  drawForm(null);
  view.append(h('div', { class: 'page-head' }, h('h1', {}, 'Clients')), h('div', { class: 'split' }, listCol, formCol));
}

// ---------------------------------------------------------------------------
// Settings

function renderSettings() {
  const b = { ...store.business };
  const inp = (key, attrs = {}) => h(attrs.tag || 'input', { ...attrs, tag: null, value: b[key] ?? '', oninput: (e) => { b[key] = e.target.value; } });
  const logoPreview = h('div', { class: 'logo-preview' });
  const drawLogo = () => logoPreview.replaceChildren(b.logo
    ? h('img', { src: b.logo, alt: 'Current logo' })
    : h('span', { class: 'muted small' }, 'No logo'));
  drawLogo();

  const logoInput = h('input', {
    type: 'file',
    accept: 'image/png,image/jpeg,image/webp,image/svg+xml',
    onchange: (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      if (file.size > MAX_LOGO_BYTES) { toast('Please use a logo under 250 KB.', 'warn'); e.target.value = ''; return; }
      if (!/^image\/(png|jpeg|webp|svg\+xml)$/.test(file.type)) { toast('Use a PNG, JPEG, WebP or SVG image.', 'warn'); return; }
      const reader = new FileReader();
      reader.onload = () => { b.logo = String(reader.result); drawLogo(); };
      reader.readAsDataURL(file);
    },
  });

  const importInput = h('input', {
    type: 'file',
    accept: 'application/json,.json',
    class: 'sr-only',
    onchange: async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        // eslint-disable-next-line no-alert
        const replace = window.confirm('Replace all current data with this backup?\n\nOK = replace everything\nCancel = merge with what you have');
        const result = store.importJSON(await file.text(), replace ? 'replace' : 'merge');
        toast(`Imported ${result.invoices} invoices and ${result.clients} clients.`);
        router();
      } catch (err) {
        toast(err.message, 'warn');
      }
      e.target.value = '';
    },
  });

  const form = h('form', {
    class: 'card settings',
    novalidate: true,
    onsubmit: (e) => {
      e.preventDefault();
      if (store.updateBusiness(b)) toast('Settings saved.');
      else toast('Not enough browser storage. Try a smaller logo.', 'warn');
    },
  },
  h('h2', {}, 'Your business'),
  h('div', { class: 'grid-2' }, field('Business or your name', inp('name')), field('Email', inp('email', { type: 'email' }))),
  h('div', { class: 'grid-2' }, field('Phone', inp('phone', { type: 'tel' })), field('Tax ID', inp('taxId'), 'VAT, NTN, GST or similar, if you have one.')),
  field('Address', inp('address', { tag: 'textarea', rows: 3 })),
  h('div', { class: 'field' }, h('label', {}, 'Logo'), h('div', { class: 'row gap' }, logoPreview, logoInput,
    h('button', { type: 'button', class: 'btn btn-sm', onclick: () => { b.logo = ''; drawLogo(); } }, 'Remove'))),
  field('Payment details', inp('paymentDetails', { tag: 'textarea', rows: 3, placeholder: 'Bank name, IBAN, PayPal or Payoneer email…' }), 'Printed at the bottom of every invoice.'),
  h('h2', {}, 'Defaults for new invoices'),
  h('div', { class: 'grid-2' },
    field('Currency', currencySelect(b.defaultCurrency, (e) => { b.defaultCurrency = e.target.value; })),
    field('Tax rate %', inp('defaultTaxRate', { inputmode: 'decimal', placeholder: '0' })),
    field('Payment terms (days)', inp('defaultTerms', { type: 'number', min: 0, max: 365 })),
    field('Number prefix', inp('numberPrefix', { placeholder: 'INV-' }), 'Used when there are no invoices yet.')),
  h('button', { type: 'submit', class: 'btn btn-primary' }, 'Save settings'));

  const data = h('div', { class: 'card settings' },
    h('h2', {}, 'Your data'),
    h('p', { class: 'muted' }, 'Everything is stored only in this browser. Export a backup now and then, or to move to another device.'),
    h('div', { class: 'row gap wrap' },
      h('button', { type: 'button', class: 'btn', onclick: () => download(`invoiceflow-backup-${todayISO()}.json`, store.exportJSON(), 'application/json') }, 'Export backup (JSON)'),
      h('label', { class: 'btn' }, 'Import backup', importInput),
      h('button', {
        type: 'button',
        class: 'btn btn-danger',
        onclick: () => {
          // eslint-disable-next-line no-alert
          if (!window.confirm('Delete ALL invoices, clients and settings from this browser? Export a backup first if you might need them.')) return;
          store.state = { ...store.state, clients: [], invoices: [] };
          store.updateBusiness({ name: '', email: '', phone: '', address: '', taxId: '', logo: '', paymentDetails: '' });
          toast('All data deleted.');
          location.hash = '#/invoices';
        },
      }, 'Delete all data')));

  view.append(h('div', { class: 'page-head' }, h('h1', {}, 'Settings')), form, data);
}

// ---------------------------------------------------------------------------
// Theme

const themeBtn = document.getElementById('theme-toggle');
const savedTheme = (() => { try { return localStorage.getItem('invoiceflow:theme'); } catch { return null; } })();
if (savedTheme) document.documentElement.dataset.theme = savedTheme;
themeBtn.addEventListener('click', () => {
  const dark = document.documentElement.dataset.theme
    ? document.documentElement.dataset.theme === 'dark'
    : window.matchMedia('(prefers-color-scheme: dark)').matches;
  const next = dark ? 'light' : 'dark';
  document.documentElement.dataset.theme = next;
  try { localStorage.setItem('invoiceflow:theme', next); } catch { /* ignore */ }
});

router();
