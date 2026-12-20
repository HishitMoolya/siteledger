# Connecting an ERP

The public demo sends integration events only to a test receiver on the same service. A real integration requires a dedicated deployment, an authorized upstream system and a mapping from its invoice IDs to SiteLedger IDs. This adapter records settlements reported by the upstream system. It never initiates transfers.

## Payment imports

In production set a random `PAYMENT_SECRET` of at least 32 characters. An upstream service must sign the exact UTF-8 request body. The endpoint accepts a single INR settlement per request, up to 16 KB. Use whole paise, a stable event ID and a unique payment reference. An event ID may contain up to 120 ASCII letters, digits, dots, hyphens and underscores.

```json
{
  "eventId": "settlement-2026-0031",
  "project": "SL-001",
  "invoice": "INV-004",
  "reference": "BANK-0031",
  "amountPaise": 10000,
  "currency": "INR"
}
```

Use actual IDs in a staging workspace. The following Node example reads the payment from a file and submits it. Set `SITE_URL` to your HTTPS deployment and supply the key from a secret manager.

```js
import { createHmac } from 'node:crypto'
import { readFileSync } from 'node:fs'
const body = readFileSync('payment.json', 'utf8')
const timestamp = String(Math.floor(Date.now() / 1000))
const signature = createHmac('sha256', process.env.PAYMENT_SECRET)
  .update(timestamp + '.' + body).digest('hex')
const url = new URL('/integrations/v1/payments', process.env.SITE_URL)
if (url.protocol !== 'https:') throw Error('HTTPS required')
const response = await fetch(url, {
  method: 'POST', redirect: 'error', body,
  headers: {
    'Content-Type': 'application/json',
    'X-SiteLedger-Timestamp': timestamp,
    'X-SiteLedger-Signature': signature
  }
})
console.log(response.status, await response.json())
```

The Rust engine verifies the signature and a five-minute timestamp window before converting the request to a payment. The API validates the site, invoice balance and payment reference under the workspace row lock. An exact replay returns the same sequence. Reusing an ID with a different payment returns 409. Fix validation errors before resubmitting. On a timeout, retry the same event ID and payload with a new signature and timestamp.

## Outbound events

The API writes the updated workspace, a journal record and one outbox row per destination in a single transaction. The Rust engine prepares a CloudEvents 1.0 JSON envelope. Its data includes the command, site event, record ID, origin, currency, unit and any debit and credit entries. Origins are `dashboard` or `erp`. Filter imported events to avoid feedback loops.

| Command | Debit | Credit |
| --- | --- | --- |
| Client invoice | Trade receivables | Contract revenue |
| Incoming payment | Bank | Trade receivables |
| Partial or full receipt, wage sheet or direct expense | Site costs | Trade payables |
| Supplier or crew payment | Trade payables | Bank |

This mapping treats expenses as accrued costs. Each delivery books only the received quantity at the approved rate. Statutory tax accounting and corrections require separate workflows. Other site events have an empty entries array.

- **Kafka** uses topic `siteledger.events.v1` with the site ID as the message key. Provision the topic in advance for restricted brokers. Use TLS with SASL/PLAIN on a compatible managed service.
- **HTTPS** sends the same JSON as a POST. Verify the raw request bytes with the timestamp algorithm above and an independent `WEBHOOK_SECRET`. The `Idempotency-Key` header is the journal sequence. A 2xx response acknowledges delivery. Redirects are rejected.
- **Retries** use exponential backoff from five seconds. Delivery stops after eight failed attempts. The owner can requeue a failed delivery from Integrations. Consumers should deduplicate by deployment, event source and ID and tolerate out-of-order retries. Retain an acknowledgement before returning success.
- **Monitoring** exposes `siteledger_pending_deliveries`, `siteledger_failed_deliveries`, `siteledger_request_seconds` and `siteledger_saves_total` at `/metrics`. Alert on failed deliveries and persistent backlog. Limit the endpoint to trusted scrapers with the configured bearer token.

## Zoho Books

This optional [connector](../server/zoho.ts) compares an existing client invoice against Zoho Books. Use a dedicated private deployment with company-wide finance access. The shared demo and multi-host server disable it.

1. Register a client in the correct [Zoho data centre](https://www.zoho.com/books/api/v3/introduction/). Authorize only `ZohoBooks.invoices.READ` with offline access, following the [OAuth instructions](https://www.zoho.com/books/api/v3/oauth/).
2. Put `ZOHO_CLIENT_ID`, `ZOHO_CLIENT_SECRET`, `ZOHO_REFRESH_TOKEN` and the numeric `ZOHO_ORGANIZATION_ID` in the web service secret manager. `ZOHO_DC` defaults to `in`. Use the suffix for the tenant’s actual data centre. Restart the web service.
3. In **Finance → Zoho Books**, select the local invoice, confirm its Zoho invoice number and choose **Compare balances**. The request searches the [invoices API](https://www.zoho.com/books/api/v3/invoices/) for an exact number and checks total and outstanding balance in integer paise. Review the customer and scope separately before relying on the match.

Draft, void, ambiguous and non-INR results are rejected. OAuth refresh occurs on demand. An HTTP 401 triggers one retry. A rate limit returns a visible error. The connector never creates invoices or payments, and it stores no external balances. Automated tests use simulated provider responses. Live verification requires an authorized Zoho Books organization.

## Verification

`npm test` covers valid, tampered and conflicting imports, request replay, concurrency, stock and spending limits. `npm run e2e` checks the three roles, the signed test receiver and the changed balance. Run the broker test only against an isolated test database and broker. It starts the real worker and reads a published record back from a fresh consumer group.

```sh
TEST_DATABASE_URL=postgres://localhost/siteledger_test \
TEST_KAFKA_BROKERS=127.0.0.1:9092 node --import tsx tests/kafka.ts
```
