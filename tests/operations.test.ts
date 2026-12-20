import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { once } from 'node:events'
import { apply, command, demos, totals, today, type Command } from '../src/domain'
import { fixture } from '../src/seed'
import { createApp } from '../server/app'
import { openStore } from '../server/store'
import { dispatch } from '../server/delivery'

test('Order approval reserves funds, delivery posts costs exactly once, usage cannot overdraw', () => {
  const s = fixture(),
    p = s.projects.find((x) => totals(x).contract)!
  const project = p.id,
    order = p.orders.find((o) => o.status === 'Requested')!,
    ref = order.id
  const before = totals(p)
  assert.throws(() => apply(s, 'engineer', { type: 'approve', project, ref }), /role/)
  assert.throws(
    () => apply(s, 'engineer', { type: 'receive', project, ref, qty: order.qty, reference: 'T-1' }),
    /changed/,
  )
  apply(s, 'owner', { type: 'approve', project, ref })
  assert.equal(totals(p).available, before.available - order.amount)
  apply(s, 'engineer', { type: 'receive', project, ref, qty: order.qty, reference: 'T-1' })
  assert.equal(totals(p).committed, before.committed)
  assert.equal(totals(p).spent, before.spent + order.amount)
  assert.throws(
    () => apply(s, 'owner', { type: 'receive', project, ref, qty: order.qty, reference: 'T-1' }),
    /changed/,
  )
  assert.throws(
    () => apply(s, 'engineer', { type: 'use', project, ref, qty: order.qty + 1, note: 'test' }),
    /stock/,
  )
  apply(s, 'engineer', {
    type: 'request',
    project,
    qty: 1,
    item: 'Steel',
    unit: 'lot',
    rate: before.available,
    vendor: 'Supplier',
  })
  assert.throws(() => apply(s, 'owner', { type: 'approve', project, ref: p.orders[0].id }), /budget/)
})
test('Collections cannot be duplicated, exceed balance or exceed accepted contract', () => {
  const s = fixture(),
    p = s.projects.find((x) => totals(x).due)!,
    project = p.id
  const payment = { type: 'pay', project, amount: 1200, ref: p.bills[0].id, reference: 'BANK-1' } as const
  apply(s, 'accounts', payment)
  assert.throws(() => apply(s, 'accounts', { ...payment, reference: 'bank-1' }), /already/)
  assert.throws(() => apply(s, 'accounts', { ...payment, amount: totals(p).due + 1 }), /balance/)
  assert.throws(
    () =>
      apply(s, 'accounts', { type: 'bill', project, amount: totals(p).contract, note: 'work', due: today() }),
    /unbilled/,
  )
  assert.equal(command.safeParse({ ...payment, amount: 0.1 }).success, false)
  assert.equal(command.safeParse({ ...payment, role: 'owner' }).success, false)
})
const create: Command = {
  type: 'create',
  name: 'Test ' + randomUUID(),
  budget: 50000,
  location: 'Nerul',
  client: 'Client',
  followup: today(),
  deadline: today(90),
}
test('Database concurrency, request replay, rollback and event delivery', async (t) => {
  const db = await openStore(process.env.TEST_DATABASE_URL, 'memory://', true)
  t.after(() => db.close())
  const { version } = await db.read(),
    id = randomUUID()
  const outcomes = await Promise.allSettled([
    db.write('owner', create, version, id, ['kafka', 'webhook']),
    db.write('owner', create, version, id + 'b', ['kafka', 'webhook']),
  ])
  assert.equal(outcomes.filter((x) => x.status === 'fulfilled').length, 1)
  const winner = outcomes[0].status === 'fulfilled' ? id : id + 'b'
  assert.equal((await db.write('owner', create, version, winner, [])).version, version + 1)
  await assert.rejects(db.write('owner', { ...create, name: 'Changed' }, version, winner, []), /already used/)
  await assert.rejects(db.write('owner', create, version, randomUUID(), []), /Refresh/)
  assert.equal(
    await dispatch(db, ['webhook'], async () => {
      throw Error('timeout')
    }),
    true,
  )
  assert.equal(await dispatch(db, ['webhook'], async () => {}), false)
  const sent: any[] = []
  assert.equal(
    await dispatch(db, ['kafka'], async (_, e) => {
      sent.push(e)
    }),
    true,
  )
  assert.deepEqual(sent[0].data.command, create)
  assert.equal(await dispatch(db, ['kafka'], async () => {}), false)
  await db.transaction((q) => q('UPDATE outbox SET retry_at=now() WHERE seq=$1', [version + 1]))
  assert.equal(
    await dispatch(db, ['webhook'], async (_, e) => {
      sent.push(e)
    }),
    true,
  )
  assert.equal(sent[1].id, sent[0].id)
})
test('Session cookies, permissions, logout and instrumentation', async (t) => {
  const db = await openStore(undefined, 'memory://', true)
  const app = createApp(db, true).listen(0, '127.0.0.1')
  await once(app, 'listening')
  t.after(async () => {
    app.close()
    await db.close()
  })
  const addr = app.address()
  if (!addr || typeof addr === 'string') throw Error('No port')
  const root = 'http://127.0.0.1:' + addr.port
  let cookie = ''
  const send = (path: string, data?: unknown) =>
    fetch(root + '/api/' + path, {
      method: data ? 'POST' : 'GET',
      headers: { cookie, 'Content-Type': 'application/json', 'X-SiteLedger': '1' },
      body: JSON.stringify(data),
    })
  assert.equal((await (await send('state')).json()).state, null)
  assert.equal((await send('command', {})).status, 401)
  assert.equal((await send('login', { role: 'engineer', password: demos.owner })).status, 401)
  for (const role of ['engineer', 'owner', 'accounts'] as const) {
    const response = await send('login', { role, password: demos[role] })
    assert.equal(response.status, 200)
    const header = response.headers.get('set-cookie')!
    assert.match(header, /HttpOnly/)
    cookie = header.split(';')[0]
    const result = await (await send('state')).json()
    assert.equal(result.role, role)
    assert.equal(
      (
        await send('command', {
          version: result.state.version,
          requestId: randomUUID(),
          data: create,
          role: 'owner',
        })
      ).status,
      role === 'owner' ? 200 : 403,
    )
    if (process.env.OCR_FIXTURE) {
      const photo = await fetch(root + '/api/ocr', {
        method: 'POST',
        headers: { cookie, 'Content-Type': 'image/png', 'X-SiteLedger': '1' },
        body: readFileSync(process.env.OCR_FIXTURE),
      })
      if (role === 'engineer') assert.equal(photo.status, 403)
      else assert.equal((await photo.json()).total, '1250.00')
    }
    await send('logout', {})
    assert.equal((await (await send('state')).json()).role, null)
  }
  assert.match(await (await fetch(root + '/metrics')).text(), /siteledger_saves_total\{action="create"\} 1/)
})
test('Production starts empty, rejects demo passwords and uses a secure cookie', async (t) => {
  const db = await openStore(undefined, 'memory://', false)
  t.after(() => db.close())
  assert.equal((await db.read()).projects.length, 0)
  const keys = ['OWNER_PASSWORD', 'ENGINEER_PASSWORD', 'ACCOUNTS_PASSWORD']
  const restore = keys.map((k) => process.env[k])
  t.after(() =>
    keys.forEach((k, i) => {
      if (restore[i] === undefined) delete process.env[k]
      else process.env[k] = restore[i]
    }),
  )
  for (const k of keys) process.env[k] = randomUUID()
  process.env.OWNER_PASSWORD = demos.owner
  assert.throws(() => createApp(db, false), /distinct/)
  process.env.OWNER_PASSWORD = randomUUID()
  const app = createApp(db, false).listen(0, '127.0.0.1')
  await once(app, 'listening')
  t.after(() => {
    app.close()
  })
  const addr = app.address()
  if (!addr || typeof addr === 'string') throw Error('No port')
  const root = 'http://127.0.0.1:' + addr.port
  const login = (password: string) =>
    fetch(root + '/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-SiteLedger': '1' },
      body: JSON.stringify({ role: 'owner', password }),
    })
  assert.equal((await login(demos.owner)).status, 401)
  assert.match((await login(process.env.OWNER_PASSWORD)).headers.get('set-cookie')!, /Secure/)
  assert.equal((await fetch(root + '/metrics')).status, 403)
})

