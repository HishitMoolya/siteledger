# SiteLedger

[![SiteLedger checks](https://github.com/HishitMoolya/siteledger/actions/workflows/checks.yml/badge.svg)](https://github.com/HishitMoolya/siteledger/actions/workflows/checks.yml)

SiteLedger tracks purchase orders, partial deliveries, stock and billing. The owner, site engineer and accounts team each see the information they need for their part of a transaction.

[Open the live demo](https://siteledger-hm.onrender.com/) · [Integration guide](docs/integration.md) · [AWS and Kubernetes](infra/README.md)

The shared demo runs on Render and saves work to Supabase PostgreSQL through its HTTPS API. The demo receiver only handles test events. Use fictional data, as everyone with a demo login shares this workspace. The private deployment uses direct PostgreSQL transactions and can deliver events to Kafka and signed HTTPS endpoints.

Rust validates inbound payments and prepares balanced accounting entries. TypeScript handles the dashboard, HTTP API, business rules and delivery workers.

## Demo logins

Select a role and enter its password, or use the one-click demo buttons. The sample company, sites, bills and balances are fictional. Anyone with demo access can change the same records. Use fictional information only.

| Role | Demo password | First task |
| --- | --- | --- |
| Business owner | `BuildOwner26!` | Approve a purchase order and review committed costs |
| Site engineer | `BuildSite26!` | Receive goods, issue stock and record crew progress |
| Accounts | `BuildBooks26!` | Raise an invoice, import a payment and inspect the ledger |

The owner manages approvals and handover. Engineers can see operational quantities and enter quoted unit prices for requests. The API withholds actual costs, budgets, client invoices and payment records from engineers. Accounts can handle invoices, wage sheets and payments. Integration payloads require company-wide financial access. Private deployments support [named staff, project assignments and separate tenant databases](infra/README.md#staff-and-tenant-isolation).

## Try the handoff

Use the three demo buttons to change roles. For a quick check, order ten units at ₹100 each and receive four. The order should now show **₹400 spent and ₹600 still committed**. Recording payment for the same delivery should reduce the payable without adding another ₹400 to costs.

[Follow the browser test](tests/app.spec.ts) · [Inspect the transaction rules](src/domain.ts) · [Review the cluster test](tests/cluster.sh)

1. Sign in as the site engineer. In **Procurement**, request a material for Bayview Residences.
2. Switch to the owner. Approve the request and check that available budget falls by the order value.
3. As the engineer, enter a unique supplier bill number and receive part of the order. The received quantity moves from committed cost to spent. The remainder stays committed. Issue part of the stock and submit a diary entry.
4. Switch to Accounts. Open **Integrations**, select an open invoice and import a ₹100 test payment. Check the debit and credit, open the event payload and confirm delivery to the local test receiver. Check the new balance in **Finance**.

## From planning to handover

- In **Bill of quantities**, the owner adds work items, planned quantities and costs. Engineers record measurements up to the planned quantity.
- In **Labour**, record a crew, attendance date, headcount and daily rate. **Payables** shows the resulting liability alongside supplier bills. Recording a payment reduces the outstanding balance without counting the cost twice. No funds move.
- In **Finance**, review OCR suggestions before saving. Replacing a scan clears the previous total. The server rejects duplicate vendor bill references across sites and costs above the remaining budget. An optional [Zoho Books comparison](docs/integration.md#zoho-books) checks INR invoices in private deployments.
- At 100% progress, the site moves to **Completed sites**. Resolve outstanding orders before the owner records handover. A closed site still accepts invoices, collections and supplier payments.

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
node --import tsx tests/load.ts
npx playwright install chromium
npm run e2e
```

Use a dedicated disposable PostgreSQL database for `TEST_DATABASE_URL`. Never run the test suite against a live ledger. The local web server binds to loopback by default.

[GitHub Actions](https://github.com/HishitMoolya/siteledger/actions) exercises PostgreSQL, the Kafka worker, browser workflows and Terraform. The cluster job builds the Docker image, creates an ephemeral Kubernetes deployment, reads a test event from Kafka and checks protected metrics. It does not create AWS resources.
