// Demo data so a first-time visitor can see the app filled in.
import { addDays } from './calc.js';
import { newId } from './store.js';

export function sampleData(today) {
  const acme = { id: newId('cli'), name: 'Acme Studio Ltd', email: 'accounts@acme.example', phone: '', address: '12 Market Street\nManchester M1 1AA\nUnited Kingdom', taxId: 'GB123456789', currency: 'GBP', notes: '' };
  const north = { id: newId('cli'), name: 'Northwind Apps', email: 'billing@northwind.example', phone: '', address: '500 Howard St\nSan Francisco, CA 94105\nUSA', taxId: '', currency: 'USD', notes: 'Net 30' };
  const business = {
    name: 'Your Name · Design & Development',
    email: 'hello@yourstudio.example',
    phone: '',
    address: 'Your street address\nCity, Country',
    taxId: '',
    logo: '',
    paymentDetails: 'Bank transfer or PayPal. Please include the invoice number as the reference.',
    defaultCurrency: 'USD',
    defaultTaxRate: '',
    defaultTerms: 14,
    numberPrefix: 'INV-',
  };
  const snap = (c) => ({ name: c.name, email: c.email, address: c.address, taxId: c.taxId });
  const invoices = [
    {
      id: newId('inv'), number: 'INV-0001', status: 'paid', clientId: north.id, client: snap(north), currency: 'USD',
      issueDate: addDays(today, -45), dueDate: addDays(today, -15),
      items: [
        { description: 'Landing page design', quantity: '1', unitPrice: '1200', taxRate: '' },
        { description: 'Frontend development (hours)', quantity: '18.5', unitPrice: '45', taxRate: '' },
      ],
      discount: { type: 'percent', value: '5' }, shipping: '', amountPaid: '1930.87',
      notes: 'Thank you for your business!', terms: 'Payment due within 30 days.',
    },
    {
      id: newId('inv'), number: 'INV-0002', status: 'sent', clientId: acme.id, client: snap(acme), currency: 'GBP',
      issueDate: addDays(today, -30), dueDate: addDays(today, -2),
      items: [
        { description: 'Brand identity package', quantity: '1', unitPrice: '850', taxRate: '20' },
        { description: 'Social media templates', quantity: '6', unitPrice: '35', taxRate: '20' },
      ],
      discount: { type: 'fixed', value: '50' }, shipping: '', amountPaid: '',
      notes: '', terms: 'Payment due within 28 days.',
    },
    {
      id: newId('inv'), number: 'INV-0003', status: 'draft', clientId: north.id, client: snap(north), currency: 'USD',
      issueDate: today, dueDate: addDays(today, 30),
      items: [{ description: 'Monthly maintenance retainer', quantity: '1', unitPrice: '400', taxRate: '' }],
      discount: { type: 'percent', value: '' }, shipping: '', amountPaid: '', notes: '', terms: '',
    },
  ];
  return { business, clients: [acme, north], invoices };
}
