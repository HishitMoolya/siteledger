import express, { type Request, type Response } from 'express'
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { spawn } from 'node:child_process'
import { Registry, Counter, Histogram, Gauge } from 'prom-client'
import { z } from 'zod'
import { command, roles, demos, Problem, type Role } from '../src/domain'
import { destinations, inbound, integrationApi } from './integration'
import type { Store } from './store'
const digest = (value: string) => createHash('sha256').update(value).digest()
const session = (r: Request) =>
  digest(r.headers.cookie?.match(/(?:^|; *)sl=([a-f0-9]{64})(?:;|$)/)?.[1] || '').toString('hex')
export function passwords(demo: boolean) {
  if (demo) return demos
  const p = {
    owner: process.env.OWNER_PASSWORD || '',
    engineer: process.env.ENGINEER_PASSWORD || '',
    accounts: process.env.ACCOUNTS_PASSWORD || '',
  }
  if (
    new Set(Object.values(p)).size !== 3 ||
    Object.values(p).some((v) => v.length < 16 || v.length > 256 || Object.values(demos).includes(v))
  )
    throw Error('Supply distinct private passwords of at least 16 characters.')
  return p
}
function ocr(input: Buffer) {
  return new Promise<string>((resolve, reject) => {
    const t = spawn('tesseract', ['stdin', 'stdout', '-l', 'eng'], {
      timeout: 20000,
      stdio: ['pipe', 'pipe', 'ignore'],
    })
    let text = ''
    t.stdout.on('data', (b) => {
      text += b
      if (text.length > 60000) t.kill()
    })
    t.stdin.on('error', () => {})
    t.on('error', () =>
      reject(new Problem('Install Tesseract with English data or enter the bill manually.', 503)),
    )
    t.on('close', (code) =>
      code === 0 && text.trim()
        ? resolve(text.trim())
        : reject(new Problem('Unable to read this bill. Try a clearer photo.')),
    )
    t.stdin.end(input)
  })
}
export function createApp(db: Store, demo: boolean) {
  const keys = passwords(demo),
    app = express(),
    metrics = new Registry()
  const actions = new Counter({
    name: 'siteledger_saves_total',
    help: 'Accepted save requests',
    labelNames: ['action'],
    registers: [metrics],
  })
  const time = new Histogram({
    name: 'siteledger_request_seconds',
    help: 'API request time',
    registers: [metrics],
  })
  const backlog = new Gauge({
    name: 'siteledger_pending_deliveries',
    help: 'Undelivered events',
    registers: [metrics],
  })
  const dead = new Gauge({
    name: 'siteledger_failed_deliveries',
    help: 'Deliveries out of retries',
    registers: [metrics],
  })
  app.disable('x-powered-by')
  app.use((req, res, next) => {
    res
      .set('X-Content-Type-Options', 'nosniff')
      .set('Referrer-Policy', 'no-referrer')
      .set(
        'Content-Security-Policy',
        "default-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' data:; object-src 'none'; frame-ancestors 'none'; base-uri 'none'",
      )
    next()
  })
  inbound(app, db, demo)
  app.get('/health', async (_, res) => {
    await db.transaction((q) => q('SELECT 1'))
    res.json({ ok: true })
  })
  app.get('/metrics', async (req, res) => {
    if (
      !demo &&
      (!process.env.METRICS_TOKEN || req.headers.authorization !== 'Bearer ' + process.env.METRICS_TOKEN)
    )
      throw new Problem('Metrics access denied', 403)
    const [counts] = await db.transaction((q) =>
      q(
        'SELECT count(*) as pending,count(*) FILTER(WHERE attempts>=8) as failed FROM outbox WHERE delivered IS NULL',
      ),
    )
    backlog.set(+counts.pending)
    dead.set(+counts.failed)
    res.type(metrics.contentType).send(await metrics.metrics())
  })
  app.use(
    '/api',
    (req, res, next) => {
      const stop = time.startTimer()
      res.once('finish', () => stop())
      res.set('Cache-Control', 'no-store')
      if (
        req.method !== 'GET' &&
        (req.get('X-SiteLedger') !== '1' ||
          (req.headers.origin &&
            (!URL.canParse(req.headers.origin) || new URL(req.headers.origin).host !== req.headers.host)))
      )
        throw new Problem('Use the SiteLedger dashboard.', 403)
      next()
    },
    express.json({ limit: '100kb' }),
  )
  const attempts = new Map<string, { count: number; end: number }>()
  app.post('/api/login', async (req, res) => {
    const { role, password } = z
      .object({ role: z.enum(roles), password: z.string().max(256) })
      .parse(req.body)
    const key = req.ip + role,
      now = Date.now()
    const a = attempts.get(key) || { count: 0, end: now + 60000 }
    if (a.end < now) {
      a.count = 0
      a.end = now + 60000
    }
    if (a.count >= 10) throw new Problem('Too many attempts. Try again in a minute.', 429)
    if (!timingSafeEqual(digest(password), digest(keys[role]))) {
      a.count++
      attempts.set(key, a)
      throw new Problem('Check your role and password.', 401)
    }
    attempts.delete(key)
    const raw = randomBytes(32).toString('hex')
    await db.transaction(async (q) => {
      await q('DELETE FROM sessions WHERE expires<=now() OR token=$1', [session(req)])
      await q("INSERT INTO sessions VALUES($1,$2,now()+interval '8 hours')", [
        digest(raw).toString('hex'),
        role,
      ])
    })
    res
      .cookie('sl', raw, {
        httpOnly: true,
        secure: !demo || process.env.RENDER === 'true',
        sameSite: 'strict',
        maxAge: 28800000,
        path: '/',
      })
      .json({ role })
  })
  app.post('/api/logout', async (req, res) => {
    await db.transaction((q) => q('DELETE FROM sessions WHERE token=$1', [session(req)]))
    res.clearCookie('sl', { path: '/' }).json({ ok: true })
  })
  app.use('/api', async (req, res, next) => {
    const [s] = await db.transaction((q) =>
      q('SELECT actor FROM sessions WHERE token=$1 AND expires>now()', [session(req)]),
    )
    res.locals.role = s?.actor
    if (!s && req.path !== '/state') throw new Problem('Sign in again.', 401)
    next()
  })
  integrationApi(app, db, demo)
  app.get('/api/state', async (_, res) =>
    res.json({ demo, role: res.locals.role || null, state: res.locals.role ? await db.read() : null }),
  )
  app.post('/api/command', async (req, res) => {
    const { data, version, requestId } = z
      .object({ data: command, version: z.number().int().nonnegative(), requestId: z.uuid() })
      .parse(req.body)
    const state = await db.write(res.locals.role as Role, data, version, requestId, destinations(demo))
    actions.inc({ action: data.type })
    res.json({ state })
  })
  app.post('/api/ocr', express.raw({ type: ['image/png', 'image/jpeg'], limit: '4mb' }), async (req, res) => {
    if (res.locals.role === 'engineer') throw new Problem('Accounts access needed.', 403)
    if (
      !Buffer.isBuffer(req.body) ||
      !['89504e47', 'ffd8ff'].some((p) => req.body.subarray(0, 4).toString('hex').startsWith(p))
    )
      throw new Problem('Choose a PNG or JPEG.')
    const text = await ocr(req.body)
    const total = text
      .match(
        /(?:grand total|amount due|(?<!sub )\btotal)\s*[:₹\s]*(?:INR|Rs\.?)?\s*([\d,]+(?:\.\d{1,2})?)/i,
      )?.[1]
      .replaceAll(',', '')
    res.json({ text, total })
  })
  app.use(express.static('dist'))
  app.use((err: any, _: Request, res: Response, _next: express.NextFunction) => {
    const status =
      err instanceof Problem
        ? err.status
        : err instanceof z.ZodError || err.status === 400
          ? 400
          : err.status === 413
            ? 413
            : 500
    if (status === 500) console.error(err.message)
    res.status(status).json({
      error:
        err instanceof Problem
          ? err.message
          : status === 413
            ? 'Use a smaller file.'
            : status === 400
              ? 'Check the required fields, dates and positive amounts.'
              : 'Unable to complete the request. Refresh and try again.',
    })
  })
  return app
}
