import { z } from 'zod'
export const roles = ['owner', 'engineer', 'accounts'] as const
export type Role = (typeof roles)[number]
export const names = { owner: 'Business owner', engineer: 'Site engineer', accounts: 'Accounts' }
export const demos = { owner: 'BuildOwner26!', engineer: 'BuildSite26!', accounts: 'BuildBooks26!' }
export const labels = {
  create: 'New enquiry',
  quote: 'Create quotation',
  accept: 'Accept quote',
  decline: 'Decline quote',
  request: 'Request materials',
  approve: 'Approve order',
  reject: 'Reject order',
  receive: 'Receive delivery',
  use: 'Issue stock',
  log: 'Add site entry',
  expense: 'Record expense',
  bill: 'Raise invoice',
  pay: 'Record payment',
  boq: 'Add BOQ item',
  measured: 'Measure work',
  labour: 'Record labour',
  payout: 'Pay supplier',
  close: 'Close site',
}
export type Action = keyof typeof labels
const permissions: Record<Role, Action[]> = {
  owner: Object.keys(labels) as Action[],
  engineer: ['request', 'receive', 'use', 'log', 'measured'],
  accounts: ['quote', 'expense', 'bill', 'pay', 'payout', 'labour'],
}
export const allowed = (role: Role, action: Action) => permissions[role].includes(action)
const text = z.string().trim().min(1).max(160)
const date = z.iso.date()
const qty = z.number().int().positive().max(10000000)
// All stored money is in paise. User-facing inputs are rupees.
const money = z.number().int().positive().max(1000000000000)
const at = { project: text }
const ref = { ...at, ref: text }
const cmd = <T extends Action, S extends z.ZodRawShape>(type: T, fields: S) =>
  z.strictObject({ type: z.literal(type), ...fields })
export const command = z.discriminatedUnion('type', [
  cmd('create', { name: text, client: text, location: text, budget: money, deadline: date, followup: date }),
  cmd('quote', {
    ...at,
    lines: z
      .array(z.object({ description: text, qty, rate: money }))
      .min(1)
      .max(40),
  }),
  cmd('accept', ref),
  cmd('decline', ref),
  cmd('request', { ...at, item: text, unit: text, qty, rate: money, vendor: text }),
  cmd('approve', ref),
  cmd('reject', ref),
  cmd('receive', { ...ref, reference: text, qty }),
  cmd('use', { ...ref, qty, note: text }),
  cmd('log', {
    ...at,
    note: z.string().trim().min(1).max(1500),
    crew: z.number().int().min(0).max(10000),
    progress: z.number().int().min(0).max(100),
    contractor: text,
  }),
  cmd('expense', { ...at, note: text, vendor: text, reference: text, amount: money }),
  cmd('bill', { ...at, note: text, due: date, amount: money }),
  cmd('boq', { ...at, item: text, unit: text, qty, rate: money }),
  cmd('measured', { ...ref, qty, note: text }),
  cmd('labour', { ...at, vendor: text, day: date, crew: qty, rate: money, reference: text }),
  cmd('payout', { ...ref, amount: money, reference: text }),
  cmd('close', { ...at, note: text }),
  cmd('pay', { ...ref, reference: text, amount: money }),
])
export type Command = z.infer<typeof command>
type Fields<T> = Omit<Extract<Command, { type: T }>, 'type' | 'project'> & { id: string; created: string }
export type Quote = Fields<'quote'> & { status: 'Pending' | 'Accepted' | 'Declined'; amount: number }
export type Order = Fields<'request'> & {
  status: 'Requested' | 'Ordered' | 'Received' | 'Rejected'
  amount: number
  received?: number
  used: number
}
export type Bill = Fields<'bill'> & { paid: number }
export type Project = Fields<'create'> & {
  activated?: boolean
  closed?: { created: string; note: string }
  boq?: Fields<'boq'>[]
  measured?: Fields<'measured'>[]
  labour?: (Fields<'labour'> & { amount: number })[]
  receipts?: (Fields<'receive'> & { amount: number; vendor: string })[]
  payouts?: Fields<'payout'>[]
  quotes: Quote[]
  orders: Order[]
  issues: Fields<'use'>[]
  logs: Fields<'log'>[]
  expenses: Fields<'expense'>[]
  bills: Bill[]
  payments: Fields<'pay'>[]
}
export type EventRow = {
  id: number
  role: Role
  actor?: string
  project: string
  action: Action
  summary: string
  created: string
}
export type State = { version: number; projects: Project[]; events: EventRow[] }
export function empty(): State {
  return { version: 0, projects: [], events: [] }
}
export const sum = (rows: { amount: number }[]) => rows.reduce((n, r) => n + r.amount, 0)
export const activated = (p: Project) => p.activated ?? p.quotes.some((q) => q.status === 'Accepted')
export const received = (o: Order) => o.received ?? (o.status === 'Received' ? o.qty : 0)
export const measured = (p: Project, id: string) =>
  (p.measured || []).filter((m) => m.ref === id).reduce((a, m) => a + m.qty, 0)
