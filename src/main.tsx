import { Books } from './Books'
import { Integrations } from './Integrations'
import { useState, useRef, useEffect, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import {
  ArrowRight,
  ArrowUpRight,
  Building2,
  Ruler,
  Users,
  Receipt,
  Check,
  Cable,
  ClipboardList,
  Download,
  FileText,
  HardHat,
  LayoutDashboard,
  LogOut,
  MapPin,
  Menu,
  Package,
  Plus,
  RefreshCw,
  ShoppingCart,
  Wallet,
  History,
  X,
  Printer,
  Mail,
  MessageCircle,
} from 'lucide-react'
import { api, offline, type Session } from './access'
import { Login, icons } from './Login'
import { Mark } from './Drawing'
import { Edit, Sheet, cash, when, type Editor } from './forms'
import {
  type Project,
  type Action,
  type Command,
  type Quote,
  type Bill,
  Problem,
  totals,
  activated,
  received,
  measured,
  payables,
  allowed,
  names,
  labels,
  today,
  command,
} from './domain'
import './style.css'
const sections = {
  Overview: LayoutDashboard,
  Enquiries: Building2,
  Quotations: FileText,
  Procurement: ShoppingCart,
  Materials: Package,
  'Site diary': ClipboardList,
  'Bill of quantities': Ruler,
  Labour: Users,
  Payables: Receipt,
  Finance: Wallet,
  Activity: History,
  Integrations: Cable,
}
type Page = keyof typeof sections
function Rows({ cols, rows, empty }: { cols: string[]; rows: ReactNode[][]; empty: string }) {
  if (!rows.length) return <p className="empty">{empty}</p>
  return (
    <div className="tablewrap">
      <table>
        <thead>
          <tr>
            {cols.map((c) => (
              <th key={c}>{c}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {r.map((v, j) => (
                <td key={j} data-label={cols[j]}>
                  {v}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
const tag = (s: string) => <span className={'badge ' + s.split(' ')[0]}>{s}</span>
function note(title: string, detail: string) {
  return (
    <>
      <strong>{title}</strong>
      <small>{detail}</small>
    </>
  )
}
function download(name: string, rows: (string | number)[][]) {
  const csv = rows
    .map((row) =>
      row
        .map(
          (v) =>
            '"' +
            (typeof v === 'string' && /^[=+@-]/.test(v) ? "'" : '') +
            String(v).replaceAll('"', '""') +
            '"',
        )
        .join(','),
    )
    .join('\r\n')
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv' }))
  a.download = name + '.csv'
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}
function App() {
  const menu = useRef<HTMLElement>(null),
    trigger = useRef<HTMLButtonElement>(null)
  const [session, setSession] = useState<Session>(),
    [selected, select] = useState(''),
    [page, setPage] = useState<Page>('Overview'),
    [entry, edit] = useState<Editor>(),
    [open, toggle] = useState(false),
    [error, setError] = useState(''),
    [saved, notify] = useState(''),
    [doc, preview] = useState<Quote | Bill>()
  async function refresh() {
    setError('')
    try {
      const next = await api('state')
      setSession(next)
      if (!next.role || next.actor !== session?.actor || next.role !== session?.role) {
        edit(undefined)
        preview(undefined)
        setPage('Overview')
        select('')
        toggle(false)
      }
    } catch (e) {
      setError('Cannot open SiteLedger. Check the server and refresh.')
    }
  }
  useEffect(() => {
    refresh()
  }, [])
  useEffect(() => {
    const id = setTimeout(() => notify(''), 3200)
    return () => clearTimeout(id)
  }, [saved])
  useEffect(() => {
    if (!open) return
    const desktop = window.matchMedia('(min-width:961px)')
    const close = () => toggle(false)
    const buttons = menu.current!.querySelectorAll('button')
    const first = buttons[0],
      last = buttons[buttons.length - 1]
    first.focus()
    function handle(e: KeyboardEvent) {
      if (e.key === 'Escape') close()
      if (e.key !== 'Tab') return
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault()
        last.focus()
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault()
        first.focus()
      }
    }
    desktop.addEventListener('change', close)
    window.addEventListener('keydown', handle)
    return () => {
      desktop.removeEventListener('change', close)
      window.removeEventListener('keydown', handle)
      trigger.current?.focus()
    }
  }, [open])
  if (!session)
    return (
      <div className="loading">
        {error ? (
          <>
            <p>{error}</p>
            <button onClick={refresh}>Retry</button>
          </>
        ) : (
          <Mark />
        )}
      </div>
    )
  if (!session.role || !session.state)
    return <Login individual={session.individual} demo={session.demo} refresh={refresh} />
  const { state, role, demo } = session
  const { projects, events } = state
  const live = projects.filter((x) => activated(x) && !x.closed && totals(x).progress < 100),
    finished = projects.filter((x) => activated(x) && (x.closed || totals(x).progress === 100)),
    leads = projects.filter((x) => !activated(x))
  const p = projects.find((x) => x.id === selected) || live[0] || finished[0] || leads[0]
  const t = p && totals(p),
    active = !!p && activated(p)
  const Icon = icons[role],
    engineer = role === 'engineer',
    accounts = role === 'accounts'
  function go(next: Page, site?: Project) {
    if (site) select(site.id)
    setPage(next)
    toggle(false)
    window.scrollTo(0, 0)
  }
  const link = (page: Page, title: string, site?: Project) => (
    <button className="link" onClick={() => go(page, site)}>
      {title}
      <ArrowRight />
    </button>
  )
  function action(a: Action, label = labels[a], ref?: string, project = p, primary = false) {
    if (a !== 'create' && project?.closed && !['bill', 'pay', 'payout'].includes(a)) return null
    if (['log', 'request', 'boq'].includes(a) && project && totals(project).progress === 100) return null
    return allowed(role, a) ? (
      <button className={primary ? 'primary' : ''} onClick={() => edit({ action: a, ref, project })}>
        {primary && <Plus />}
        {label}
      </button>
    ) : null
  }
  const rows = (project: Project) => project.orders
  const pending = rowsForApproval()
  function rowsForApproval() {
    return projects.flatMap((project) => [
      ...project.orders
        .filter((o) => o.status === (engineer ? 'Ordered' : 'Requested'))
        .map((o) => ({
          project,
          label: o.item,
          detail: o.vendor,
          amount: o.amount,
          id: o.id,
          to: 'Procurement' as Page,
        })),
      ...(!engineer
        ? project.quotes
            .filter((q) => q.status === 'Pending')
            .map((q) => ({
              project,
              label: 'Quotation',
              detail: project.client,
              amount: q.amount,
              id: q.id,
              to: 'Quotations' as Page,
            }))
        : []),
    ])
  }
  const invoices = projects
    .flatMap((project) =>
      project.bills
        .filter((b) => b.paid < b.amount)
        .map((b) => ({
          project,
          label: b.note,
          detail: 'Due ' + when(b.due),
          amount: b.amount - b.paid,
          id: b.id,
          to: 'Finance' as Page,
        })),
    )
    .sort((a, b) =>
      a.project.bills
        .find((x) => x.id === a.id)!
        .due.localeCompare(b.project.bills.find((x) => x.id === b.id)!.due),
    )
  const queue = accounts ? invoices : pending
  const title = engineer ? 'Site operations' : accounts ? 'Accounts overview' : 'Project overview'
  const subtitle = engineer
    ? 'Deliveries, material use and daily reports'
    : accounts
      ? 'Client billing, collections and site costs'
      : 'Budgets, progress and approvals across all sites'
  const siteName = (id: string) => projects.find((x) => x.id === id)?.name || id
  const counts: Partial<Record<Page, number>> = {
    Enquiries: leads.length,
    Procurement: pending.filter((x) => x.to === 'Procurement').length,
  }
  async function save(c: Command, requestId: string) {
    const parsed = command.safeParse(c)
    if (!parsed.success) throw new Problem('Check the required fields and enter valid amounts and dates.')
    try {
      const result = await api('command', { data: parsed.data, requestId, version: state!.version })
      setSession({ ...session!, state: result.state })
      edit(undefined)
      notify(result.state.events[0].summary)
      if (c.type === 'create') go('Quotations', result.state.projects[0])
      if (c.type === 'accept') go('Overview')
    } catch (e) {
      if (e instanceof Problem && e.status === 401) await refresh()
      throw e
    }
  }
  const actions: Partial<Record<Page, ReactNode>> = {
    Overview:
      engineer && live.length
        ? action('log', 'Site entry', undefined, live.includes(p) ? p : live[0], true)
        : accounts && live.length
          ? action('expense', 'Expense', undefined, live.includes(p) ? p : live[0], true)
          : action('create', 'New enquiry', undefined, p, true),
    Enquiries: action('create', 'New enquiry', undefined, p, true),
    Quotations:
      p &&
      !active &&
      !p.quotes.some((q) => q.status === 'Pending') &&
      action('quote', 'Quotation', undefined, p, true),
    'Bill of quantities': active && action('boq', 'Add item', undefined, p, true),
    Labour: active && action('labour', 'Record labour', undefined, p, true),
    Procurement: active && action('request', 'Material request', undefined, p, true),
    'Site diary': active && action('log', 'Site entry', undefined, p, true),
    Finance: active && (
      <>
        {action('expense', 'Expense')}
        {t.billed < t.contract && action('bill', 'Invoice', undefined, p, true)}
      </>
    ),
  }
  function exportCosts() {
    const sites = page === 'Overview' ? projects : [p]
    if (engineer)
      return download('site-progress-' + today(), [
        ['Site', 'Location', 'Progress %', 'Crew'],
        ...sites.map((x) => [x.name, x.location, totals(x).progress, x.logs[0]?.crew || 0]),
      ])
    download('siteledger-' + today(), [
      [
        'Site',
        'Location',
        'Budget INR',
        'Contract INR',
        'Spent INR',
        'Committed INR',
        'Invoiced INR',
        'Collected INR',
        'Completion %',
      ],
      ...sites.map((x) => {
        const a = totals(x)
        return [
          x.name,
          x.location,
          x.budget / 100,
          a.contract / 100,
          a.spent / 100,
          a.committed / 100,
          a.billed / 100,
          a.paid / 100,
          a.progress,
        ]
      }),
    ])
  }
  function timeline(all: boolean) {
    const list = all ? events : events.slice(0, 6)
    return list.length ? (
      <div className="history">
        {list.map((e) => (
          <div key={e.id}>
            <span>
              <History />
            </span>
            <div>
              {note(
                e.summary,
                siteName(e.project) + ' · ' + (e.actor && e.actor !== e.role ? e.actor : names[e.role]),
              )}
            </div>
            <time>{when(e.created)}</time>
          </div>
        ))}
      </div>
    ) : (
      <p className="empty">Site changes will appear here.</p>
    )
  }
  function overview() {
    return (
      <>
        <section className="ledger">
          <div className="caption">
            <h2>
              Active sites <em>{live.length}</em>
            </h2>
            <button className="icontext" onClick={exportCosts}>
              <Download />
              Export CSV
            </button>
          </div>
          <Rows
            cols={[
              'Project',
              engineer ? 'Last report' : accounts ? 'Invoiced' : 'Budget',
              engineer ? 'Crew' : accounts ? 'Outstanding' : 'Spent',
              engineer ? 'Stock lots' : accounts ? 'Collected' : 'Committed',
              'Progress',
              'Open',
            ]}
            rows={live.map((x) => {
              const a = totals(x)
              return [
                note(x.name, x.location + ' · ' + x.id),
                engineer
                  ? x.logs.length
                    ? when(x.logs[0].created)
                    : 'No report'
                  : cash(accounts ? a.billed : x.budget),
                engineer ? (x.logs[0]?.crew ?? '—') : cash(accounts ? a.due : a.spent),
                engineer
                  ? x.orders.filter((o) => received(o) > o.used).length
                  : cash(accounts ? a.paid : a.committed),
                <div className="progress">
                  <progress value={a.progress} max="100" />
                  {a.progress}%
                </div>,
                <button
                  className="icon"
                  aria-label={'Open ' + x.name}
                  onClick={() => go(engineer ? 'Site diary' : accounts ? 'Finance' : 'Procurement', x)}
                >
                  <ArrowUpRight />
                </button>,
              ]
            })}
            empty="Accepted quotations will appear here. Start with a client enquiry."
          />
        </section>
        {finished.length > 0 && (
          <section className="ledger">
            <div className="caption">
              <h2>Completed sites</h2>
            </div>
            <Rows
              cols={['Project', 'Handover', 'Actions']}
              rows={finished.map((x) => [
                note(x.name, x.location),
                x.closed ? note('Closed · ' + when(x.closed.created), x.closed.note) : 'Awaiting handover',
                <div className="actions">
                  {!x.closed && action('close', 'Close site', undefined, x)}
                  {link('Procurement', 'Orders', x)}
                  {link(engineer ? 'Site diary' : 'Finance', 'Open', x)}
                </div>,
              ])}
              empty=""
            />
          </section>
        )}
        <div className="split">
          <section className="ledger">
            <div className="caption">
              <h2>
                {engineer ? 'Expected deliveries' : accounts ? 'Awaiting payment' : 'Needs approval'}{' '}
                <em>{queue.length}</em>
              </h2>
            </div>
            {queue.map((x) => (
              <button key={x.id} className="queue" onClick={() => go(x.to, x.project)}>
                <div>{note(x.label, x.project.name + ' · ' + x.detail)}</div>
                {!engineer && <b>{cash(x.amount)}</b>}
                <ArrowRight />
              </button>
            ))}
            {!queue.length && <p className="empty">All caught up. New items will appear here.</p>}
          </section>
          <section className="ledger">
            <div className="caption">
              <h2>Recent activity</h2>
              {link('Activity', 'View all')}
            </div>
            {timeline(false)}
          </section>
        </div>
      </>
    )
  }
  function body() {
    if (page === 'Overview') return overview()
    if (
      engineer &&
      ['Enquiries', 'Quotations', 'Finance', 'Payables', 'Labour', 'Integrations'].includes(page)
    )
      return <p>Choose an operational view.</p>
    if (page === 'Integrations')
      return <Integrations projects={projects} owner={role === 'owner'} refresh={refresh} />
    if (page === 'Activity') return <section className="ledger">{timeline(true)}</section>
    if (page === 'Enquiries')
      return (
        <section className="ledger">
          <Rows
            cols={['Project', 'Client', 'Budget', 'Follow-up', 'Next step']}
            rows={leads.map((x) => [
              note(x.name, x.location),
              x.client,
              cash(x.budget),
              <span className={x.followup < today() ? 'late' : ''}>{when(x.followup)}</span>,
              link('Quotations', 'Quotations', x),
            ])}
            empty="No open enquiries. New client requests will appear here."
          />
        </section>
      )
    if (!p) return <p className="empty">The owner can add the first enquiry.</p>
    if (page === 'Quotations')
      return (
        <section className="ledger">
          <Rows
            cols={['Quotation', 'Client', 'Amount', 'Status', 'Actions']}
            rows={p.quotes.map((q) => [
              note(q.id, when(q.created)),
              p.client,
              cash(q.amount),
              tag(q.status),
              <div className="actions">
                <button onClick={() => preview(q)}>View</button>
                {q.status === 'Pending' && (
                  <>
                    {action('accept', 'Accept', q.id)}
                    {action('decline', 'Decline', q.id)}
                  </>
                )}
              </div>,
            ])}
            empty="Prepare a line-item quote for this client. The owner confirms acceptance."
          />
        </section>
      )
    if (!active)
      return (
        <div className="empty">
          This project needs an accepted quotation. {link('Quotations', 'View quotations')}
        </div>
      )
    if (page === 'Bill of quantities') {
      const lines = p.boq || []
      return (
        <>
          <section className="ledger">
            <div className="caption">
              <h2>Planned work</h2>
              {!engineer && <b>{cash(lines.reduce((sum, l) => sum + l.rate * l.qty, 0))} planned</b>}
            </div>
            <Rows
              cols={['Item', 'Planned', 'Measured', ...(engineer ? [] : ['Cost']), 'Action']}
              rows={lines.map((l) => [
                l.item,
                l.qty + ' ' + l.unit,
                measured(p, l.id) + ' ' + l.unit,
                ...(engineer ? [] : [cash(l.qty * l.rate)]),
                measured(p, l.id) < l.qty ? action('measured', 'Measure', l.id) : 'Complete',
              ])}
              empty="The owner can add planned quantities and unit costs."
            />
          </section>
          <section className="ledger">
            <div className="caption">
              <h2>Measurements</h2>
            </div>
            <Rows
              cols={['Date', 'Item', 'Quantity', 'Notes']}
              rows={(p.measured || []).map((m) => [
                when(m.created),
                lines.find((x) => x.id === m.ref)?.item,
                m.qty,
                m.note,
              ])}
              empty="New measurements will appear here."
            />
          </section>
        </>
      )
    }
    if (page === 'Labour')
      return (
        <section className="ledger">
          <div className="caption">
            <h2>Attendance and wages</h2>
            <b>{cash((p.labour || []).reduce((a, l) => a + l.amount, 0))} accrued</b>
          </div>
          <Rows
            cols={['Date', 'Contractor', 'Workers', 'Daily rate', 'Wages']}
            rows={(p.labour || []).map((l) => [
              when(l.day),
              note(l.vendor, l.reference),
              l.crew,
              cash(l.rate),
              cash(l.amount),
            ])}
            empty="Record a crew’s attendance and daily rate to calculate wages owed."
          />
        </section>
      )
    if (page === 'Payables')
      return (
        <>
          <section className="ledger">
            <div className="caption">
              <h2>Supplier and crew balances</h2>
              <b>{cash(t.payable)} due</b>
            </div>
            <Rows
              cols={['Vendor', 'Reference', 'Cost', 'Balance', 'Action']}
              rows={payables(p).map((x) => [
                note(x.vendor, x.note),
                x.reference,
                cash(x.amount),
                cash(x.balance),
                x.balance ? action('payout', 'Record payment', x.id) : 'Paid',
              ])}
              empty="Received goods, expenses and wages appear here."
            />
          </section>
          <section className="ledger">
            <div className="caption">
              <h2>Payments made</h2>
            </div>
            <Rows
              cols={['Date', 'Vendor', 'Bank reference', 'Paid']}
              rows={(p.payouts || []).map((x) => [
                when(x.created),
                payables(p).find((l) => l.id === x.ref)?.vendor,
                x.reference,
                cash(x.amount),
              ])}
              empty="No payments recorded."
            />
          </section>
        </>
      )
    if (page === 'Procurement')
      return (
        <section className="ledger">
          <div className="caption">
            <h2>Purchase orders</h2>
            {!engineer && (
              <span className={t.available < 0 ? 'late' : ''}>{cash(t.available)} available</span>
            )}
          </div>
          <Rows
            cols={['Order', 'Supplier', 'Quantity', ...(engineer ? [] : ['Amount']), 'Status', 'Action']}
            rows={rows(p).map((o) => [
              note(o.item, o.id),
              o.vendor,
              received(o) + ' / ' + o.qty + ' ' + o.unit,
              ...(engineer ? [] : [cash(o.amount)]),
              tag(o.status),
              <div className="actions">
                {o.status === 'Requested' ? (
                  role === 'owner' ? (
                    <>
                      {action('approve', 'Approve', o.id)}
                      {action('reject', 'Reject', o.id)}
                    </>
                  ) : (
                    'Owner review'
                  )
                ) : o.status === 'Ordered' ? (
                  action('receive', 'Receive', o.id) || 'Awaiting goods'
                ) : o.status === 'Received' ? (
                  link('Materials', 'Stock')
                ) : (
                  'Closed'
                )}
              </div>,
            ])}
            empty="Request materials before a supplier delivers them."
          />
        </section>
      )
    if (page === 'Materials')
      return (
        <>
          <section className="ledger">
            <div className="caption">
              <h2>Stock by delivery</h2>
              {link('Procurement', 'Orders')}
            </div>
            <Rows
              cols={['Material', 'Supplier', 'Received', 'Issued', 'Available', 'Action']}
              rows={p.orders
                .filter((o) => received(o) > 0)
                .map((o) => [
                  note(o.item, o.id),
                  o.vendor,
                  received(o) + ' ' + o.unit,
                  o.used,
                  received(o) - o.used + ' ' + o.unit,
                  received(o) > o.used ? action('use', 'Issue', o.id) || 'In stock' : 'Depleted',
                ])}
              empty="Receive an order in Procurement to add stock."
            />
          </section>
          <section className="ledger">
            <div className="caption">
              <h2>Issue register</h2>
            </div>
            <Rows
              cols={['Order', 'Material', 'Quantity', 'Work area', 'Date']}
              rows={p.issues.map((i) => {
                const o = p.orders.find((x) => x.id === i.ref)!
                return [i.ref, o.item, i.qty + ' ' + o.unit, i.note, when(i.created)]
              })}
              empty="Stock issued to the crew will appear here."
            />
          </section>
        </>
      )
    if (page === 'Site diary')
      return (
        <section className="ledger">
          <Rows
            cols={['Date', 'Contractor', 'Crew', 'Completion', 'Site notes']}
            rows={p.logs.map((l) => [when(l.created), l.contractor, l.crew, l.progress + '%', l.note])}
            empty="Record the first day of work and the people on site."
          />
        </section>
      )
    return (
      <>
        <section className="ledger">
          <div className="caption">
            <h2>Client invoices</h2>
            <button className="icontext" onClick={exportCosts}>
              <Download />
              Export summary
            </button>
          </div>
          <div className="figures">
            {[
              ['Contract', t.contract],
              ['Billed', t.billed],
              ['Collected', t.paid],
              ['Outstanding', t.due],
            ].map(([l, v]) => (
              <div key={l}>
                <small>{l}</small>
                <b>{cash(Number(v))}</b>
              </div>
            ))}
          </div>
          <Rows
            cols={['Invoice', 'Due', 'Billed', 'Balance', 'Status', 'Actions']}
            rows={p.bills.map((b) => [
              note(b.id, b.note),
              when(b.due),
              cash(b.amount),
              cash(b.amount - b.paid),
              tag(b.paid === b.amount ? 'Paid' : b.due < today() ? 'Overdue' : b.paid ? 'Partial' : 'Open'),
              <div className="actions">
                <button onClick={() => preview(b)}>View</button>
                {b.paid < b.amount && action('pay', 'Reconcile', b.id)}
              </div>,
            ])}
            empty="Create an invoice for a completed milestone."
          />
        </section>
        {session?.zoho && p.bills.length > 0 && <Books key={p.id + '-' + state.version} project={p} />}
        <section className="ledger">
          <div className="caption">
            <h2>Payments received</h2>
          </div>
          <Rows
            cols={['Reference', 'Invoice', 'Date', 'Amount']}
            rows={p.payments.map((m) => [m.reference, m.ref, when(m.created), cash(m.amount)])}
            empty="Record a payment against an invoice to reconcile it."
          />
        </section>
        <section className="ledger">
          <div className="caption">
            <h2>Site costs · {cash(t.spent)}</h2>
          </div>
          <Rows
            cols={['Reference', 'Vendor', 'Item', 'Cost']}
            rows={payables(p).map((e) => [e.reference, e.vendor, e.note, cash(e.amount)])}
            empty="Received orders and direct expenses appear here."
          />
        </section>
        <p className={t.available < 0 ? 'late' : ''}>
          Budget after commitments {cash(t.available)} · Contract less costs to date{' '}
          {cash(t.contract - t.spent)}
        </p>
      </>
    )
  }
  const scoped = !['Overview', 'Enquiries', 'Activity', 'Integrations'].includes(page)
  const documentName = doc && ('lines' in doc ? 'Quotation' : 'Invoice')
  const message = doc
    ? encodeURIComponent(
        'Hello ' +
          p.client +
          ', regarding ' +
          p.name +
          ' · ' +
          documentName +
          ' ' +
          doc.id +
          ' for ' +
          cash(doc.amount) +
          ('due' in doc
            ? '. Balance ' + cash(doc.amount - doc.paid) + ' due ' + when(doc.due) + '.'
            : '. Please review the quotation and confirm.'),
      )
    : ''
  return (
    <div className="app">
      {open && (
        <button tabIndex={-1} className="shade" aria-label="Close navigation" onClick={() => toggle(false)} />
      )}
      <aside ref={menu} id="navigation" aria-label="Workspace menu" className={open ? 'open' : ''}>
        <Mark />
        <nav>
          {(Object.keys(sections) as Page[]).map((k) => {
            if (engineer && ['Enquiries', 'Quotations', 'Labour', 'Payables', 'Finance'].includes(k))
              return null
            if (k === 'Integrations' && (offline || engineer || session.restricted)) return null
            const I = sections[k]
            return (
              <button
                key={k}
                aria-label={k}
                aria-current={page === k ? 'page' : undefined}
                onClick={() => go(k)}
              >
                <I />
                {k}
                {!!counts[k] && <em>{counts[k]}</em>}
              </button>
            )
          })}
        </nav>
        <div className="identity">
          <Icon />
          <div>{note(names[role], demo ? 'Demo account' : session.actor || 'Workspace access')}</div>
          <button
            className="icon"
            aria-label="Sign out"
            title="Sign out"
            onClick={async () => {
              try {
                await api('logout', {})
                setSession({ role: null, demo, individual: session.individual, state: null })
                setPage('Overview')
                select('')
                toggle(false)
                notify('')
              } catch {
                setError('Sign out failed. Check your connection.')
              }
            }}
          >
            <LogOut />
          </button>
        </div>
      </aside>
      <main className="work" inert={open}>
        <header className="top">
          <button
            ref={trigger}
            aria-controls="navigation"
            aria-expanded={open}
            className="mobile icon"
            aria-label="Navigation"
            onClick={() => toggle(true)}
          >
            <Menu />
          </button>
          <span>{scoped ? 'Project' : 'Workspace'}</span>
          {scoped && p ? (
            <select aria-label="Current project" value={p.id} onChange={(e) => select(e.target.value)}>
              {projects.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                  {x.closed ? ' · Closed' : activated(x) ? '' : ' · Enquiry'}
                </option>
              ))}
            </select>
          ) : (
            <strong>All sites</strong>
          )}
          <div className="grow" />
          {demo && <small>{offline ? 'Offline demo' : 'Demo'}</small>}
          <button title="Refresh" aria-label="Refresh" className="icon" onClick={refresh}>
            <RefreshCw />
          </button>
        </header>
        <div className="content">
          {error && <p className="error">{error}</p>}
          <div className="heading">
            <div>
              <h1>{page === 'Overview' ? title : page}</h1>
              <p>
                {page === 'Overview'
                  ? subtitle
                  : scoped && p
                    ? p.id + ' · ' + p.location + ' · Target ' + when(p.deadline)
                    : page === 'Integrations'
                      ? 'Payment imports and outbound events'
                      : page === 'Activity'
                        ? 'Changes across all sites, newest first'
                        : 'Follow up with clients and prepare quotations'}
              </p>
            </div>
            <div className="actions">{actions[page]}</div>
          </div>
          {body()}
        </div>
      </main>
      {entry && <Edit entry={entry} close={() => edit(undefined)} submit={save} />}
      {doc && (
        <Sheet title={documentName + ' ' + doc.id} close={() => preview(undefined)}>
          <article>
            <h2>{p.name}</h2>
            <p>
              {p.client} · {p.location}
            </p>
            <p>Issued {when(doc.created)}</p>
            {'lines' in doc ? (
              <Rows
                cols={['Item', 'Qty', 'Rate', 'Total']}
                rows={doc.lines.map((l) => [l.description, l.qty, cash(l.rate), cash(l.rate * l.qty)])}
                empty=""
              />
            ) : (
              <>
                <p>
                  {doc.note} · Due {when(doc.due)}
                </p>
                <p>Balance {cash(doc.amount - doc.paid)}</p>
              </>
            )}
            <h3>Total {cash(doc.amount)}</h3>
            <p>Internal record · Not a tax invoice</p>
          </article>
          <footer>
            <a href={'mailto:?subject=' + encodeURIComponent(p.name + ' ' + doc.id) + '&body=' + message}>
              <Mail />
              Email draft
            </a>
            <a target="_blank" rel="noreferrer" href={'https://wa.me/?text=' + message}>
              <MessageCircle />
              WhatsApp draft
            </a>
            <button onClick={() => print()}>
              <Printer />
              Print
            </button>
          </footer>
        </Sheet>
      )}
      {saved && (
        <div role="status" className="toast">
          <Check />
          {saved}
        </div>
      )}
    </div>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
