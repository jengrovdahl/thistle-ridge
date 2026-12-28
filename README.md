# Thistle Ridge Services

Quotes, schedule, invoices, payments, customers, price list, expenses, mileage, reports.

- `public/` is the app. `worker.js` is the server. Data lives in a Cloudflare D1 database that is created on the first deploy.
- Deploy: connect this repo in Cloudflare (Workers & Pages > Create > Import a repository). Deploy command: `npx wrangler deploy`.
- The first device to open the app makes the private link. Open it right after the first deploy, then use Settings > Share private link for other devices.
- If every device loses the link: in the D1 console run `DELETE FROM meta WHERE k='key'`, then open the app once to make a new link. Data is not touched.
- New IRS mileage rate: add a line to `IRS` at the bottom of `public/calc.js`.
