import { execFile } from 'node:child_process'
import { randomBytes, createHmac, randomUUID, timingSafeEqual } from 'node:crypto'
import express, { type Express } from 'express'
import { z } from 'zod'
import { command, Problem } from '../src/domain'
import { dispatch, targets } from './delivery'
import type { Store } from './store'

export function engine(data: unknown): Promise<any> {
  return new Promise((resolve, reject) => {
    const bin =
      process.env.LEDGER_ENGINE ||
      'integration/target/release/siteledger-integration' + (process.platform === 'win32' ? '.exe' : '')
    const child = execFile(bin, [], { timeout: 5000, env: {}, maxBuffer: 1024 * 1024 }, (err, output) => {
      if (err) return reject(new Problem('Integration engine unavailable.', 503))
      try {
        const response = JSON.parse(output)
        if (response.error)
          return reject(new Problem('Invalid payment or signature.', response.error === 'auth' ? 401 : 400))
        resolve(response)
      } catch {
        reject(new Problem('Invalid integration response.', 502))
      }
    })
    child.stdin!.on('error', () => {})
    child.stdin!.end(JSON.stringify(data))
  })
}
const sandboxKey = randomBytes(32).toString('hex')
export const sandbox = (demo: boolean) => demo && !targets().length
export const destinations = (demo: boolean) => (sandbox(demo) ? ['sandbox'] : targets())
export const sign = (raw: string, secret: string, timestamp: string) =>
  createHmac('sha256', secret)
    .update(timestamp + '.' + raw)
    .digest('hex')
export async function deliver(url: string, secret: string, event: any) {
  const raw = JSON.stringify(event),
    time = String(Math.floor(Date.now() / 1000))
  const response = await fetch(url, {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(7000),
    body: raw,
    headers: {
      'Content-Type': 'application/json',
      'X-SiteLedger-Timestamp': time,
      'X-SiteLedger-Signature': sign(raw, secret, time),
      'Idempotency-Key': String(event.id),
    },
  })
  await response.body?.cancel()
  if (!response.ok) throw Error('Delivery rejected')
}
async function settle(
  db: Store,
  demo: boolean,
  raw: string,
  timestamp: string,
  signature: string,
  secret: string,
) {
  const parsed = await engine({ op: 'payment', raw, signature, timestamp, secret })
  const data = command.parse(parsed.command)
  if (data.type !== 'pay') throw new Problem('Payment required.')
  const requestId = 'erp:' + parsed.id
  await db.write('accounts', data, null, requestId, destinations(demo), 'erp')
  const [row] = await db.transaction((q) => q('SELECT seq FROM journal WHERE request_id=$1', [requestId]))
  return { accepted: true, eventId: parsed.id, sequence: Number(row.seq) }
}
export function inbound(app: Express, db: Store, demo: boolean, secret = process.env.PAYMENT_SECRET) {
  if (secret && secret.length < 32) throw Error('PAYMENT_SECRET requires at least 32 characters.')
  if (secret && !demo)
    app.post(
      '/integrations/v1/payments',
      express.raw({ type: 'application/json', limit: '16kb' }),
      async (req, res) => {
        if (!Buffer.isBuffer(req.body)) throw new Problem('Send application/json.', 415)
        const ts = req.get('X-SiteLedger-Timestamp') || '',
          sig = req.get('X-SiteLedger-Signature') || ''
        if (!/^\d{10}$/.test(ts) || !/^\w{64}$/.test(sig)) throw new Problem('Missing signature.', 401)
        res.json(await settle(db, demo, req.body.toString('utf8'), ts, sig, secret))
      },
    )
  if (sandbox(demo))
    app.post(
      '/integrations/test-receiver',
      express.raw({ type: 'application/json', limit: '128kb' }),
      async (req, res) => {
        const time = req.get('X-SiteLedger-Timestamp') || '',
          sig = req.get('X-SiteLedger-Signature') || ''
        if (
          !Buffer.isBuffer(req.body) ||
          !/^\d{10}$/.test(time) ||
          Math.abs(Date.now() / 1000 - Number(time)) > 300 ||
          !/^[a-f0-9]{64}$/.test(sig) ||
          !timingSafeEqual(Buffer.from(sig), Buffer.from(sign(req.body.toString(), sandboxKey, time)))
        )
          throw new Problem('Unsigned event.', 401)
        const envelope = JSON.parse(req.body.toString())
        // An independent acknowledgement, safe under redelivery. Do not acquire the
        // embedded database lock while the sender holds it.
        if (envelope.specversion !== '1.0' || !envelope.data?.entries) throw new Problem('Invalid event.')
        res.status(204).end()
      },
    )
}
export function integrationApi(app: Express, db: Store, demo: boolean, secret = process.env.PAYMENT_SECRET) {
  app.use('/api/integrations', (_, res, next) => {
    if (res.locals.role === 'engineer') throw new Problem('Accounts access needed.', 403)
    next()
  })
  app.get('/api/integrations', async (_, res) => {
    const rows = await db.transaction((q) =>
      q(`SELECT j.seq,j.event AS envelope,o.target,o.attempts,o.delivered,o.retry_at
 FROM journal j LEFT JOIN outbox o USING(seq) ORDER BY j.seq DESC,o.target LIMIT 100`),
    )
    res.json({
      rows,
      targets: destinations(demo),
      inbound: demo ? sandbox(demo) : !!secret,
    })
  })
  app.post('/api/integrations/retry', async (req, res) => {
    if (res.locals.role !== 'owner') throw new Problem('Owner approval required.', 403)
    const { seq, target } = z
      .object({ seq: z.coerce.number().int().positive(), target: z.enum(['kafka', 'webhook', 'sandbox']) })
      .parse(req.body)
    const rows = await db.transaction((q) =>
      q(
        'UPDATE outbox SET attempts=0,retry_at=now() WHERE seq=$1 AND target=$2 AND delivered IS NULL AND attempts>=8 RETURNING seq',
        [seq, target],
      ),
    )
    if (!rows.length) throw new Problem('Only failed deliveries can be retried.', 409)
    res.json({ queued: true })
  })
  if (sandbox(demo))
    app.post('/api/integrations/sample', async (req, res) => {
      const { project, invoice } = z.object({ project: z.string(), invoice: z.string() }).parse(req.body)
      const id = randomUUID()
      const raw = JSON.stringify({
        eventId: id,
        project,
        invoice,
        amountPaise: 10000,
        currency: 'INR',
        reference: 'TEST-' + id.slice(0, 8),
      })
      const ts = String(Math.floor(Date.now() / 1000))
      res.json(await settle(db, true, raw, ts, sign(raw, sandboxKey, ts), sandboxKey))
    })
}
export function startReceiver(db: Store, port: number) {
  let busy = false
  const timer = setInterval(async () => {
    if (busy) return
    busy = true
    try {
      await dispatch(db, ['sandbox'], async (_, event) =>
        deliver('http://127.0.0.1:' + port + '/integrations/test-receiver', sandboxKey, event),
      )
    } catch {
      console.warn('Test receiver paused')
    } finally {
      busy = false
    }
  }, 750)
  return () => clearInterval(timer)
}
