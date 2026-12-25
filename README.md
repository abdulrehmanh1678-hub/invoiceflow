# InvoiceFlow

[![CI](https://github.com/abdulrehmanh1678-hub/invoiceflow/actions/workflows/ci.yml/badge.svg)](https://github.com/abdulrehmanh1678-hub/invoiceflow/actions/workflows/ci.yml)
![No dependencies at runtime](https://img.shields.io/badge/runtime%20dependencies-0-brightgreen)
![License: MIT](https://img.shields.io/badge/license-MIT-blue)

**A private invoice generator for freelancers that runs entirely in your browser.**
Add your clients, bill in any currency, and save a clean PDF in under a minute.
No account, no server, no tracking: your invoices never leave your device.

**Live demo:** https://abdulrehmanh1678-hub.github.io/invoiceflow/ (click *Load sample data* to see it filled in)

---

## Features

- **Invoices that add up.** Per-line tax, invoice discounts (percent or fixed), shipping and part payments, with money stored as integer minor units so totals never drift.
- **Any currency.** Correct decimals for every ISO 4217 currency: two for USD, EUR, GBP and PKR, none for JPY and KRW, three for KWD and BHD.
- **Saved clients.** Pick a client and their details and currency fill in. Past invoices keep the details they were sent with, even if the client changes later.
- **Automatic numbering.** `INV-0041` is followed by `INV-0042`; `2026/9` by `2026/10`. Duplicate numbers are refused.
- **Live preview and PDF.** The right-hand side is the invoice exactly as it prints. *Print / PDF* uses an A4 print stylesheet, and the file name defaults to the invoice number.
- **Dashboard.** Outstanding, overdue and paid totals per currency, plus search and status filters (draft, sent, part paid, paid, overdue).
- **Your data, portable.** Export everything as a JSON backup and import it on another device (merge or replace). Export the invoice list as CSV for your accountant.
- **Small touches.** Payment terms (Net 7 to Net 60), duplicate an invoice for recurring work, mark as paid, your logo and payment details on every invoice, dark mode, keyboard friendly, works on a phone.

## Quick start

There is no build step. Serve the folder with any static file server:

```bash
git clone https://github.com/abdulrehmanh1678-hub/invoiceflow.git
cd invoiceflow
python3 -m http.server 8080   # or: npx serve .
```

Then open http://localhost:8080. (Opening `index.html` straight from disk won't work, because browsers block ES modules on `file://`.)

## How the totals are calculated

The arithmetic lives in [`js/calc.js`](js/calc.js) and [`js/money.js`](js/money.js), with no DOM code, so it is fully unit tested.

1. Every amount is parsed from the text you type into integer minor units (cents, paisa, fils). `0.1 + 0.2` is exactly `0.30`.
2. Each line is `quantity × unit price`, rounded once to the currency's minor unit (half away from zero).
3. An invoice discount is spread across the lines in proportion to their amounts (largest remainder method), so the pieces always add up to the discount exactly.
4. Tax is charged per line on the discounted amount, then grouped by rate on the invoice ("Tax 20% on £1,010.00").
5. Shipping is added last and isn't taxed. Balance due is total minus amount paid.

## Project structure

```
index.html          App shell with a strict Content-Security-Policy
css/styles.css      Layout, components, light and dark themes
css/print.css       A4 print / PDF output
js/money.js         Currency decimals, exact decimal parsing, formatting, allocation
js/calc.js          Line amounts, discounts, tax, status, numbering, dashboard summary
js/store.js         localStorage persistence, schema migration, JSON backup
js/csv.js           CSV export with spreadsheet-formula protection
js/sample.js        Demo data
js/app.js           UI: router, invoice list, editor with live preview, clients, settings
tests/              node:test unit tests and an end-to-end UI test (jsdom)
```

## Tests

```bash
npm install       # only installs jsdom, used by the UI test
npm test          # 46 tests: money, calculations, storage, CSV, layout rules and the full UI flow
npm run coverage  # line coverage for the logic modules is 98-100%
```

The UI test loads the real `index.html` and `app.js` in jsdom and walks through a full session: load sample data, search, create an invoice with two lines, a discount and tax, check the preview totals, save, print, reject a duplicate number, duplicate, mark paid, and visit the clients and settings pages. It also checks that a client name like `<b>Client</b>` is shown as text and never parsed as HTML.

## Deploy your own copy

1. Fork the repository.
2. In **Settings → Pages**, set **Source** to **GitHub Actions**.
3. Push to `main`. The CI workflow runs the tests, then publishes the site to `https://<you>.github.io/invoiceflow/`.

Any static host (Netlify, Vercel, Cloudflare Pages) works too: deploy the repository root as is.

## Privacy and security

- All data is stored in your browser's `localStorage`. Nothing is sent anywhere, and the page loads no third-party scripts, fonts or analytics.
- The Content-Security-Policy only allows the app's own files, so injected scripts can't run.
- All text you type is rendered with DOM text nodes, never `innerHTML`.
- Clearing your browser data deletes your invoices, so export a backup from **Settings** now and then.

## Roadmap

- Recurring invoice reminders
- Multiple invoice templates and accent colours
- Optional sync through your own cloud storage

## License

[MIT](LICENSE)
