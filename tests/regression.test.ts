import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID, scryptSync } from 'node:crypto'
import { once } from 'node:events'
import { apply, payables, totals, today, type Command } from '../src/domain'
import { fixture } from '../src/seed'
import { openStore } from '../server/store'
import { extractTotal } from '../server/ocr'
import { tenantRouter } from '../server/tenants'
import { zoho } from '../server/zoho'
import { cloudSnapshot } from '../server/cloud'
import { request } from 'node:http'

test('Prefer final totals and reject uncertain scans', () => {
  assert.equal(extractTotal('Total 400\nGST 72\nGrand Total: ₹472.00'), '472.00')
  assert.equal(extractTotal('Total 100\nTotal 200'), undefined)
  assert.equal(extractTotal('Grand Total INR 1,23,456.75'), '123456.75')
  assert.equal(extractTotal('Invoice total unreadable\nTotal 100'), undefined)
})
test('Received orders, vendor bills, budget, crew balances and handover', () => {
  const s = fixture(),
    [, p, b] = s.projects,
    project = p.id
  const cost = {
    type: 'expense',
    project,
    vendor: 'Western Cement',
    reference: project + '-cement',
    amount: 200,
    note: 'direct',
  } as const
  assert.throws(() => apply(s, 'accounts', cost), /already/)
  assert.throws(
    () => apply(s, 'accounts', { ...cost, project: b.id, vendor: '  WESTERN  cement ' }),
    /already/,
  )
  assert.throws(() => apply(s, 'accounts', { ...cost, reference: p.orders[0].id }), /already/)
  assert.throws(
    () => apply(s, 'accounts', { ...cost, reference: 'direct-1', amount: totals(p).available + 1 }),
    /budget/,
  )
  const order = p.orders.find((o) => o.status === 'Ordered')!,
    before = totals(p)
  const receipt = { type: 'receive', project, ref: order.id, qty: 2, reference: 'mix-1' } as const
  apply(s, 'engineer', receipt)
  assert.equal(totals(p).available, before.available)
  assert.equal(totals(p).spent, before.spent + 2 * order.rate)
  assert.throws(() => apply(s, 'engineer', receipt), /already/)
  assert.throws(() => apply(s, 'engineer', { ...receipt, reference: 'mix-2', qty: order.qty }), /quantity/)
  apply(s, 'engineer', { ...receipt, reference: 'mix-2', qty: order.qty - 2 })
  const wage = {
    type: 'labour',
    day: today(),
    project,
    vendor: 'Crew',
    reference: 'wage-1',
    crew: 5,
    rate: 90000,
  } as const
  apply(s, 'accounts', wage)
  assert.throws(() => apply(s, 'accounts', { ...wage, reference: 'wage-2' }), /already/)
  const pay = { type: 'payout', project, reference: 'wire', ref: p.labour![0].id, amount: 400000 } as const
  apply(s, 'accounts', pay)
  assert.equal(payables(p).find((r) => r.id === pay.ref)?.balance, 50000)
  assert.throws(() => apply(s, 'accounts', { ...pay, reference: 'wire-2' }), /balance/)
  apply(s, 'owner', { type: 'boq', project, item: 'Tile', unit: 'm2', rate: 900, qty: 30 })
  const measurement = { type: 'measured', project, ref: p.boq![0].id, qty: 16, note: 'Room' } as const
  apply(s, 'engineer', measurement)
  assert.throws(() => apply(s, 'engineer', measurement), /exceeds/)
  const close = { type: 'close', project, note: 'Ready' } as const
  assert.throws(() => apply(s, 'owner', close), /Finish/)
  apply(s, 'engineer', { type: 'log', project, note: 'Done', contractor: 'Crew', crew: 5, progress: 100 })
  assert.throws(() => apply(s, 'owner', close), /open orders/)
  for (const o of p.orders.filter((x) => x.status === 'Requested'))
    apply(s, 'owner', { type: 'reject', project, ref: o.id })
  apply(s, 'owner', close)
  assert.throws(() => apply(s, 'engineer', measurement), /closed/)
  apply(s, 'accounts', { ...pay, amount: 50000, reference: 'wire-2' })
})