export function payables(p: Project) {
  const lines = [
    ...p.expenses,
    ...(p.labour || []).map((l) => ({ ...l, note: l.crew + ' workers · ' + l.day })),
    ...(p.receipts || []).map((r) => ({
      ...r,
      note: r.ref + ' · ' + (p.orders.find((x) => x.id === r.ref)?.item || 'Delivery'),
    })),
    ...p.orders
      .filter((o) => o.status === 'Received' && !p.receipts?.some((r) => r.ref === o.id))
      .map((o) => ({ ...o, reference: o.id, note: o.item })),
  ]
  return lines.map((l) => ({
    ...l,
    balance: l.amount - sum((p.payouts || []).filter((a) => a.ref === l.id)),
  }))
}
export function totals(p: Project) {
  const spent = sum(payables(p))
  const committed = p.orders
    .filter((o) => o.status === 'Ordered')
    .reduce((a, o) => a + (o.qty - received(o)) * o.rate, 0)
  const contract = p.quotes.find((q) => q.status === 'Accepted')?.amount || 0
  const billed = sum(p.bills),
    paid = sum(p.payments)
  return {
    contract,
    payable: spent - sum(p.payouts || []),
    spent,
    committed,
    paid,
    billed,
    due: billed - paid,
    available: p.budget - spent - committed,
    progress: p.logs[0]?.progress || 0,
  }
}
export class Problem extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message)
  }
}
function check(ok: unknown, message: string): asserts ok {
  if (!ok) throw new Problem(message)
}
function find<T extends { id: string }>(rows: T[], id: string) {
  const r = rows.find((x) => x.id === id)
  check(r, 'Record not found. Refresh the project.')
  return r
}
function amount(value: number) {
  check(Number.isSafeInteger(value) && value <= 1e12, 'Total exceeds the supported range.')
  return value
}
const code = (prefix: string, n: number) => prefix + '-' + String(n).padStart(3, '0')
export const key = (s: string) => s.trim().toLowerCase()
export function conflicts(s: State, c: Command, version: number) {
  return (
    version !== s.version &&
    (version > s.version ||
      c.type === 'create' ||
      s.events.some((e) => e.project === c.project && e.id > version))
  )
}
const normalize = (s: string) => key(s).normalize('NFKC').replace(/\s+/g, ' ')
function checkVendor(s: State, vendor: string, reference: string) {
  const v = normalize(vendor),
    r = normalize(reference)
  check(
    !/^po-\d+$/i.test(r),
    'A purchase order is already costed on receipt. Use a separate supplier bill number.',
  )
  check(
    !s.projects.some((p) =>
      payables(p).some((x) => normalize(x.vendor) === v && normalize(x.reference) === r),
    ),
    'Supplier invoice already recorded. Check all sites.',
  )
}
function checkBank(s: State, ref: string) {
  check(
    !s.projects.some((a) =>
      [...a.payments, ...(a.payouts || [])].some((x) => normalize(x.reference) === normalize(ref)),
    ),
    'Payment reference already used.',
  )
}
export function apply(s: State, role: Role, c: Command, created = new Date().toISOString()) {
  if (!allowed(role, c.type)) throw new Problem('This action needs a different role.', 403)
  const id = s.version + 1
  const record = { id: code('ID', id), created }
  let project = '',
    summary = ''
  if (c.type === 'create') {
    check(!s.projects.some((p) => key(p.name) === key(c.name)), 'Choose a unique site name.')
    project = code('SL', s.projects.length + 1)
    const { type, ...fields } = c
    s.projects.unshift({
      ...fields,
      id: project,
      created,
      orders: [],
      issues: [],
      quotes: [],
      logs: [],
      expenses: [],
      bills: [],
      payments: [],
    })
    summary = 'Enquiry from ' + c.client
  } else {
    const p = find(s.projects, c.project)
    project = p.id
    const t = totals(p)
    if (!['quote', 'accept', 'decline'].includes(c.type))
      check(t.contract, 'Accept a quotation to activate this site.')
    if (p.closed)
      check(['pay', 'payout', 'bill'].includes(c.type), 'This site is closed for operational changes.')
    if (t.progress === 100)
      check(!['log', 'request', 'boq'].includes(c.type), 'Site work is complete. Review handover.')
    switch (c.type) {
      case 'quote': {
        check(
          !p.quotes.some((q) => q.status !== 'Declined'),
          'Resolve the current quote first. Each site supports one accepted contract.',
        )
        const total = amount(c.lines.reduce((a, l) => a + l.qty * l.rate, 0))
        p.quotes.unshift({ ...record, id: code('QT', id), lines: c.lines, amount: total, status: 'Pending' })
        summary = code('QT', id) + ' submitted for review'
        break
      }
      case 'accept':
      case 'decline': {
        const q = find(p.quotes, c.ref)
        check(q.status === 'Pending', 'This quote is already resolved.')
        q.status = c.type === 'accept' ? 'Accepted' : 'Declined'
        summary = q.id + ' · ' + q.status
        break
      }
      case 'request': {
        const { type, project: _, ...fields } = c
        p.orders.unshift({
          ...record,
          ...fields,
          id: code('PO', id),
          amount: amount(c.qty * c.rate),
          status: 'Requested',
          used: 0,
        })
        summary = code('PO', id) + ' · ' + c.item + ' requested'
        break
      }
      case 'approve':
      case 'reject':
      case 'receive': {
        const o = find(p.orders, c.ref)
        check(
          o.status === (c.type === 'receive' ? 'Ordered' : 'Requested'),
          'This order has already changed.',
        )
        if (c.type === 'approve')
          check(o.amount <= t.available, 'This order exceeds the remaining site budget.')
        if (c.type === 'receive') {
          checkVendor(s, o.vendor, c.reference)
          check(c.qty <= o.qty - received(o), 'Receipt exceeds the outstanding quantity.')
          o.received = received(o) + c.qty
          o.status = o.received === o.qty ? 'Received' : 'Ordered'
          ;(p.receipts ??= []).unshift({
            ...record,
            ref: o.id,
            reference: c.reference,
            qty: c.qty,
            vendor: o.vendor,
            amount: c.qty * o.rate,
          })
          summary = o.id + ' · Received ' + c.qty + ' ' + o.unit + ' of ' + o.item
          break
        }
        o.status = c.type === 'approve' ? 'Ordered' : 'Rejected'
        summary = o.id + ' · ' + o.item + ' · ' + o.status
        break
      }
      case 'use': {
        const o = find(p.orders, c.ref)
        check(c.qty <= received(o) - o.used, 'Insufficient received stock.')
        o.used += c.qty
        p.issues.unshift({ ...record, ref: o.id, qty: c.qty, note: c.note })
        summary = c.qty + ' ' + o.unit + ' of ' + o.item + ' issued · ' + c.note
        break
      }
      case 'log': {
        check(c.progress >= t.progress, 'Progress cannot be lower than the previous entry.')
        const { type, project: _, ...fields } = c
        p.logs.unshift({ ...record, ...fields })
        summary = c.progress + '% · ' + c.note.slice(0, 100)
        break
      }
      case 'close': {
        check(t.progress === 100, 'Finish site work before handover.')
        check(
          !p.orders.some((o) => ['Ordered', 'Requested'].includes(o.status)),
          'Resolve open orders before handover.',
        )
        p.closed = { created, note: c.note }
        summary = 'Site closed · ' + c.note
        break
      }
      case 'boq': {
        const total = amount(c.qty * c.rate)
        check(
          (p.boq || []).reduce((sum, l) => sum + l.qty * l.rate, 0) + total <= p.budget,
          'Planned costs exceed the site budget.',
        )
        const { type, project: _, ...line } = c
        ;(p.boq ??= []).push({ ...record, ...line })
        summary = 'BOQ · ' + c.item
        break
      }
      case 'measured': {
        const l = find(p.boq || [], c.ref)
        check(measured(p, c.ref) + c.qty <= l.qty, 'Measurement exceeds planned quantity.')
        ;(p.measured ??= []).unshift({ ...record, ref: c.ref, qty: c.qty, note: c.note })
        summary = l.item + ' · ' + c.qty + ' ' + l.unit + ' completed'
        break
      }
      case 'labour': {
        checkVendor(s, c.vendor, c.reference)
        check(c.day <= today(), 'Select today or an earlier work date.')
        check(
          !p.labour?.some((l) => normalize(l.vendor) === normalize(c.vendor) && l.day === c.day),
          'This crew has already been recorded for this date.',
        )
        const cost = amount(c.crew * c.rate)
        check(cost <= t.available, 'Labour exceeds the remaining site budget.')
        const { type, project: _, ...line } = c
        ;(p.labour ??= []).unshift({ ...record, ...line, amount: cost })
        summary = c.vendor + ' · ' + c.crew + ' workers · ' + c.day
        break
      }
      case 'payout': {
        const due = find(payables(p), c.ref)
        checkBank(s, c.reference)
        check(c.amount <= due.balance, 'Payment exceeds the supplier balance.')
        ;(p.payouts ??= []).unshift({ ...record, ref: c.ref, amount: c.amount, reference: c.reference })
        summary = due.vendor + ' · Payment ' + c.reference
        break
      }
      case 'expense': {
        checkVendor(s, c.vendor, c.reference)
        check(c.amount <= t.available, 'Expense exceeds the remaining site budget.')
        check(
          !p.orders.some(
            (o) =>
              received(o) > 0 &&
              normalize(o.vendor) === normalize(c.vendor) &&
              o.amount === c.amount &&
              normalize(o.item) === normalize(c.note),
          ),
          'This order is already costed on receipt.',
        )
        const { type, project: _, ...fields } = c
        p.expenses.unshift({ ...record, ...fields })
        summary = c.vendor + ' · ' + c.note
        break
      }
      case 'bill': {
        check(t.billed + c.amount <= t.contract, 'Invoice exceeds the unbilled contract value.')
        p.bills.unshift({
          ...record,
          id: code('INV', id),
          note: c.note,
          due: c.due,
          amount: c.amount,
          paid: 0,
        })
        summary = code('INV', id) + ' · ' + c.note
        break
      }
      case 'pay': {
        const b = find(p.bills, c.ref)
        check(c.amount <= b.amount - b.paid, 'Payment exceeds the invoice balance.')
        checkBank(s, c.reference)
        b.paid += c.amount
        p.payments.unshift({ ...record, ref: b.id, reference: c.reference, amount: c.amount })
        summary = b.id + ' · Payment ' + c.reference
        break
      }
    }
  }
  const event: EventRow = { id, role, project, action: c.type, summary, created }
  s.version = id
  s.events.unshift(event)
  return event
}
export const today = (offset = 0) =>
  new Date(Date.now() + 19800000 + offset * 86400000).toISOString().slice(0, 10)
