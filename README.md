# SiteLedger

[Open the live demo](https://siteledger-hm.onrender.com/) · [Integration guide](docs/integration.md) · [AWS and Kubernetes](infra/README.md)

The public Render demo uses temporary SQLite storage and a signed local test receiver. Its data resets when the process restarts. The full deployment uses PostgreSQL and external delivery workers.

Construction operations for a small contractor, from the first quote to the last collection. Three roles share an operating record. Rust validates inbound payments and generates events with balanced accounting entries. TypeScript powers the dashboard, HTTP API, business rules and delivery workers.

## Demo logins

Select a role and enter its password, or use the one-click demo buttons. The sample company, sites, bills and balances are fictional. Anyone with demo access can change the same records. Use fictional information only.

| Role | Demo password | First task |
| --- | --- | --- |
| Business owner | `BuildOwner26!` | Approve a purchase order and review committed costs |
| Site engineer | `BuildSite26!` | Receive goods, issue stock and record crew progress |
| Accounts | `BuildBooks26!` | Raise an invoice, import a payment and inspect the ledger |

The owner can perform every operation. The server restricts changes by role. All three roles can read site financial data. Only accounts and the owner can view integration payloads. Production disables the sample credentials.

## Try the handoff

1. Sign in as the site engineer. In **Procurement**, request a material for Bayview Residences.
2. Switch to the owner. Approve the request and check that available budget falls by the order value.
3. As the engineer, receive the delivery. Its cost moves from committed to spent. Issue part of the stock and submit a diary entry.
4. Switch to Accounts. Open **Integrations**, select an open invoice and import a ₹100 test payment. Check the debit and credit, open the event payload and confirm delivery to the local test receiver. Check the new balance in **Finance**.

## Run locally

Use Node.js 24, npm and Rust 1.90 or later. Tesseract with English data enables optional bill scanning. Review every extracted amount.

```sh
npm ci
npm run demo
```

Open [localhost:4310](http://127.0.0.1:4310). The default demo stores sample records in PGlite under `.data`. A browser-only walkthrough is available via `npm run offline`. It stores data locally and omits server authentication, OCR and integrations.

## Run the full stack

```sh
docker compose up --build
```

Compose starts PostgreSQL, a Kafka-compatible broker, the web API, an outbox worker and [Prometheus](http://127.0.0.1:9090). With external delivery enabled, perform a real demo action to generate an event. The test receiver and simulated payment button only run with no external destinations configured.

## Engineering notes

- [Domain rules](src/domain.ts) enforce budget, order transitions, stock availability, invoice ceilings, duplicate reference protection and integer paise.
- [PostgreSQL store](server/store.ts) commits the workspace, command journal and outbox together. Row locks, request IDs and version checks protect concurrent edits.
- [Rust integration engine](integration/src/main.rs) verifies HMAC-signed INR settlements, normalizes them to payment commands and produces versioned CloudEvents. [Delivery workers](server/worker.ts) publish to Kafka or HTTPS.
- [Terraform](infra/main.tf) targets Kubernetes. The optional [AWS stack](infra/aws/main.tf) defines EKS, EC2 workers and an ECR registry. The local demo requires no cloud credentials.
- Quotes and internal invoices support printing and email or WhatsApp drafts. Staff send drafts manually. Contract less incurred costs is a running estimate. Tax reporting and bank settlement are outside the application.

## Tests

```sh
npm run engine
cargo test --locked --manifest-path integration/Cargo.toml
npm run build
npm test
npx playwright install chromium
npm run e2e
```

Use a dedicated disposable PostgreSQL database for `TEST_DATABASE_URL`. Never run the test suite against a live ledger. The local web server binds to loopback by default.