test('Lost HTTPS acknowledgement restores the journal and a retry cannot double-charge', async (t) => {
  let revision = 0,
    snapshot = {},
    drop = true
  const fake: typeof fetch = async (url, opts) => {
    if (opts?.method === 'PATCH') {
      if (!String(url).includes('revision=eq.' + revision)) return Response.json([])
      ;({ revision, snapshot } = JSON.parse(String(opts.body)))
      if (drop) {
        drop = false
        throw Error('Lost response')
      }
    }
    return Response.json([{ revision, snapshot }])
  }
  const open = () =>
    openStore(
      undefined,
      'memory://',
      true,
      cloudSnapshot('https://test.supabase.co', 'public', 'a'.repeat(32), fake),
    )
  const first = await open(),
    other = await open()
  t.after(() => Promise.all([first.close(), other.close()]).then(() => {}))
  const { projects, version } = await first.read(),
    id = randomUUID()
  const c: Command = {
    type: 'labour',
    day: today(),
    project: projects[1].id,
    vendor: 'Crew',
    reference: 'wage-1',
    crew: 5,
    rate: 90000,
  }
  await assert.rejects(first.write('accounts', c, version, id, ['sandbox']), /Lost response/)
  assert.equal((await first.write('accounts', c, version, id, ['sandbox'])).version, version + 1)
  await assert.rejects(other.write('accounts', c, version, randomUUID(), []), /Cloud state/)
  assert.equal((await other.read()).projects[1].labour?.length, 1)
  const restart = await open()
  t.after(() => restart.close())
  assert.equal((await restart.read()).version, version + 1)
  const [row] = await restart.transaction((q) => q('SELECT event FROM journal'))
  assert.equal(row.event.data.entries[0].debit, 450000)
  assert.equal((await restart.transaction((q) => q('SELECT * FROM outbox'))).length, 1)
  assert.equal((await restart.write('accounts', c, version, id, [])).version, version + 1)
  assert.equal(revision, 1)
})
test('Named staff can only access assigned projects and their own tenant', async (t) => {
  const password = randomUUID(),
    salt = 'a'.repeat(32),
    hash = scryptSync(password, salt, 64).toString('hex')
  const site = fixture().projects[1].id
  const staff = [
    { id: 'lead', role: 'owner', salt, hash },
    { id: 'staff1', role: 'engineer', sites: [site], salt, hash },
  ]
  const tenants = ['a.example', 'b.example'].map((host) => ({
    host,
    databaseUrl: 'postgres://localhost/' + host,
    staff,
  }))
  const { app, close } = await tenantRouter(tenants, () => openStore(undefined, 'memory://', true))
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(async () => {
    server.close()
    await close()
  })
  const addr = server.address()
  if (!addr || typeof addr === 'string') throw Error()
  let cookie = ''
  function call(host: string, path: string, data?: any) {
    return new Promise<any>((resolve, reject) => {
      const req = request(
        {
          hostname: '127.0.0.1',
          port: (addr as any).port,
          path: '/api/' + path,
          method: data ? 'POST' : 'GET',
          headers: { Host: host, Cookie: cookie, 'X-SiteLedger': '1', 'Content-Type': 'application/json' },
        },
        (res) => {
          let body = ''
          res.on('data', (buf) => (body += buf))
          res.on('end', () => {
            if (res.headers['set-cookie']) cookie = res.headers['set-cookie'][0].split(';')[0]
            resolve({ code: res.statusCode, ...(res.statusCode === 200 ? JSON.parse(body) : {}) })
          })
        },
      )
      req.on('error', reject)
      req.end(data ? JSON.stringify(data) : undefined)
    })
  }
  assert.equal((await call('c.example', 'state')).code, 404)
  assert.equal(
    (await call('a.example', 'login', { username: 'staff1', password, role: 'owner' })).role,
    'engineer',
  )
  assert.equal((await call('b.example', 'state')).role, null)
  assert.equal((await call('a.example', 'integrations')).code, 403)
  const { state } = await call('a.example', 'state')
  assert.equal(state.projects.length, 1)
  const save = (project: string) =>
    call('a.example', 'command', {
      version: state.version,
      requestId: randomUUID(),
      data: { type: 'log', project, note: 'Inspection', progress: 97, crew: 3, contractor: 'Crew' },
    })
  assert.equal((await save('SL-001')).code, 403)
  const after = await save(site)
  assert.equal(after.code, 200)
  for (const view of [state, after.state]) {
    assert.equal(view.projects[0].budget, 0)
    assert.equal(view.projects[0].bills.length, 0)
    assert.equal(view.projects[0].orders[0].rate, 0)
    assert.equal(
      view.events.some((e: any) => e.action === 'pay' || e.project !== site),
      false,
    )
  }
  assert.equal(after.state.events[0].actor, 'staff1')
})
test('Zoho invoice comparison refreshes OAuth once and refuses wrong currencies and ambiguous matches', async () => {
  let calls = 0,
    tokens = 0
  const bill = fixture().projects[1].bills[0]
  const invoice = {
    invoice_number: 'A/1',
    status: 'sent',
    total: bill.amount / 100,
    balance: (bill.amount - bill.paid) / 100,
    currency_code: 'INR',
  }
  const invoices = [invoice]
  const compare = zoho(
    {
      ZOHO_CLIENT_ID: 'id',
      ZOHO_CLIENT_SECRET: 'secret',
      ZOHO_REFRESH_TOKEN: 'token',
      ZOHO_ORGANIZATION_ID: '123',
    },
    async (url, opts) => {
      if (String(url).includes('accounts.zoho.in'))
        return Response.json({ access_token: 'mock' + ++tokens, expires_in: 3600 })
      assert.equal((opts?.headers as any).Authorization, 'Zoho-oauthtoken mock' + tokens)
      assert.equal(new URL(String(url)).searchParams.get('invoice_number'), 'A/1')
      assert.equal(opts?.method ?? 'GET', 'GET')
      if (!calls++) return new Response('', { status: 401 })
      return Response.json({ code: 0, invoices })
    },
  )!
  assert.equal((await compare(bill, 'A/1')).match, true)
  invoice.balance += 0.01
  assert.equal((await compare(bill, 'A/1')).match, false)
  assert.equal(tokens, 2)
  invoice.currency_code = 'USD'
  await assert.rejects(compare(bill, 'A/1'), /INR/)
  invoices.push(invoice)
  await assert.rejects(compare(bill, 'A/1'), /unique/)
})
