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
}
export type Action = keyof typeof labels
const permissions: Record<Role, Action[]> = {
  owner: Object.keys(labels) as Action[],
  engineer: ['request', 'receive', 'use', 'log'],
  accounts: ['quote', 'expense', 'bill', 'pay'],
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
  cmd('receive', ref),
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
  cmd('pay', { ...ref, reference: text, amount: money }),
])
export type Command = z.infer<typeof command>
type Fields<T> = Omit<Extract<Command, { type: T }>, 'type' | 'project'> & { id: string; created: string }
export type Quote = Fields<'quote'> & { status: 'Pending' | 'Accepted' | 'Declined'; amount: number }
export type Order = Fields<'request'> & {
  status: 'Requested' | 'Ordered' | 'Received' | 'Rejected'
  amount: number
  used: number
}
export type Bill = Fields<'bill'> & { paid: number }
export type Project = Fields<'create'> & {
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
export function totals(p: Project) {
  const spent = sum(p.expenses) + sum(p.orders.filter((o) => o.status === 'Received'))
  const committed = sum(p.orders.filter((o) => o.status === 'Ordered'))
  const contract = p.quotes.find((q) => q.status === 'Accepted')?.amount || 0
  const billed = sum(p.bills),
    paid = sum(p.payments)
  return {
    contract,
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
        o.status = c.type === 'approve' ? 'Ordered' : c.type === 'receive' ? 'Received' : 'Rejected'
        summary = o.id + ' · ' + o.item + ' · ' + o.status
        break
      }
      case 'use': {
        const o = find(p.orders, c.ref)
        check(o.status === 'Received' && c.qty <= o.qty - o.used, 'Insufficient received stock.')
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
      case 'expense': {
        check(
          !p.expenses.some((x) => key(x.vendor) === key(c.vendor) && key(x.reference) === key(c.reference)),
          'This vendor bill is already recorded.',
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
        check(
          !s.projects.some((a) => a.payments.some((x) => key(x.reference) === key(c.reference))),
          'Payment reference already used.',
        )
        b.paid += c.amount
        p.payments.unshift({ ...record, ref: b.id, reference: c.reference, amount: c.amount })
        summary = b.id + ' · Payment ' + c.reference
        break
      }
    }
  }
  const event = { id, role, project, action: c.type, summary, created }
  s.version = id
  s.events.unshift(event)
  return event
}
export const today = (offset = 0) =>
  new Date(Date.now() + 19800000 + offset * 86400000).toISOString().slice(0, 10)
