# Thistle Ridge Services

Quotes, schedule, invoices, payments, customers, price list, expenses, mileage, reports.

- `docs/` is the app, served by GitHub Pages at https://jengrovdahl.github.io/thistle-ridge/. `worker.js` is the server. Data lives in a Cloudflare D1 database that is created on the first deploy.
- Deploy: connect this repo in Cloudflare (Workers & Pages > Create > Import a repository). Deploy command: `npx wrangler deploy`.
- Open by address. There is no sign-in.
- New IRS mileage rate: add a line to `IRS` at the bottom of `docs/calc.js`.
