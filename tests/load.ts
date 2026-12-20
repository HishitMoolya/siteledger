// Only run against a disposable test ledger. Writes fictional costs.
import { once } from 'node:events'
import { randomUUID } from 'node:crypto'
import assert from 'node:assert/strict'
import { openStore } from '../server/store'
import { createApp } from '../server/app'
import { demos } from '../src/domain'
const db = await openStore(process.env.TEST_DATABASE_URL, 'memory://', true)
const server = createApp(db, true).listen(0, '127.0.0.1')
await once(server, 'listening')
try {
  const address = server.address()
  if (!address || typeof address === 'string') throw Error()
  const base = 'http://127.0.0.1:' + address.port + '/api/'
  const headers = { 'X-SiteLedger': '1', 'Content-Type': 'application/json', Cookie: '' }
  const login = await fetch(base + 'login', {
    headers,
    method: 'POST',
    body: JSON.stringify({ role: 'owner', password: demos.owner }),
  })
  assert.equal(login.status, 200)
  headers.Cookie = login.headers.get('set-cookie')!.split(';')[0]
  const { version, projects } = await db.read()
  const [a, b] = projects.filter((p) => p.bills.length)
  const times = await Promise.all(
    Array.from({ length: 50 }, async () => {
      const start = performance.now()
      const res = await fetch(base + 'state', { headers })
      assert.equal((await res.json()).state.version, version)
      return performance.now() - start
    }),
  )
  const send = async (project: string, requestId: string) => {
    const body = JSON.stringify({
      version,
      requestId,
      data: {
        type: 'expense',
        project,
        vendor: 'Load test',
        note: 'Travel',
        reference: requestId,
        amount: 100,
      },
    })
    const r = await fetch(base + 'command', { headers, method: 'POST', body })
    await r.json()
    return r.status
  }
  const same = randomUUID()
  const results = await Promise.all([
    ...Array.from({ length: 16 }, () => send(a.id, same)),
    send(b.id, randomUUID()),
  ])
  assert.ok(results.every((r) => r === 200))
  assert.equal(await send(a.id, randomUUID()), 409)
  const final = await db.read()
  assert.equal(final.version, version + 2)
  assert.equal(final.projects.flatMap((p) => p.expenses).filter((e) => e.reference === same).length, 1)
  console.log(
    process.env.TEST_DATABASE_URL ? 'PostgreSQL' : 'SQLite',
    '50 concurrent authenticated reads p95',
    Math.ceil(times.sort((a, b) => a - b)[47]),
    'ms. 16 retries, one independent site, two committed entries and one stale edit rejected.',
  )
} finally {
  server.close()
  await db.close()
}
