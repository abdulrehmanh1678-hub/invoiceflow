// Persistence in localStorage, behind a tiny interface so tests can pass a fake.
// Data is versioned so future releases can migrate old saves.

export const STORAGE_KEY = 'invoiceflow:v1';
export const SCHEMA_VERSION = 1;

const emptyState = () => ({
  version: SCHEMA_VERSION,
  business: {
    name: '', email: '', phone: '', address: '', taxId: '', logo: '',
    paymentDetails: '', defaultCurrency: 'USD', defaultTaxRate: '', defaultTerms: 14, numberPrefix: 'INV-',
  },
  clients: [],
  invoices: [],
});

/** Random id that is good enough for local records. */
export function newId(prefix = 'id') {
  const rand = globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`;
  return `${prefix}_${rand}`;
}

/** Bring any saved shape up to the current schema, filling in missing fields. */
export function migrate(raw) {
  const base = emptyState();
  if (!raw || typeof raw !== 'object') return base;
  return {
    version: SCHEMA_VERSION,
    business: { ...base.business, ...(raw.business || {}) },
    clients: Array.isArray(raw.clients) ? raw.clients.filter((c) => c && c.id) : [],
    invoices: Array.isArray(raw.invoices)
      ? raw.invoices.filter((i) => i && i.id).map((i) => ({ items: [], ...i }))
      : [],
  };
}

export class Store {
  /** @param {Storage} storage any object with getItem/setItem (localStorage in the browser) */
  constructor(storage) {
    this.storage = storage;
    this.state = this.load();
  }

  load() {
    try {
      const text = this.storage.getItem(STORAGE_KEY);
      return migrate(text ? JSON.parse(text) : null);
    } catch {
      return migrate(null);
    }
  }

  save() {
    try {
      this.storage.setItem(STORAGE_KEY, JSON.stringify(this.state));
      return true;
    } catch {
      // Quota exceeded (usually a large logo). Callers show a warning.
      return false;
    }
  }

  get business() { return this.state.business; }

  updateBusiness(patch) {
    this.state.business = { ...this.state.business, ...patch };
    return this.save();
  }

  // ---- clients -----------------------------------------------------------
  get clients() {
    return [...this.state.clients].sort((a, b) => (a.name || '').localeCompare(b.name || ''));
  }

  getClient(id) { return this.state.clients.find((c) => c.id === id) || null; }

  upsertClient(client) {
    const record = { ...client, id: client.id || newId('cli'), updatedAt: new Date().toISOString() };
    const i = this.state.clients.findIndex((c) => c.id === record.id);
    if (i === -1) this.state.clients.push(record); else this.state.clients[i] = record;
    this.save();
    return record;
  }

  deleteClient(id) {
    this.state.clients = this.state.clients.filter((c) => c.id !== id);
    return this.save();
  }

  // ---- invoices ----------------------------------------------------------
  get invoices() {
    return [...this.state.invoices].sort((a, b) => (b.issueDate || '').localeCompare(a.issueDate || '')
      || (b.number || '').localeCompare(a.number || '', undefined, { numeric: true }));
  }

  getInvoice(id) { return this.state.invoices.find((inv) => inv.id === id) || null; }

  upsertInvoice(invoice) {
    const record = { ...invoice, id: invoice.id || newId('inv'), updatedAt: new Date().toISOString() };
    const i = this.state.invoices.findIndex((inv) => inv.id === record.id);
    if (i === -1) this.state.invoices.push(record); else this.state.invoices[i] = record;
    const ok = this.save();
    return { record, ok };
  }

  deleteInvoice(id) {
    this.state.invoices = this.state.invoices.filter((inv) => inv.id !== id);
    return this.save();
  }

  /** True if another invoice already uses this number. */
  isNumberTaken(number, exceptId) {
    const n = String(number || '').trim().toLowerCase();
    return this.state.invoices.some((inv) => inv.id !== exceptId && String(inv.number || '').trim().toLowerCase() === n);
  }

  // ---- backup ------------------------------------------------------------
  exportJSON() {
    return JSON.stringify({ app: 'invoiceflow', exportedAt: new Date().toISOString(), ...this.state }, null, 2);
  }

  /**
   * Import a backup. mode 'merge' keeps existing records and adds or replaces by id;
   * mode 'replace' swaps everything. Throws on files that are not InvoiceFlow backups.
   */
  importJSON(text, mode = 'merge') {
    let parsed;
    try { parsed = JSON.parse(text); } catch { throw new Error('That file is not valid JSON.'); }
    if (!parsed || parsed.app !== 'invoiceflow') throw new Error('That file is not an InvoiceFlow backup.');
    const incoming = migrate(parsed);
    if (mode === 'replace') {
      this.state = incoming;
    } else {
      const mergeById = (current, extra) => {
        const map = new Map(current.map((r) => [r.id, r]));
        extra.forEach((r) => map.set(r.id, r));
        return [...map.values()];
      };
      this.state = {
        version: SCHEMA_VERSION,
        business: this.state.business.name ? this.state.business : incoming.business,
        clients: mergeById(this.state.clients, incoming.clients),
        invoices: mergeById(this.state.invoices, incoming.invoices),
      };
    }
    if (!this.save()) throw new Error('Not enough browser storage to import this backup.');
    return { clients: incoming.clients.length, invoices: incoming.invoices.length };
  }
}

/** In-memory Storage for tests and for browsers that block localStorage. */
export class MemoryStorage {
  constructor() { this.map = new Map(); }
  getItem(k) { return this.map.has(k) ? this.map.get(k) : null; }
  setItem(k, v) { this.map.set(k, String(v)); }
  removeItem(k) { this.map.delete(k); }
}