test('ERP accepts signed payments once and rejects tampering and conflicting event IDs', async (t) => {
  const db = await openStore(undefined, 'memory://', false)
  const env = {
    OWNER_PASSWORD: randomUUID(),
    ENGINEER_PASSWORD: randomUUID(),
    ACCOUNTS_PASSWORD: randomUUID(),
    PAYMENT_SECRET: randomUUID(),
  }
  const original = { ...process.env }
  Object.assign(process.env, env)
  const app = createApp(db, false).listen(0, '127.0.0.1')
  await once(app, 'listening')
  t.after(async () => {
    app.close()
    await db.close()
    for (const key of Object.keys(env)) {
      if (original[key] === undefined) delete process.env[key]
      else process.env[key] = original[key]
    }
  })
  const addr = app.address()
  if (!addr || typeof addr === 'string') throw Error('No port')
  const project = 'SL-001'
  const commands: Command[] = [
    create,
    { type: 'quote', project, lines: [{ description: 'Plinth', qty: 1, rate: 40000 }] },
    { type: 'accept', project, ref: 'QT-002' },
    { type: 'bill', project, note: 'Plinth', amount: 40000, due: today() },
  ]
  for (const [i, c] of commands.entries()) await db.write('owner', c, i, randomUUID(), [])
  const incoming = {
    eventId: 'settled-33',
    project,
    invoice: 'INV-004',
    reference: 'IN-33',
    currency: 'INR',
    amountPaise: 12000,
  }
  const ts = String(Math.floor(Date.now() / 1000))
  const { createHmac } = await import('node:crypto')
  const send = async (amountPaise: number, valid = true) => {
    const body = JSON.stringify({ ...incoming, amountPaise })
    const signature = createHmac('sha256', env.PAYMENT_SECRET)
      .update(ts + '.' + body)
      .digest('hex')
    return fetch('http://127.0.0.1:' + addr.port + '/integrations/v1/payments', {
      method: 'POST',
      body,
      headers: {
        'Content-Type': 'application/json',
        'X-SiteLedger-Timestamp': ts,
        'X-SiteLedger-Signature': valid ? signature : '0'.repeat(64),
      },
    })
  }
  assert.equal((await send(12000, false)).status, 401)
  assert.equal((await send(12000)).status, 200)
  assert.equal((await send(12000)).status, 200)
  assert.equal((await send(11000)).status, 409)
  const state = await db.read()
  assert.equal(state.version, 5)
  assert.equal(totals(state.projects[0]).due, 28000)
})
