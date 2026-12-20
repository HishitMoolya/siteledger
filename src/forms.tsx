import { useState, useRef, useEffect, type ReactNode } from 'react'
import { Plus, Trash2, ScanLine, X } from 'lucide-react'
import { type Project, type Action, type Command, labels, totals, today, Problem } from './domain'
import { api, offline } from './access'
export const cash = (n: number) => '₹' + (n / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })
export const when = (v: string) =>
  new Date(v).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  })
export type Editor = { action: Action; ref?: string; project: Project }
const amount = (v: string) => Math.round(Number(v) * 100)
function field(label: string, name: string, type = 'text', val?: string | number, limit?: number) {
  const numeric = type === 'money' || type === 'number'
  return (
    <label>
      {label}
      <input
        type={numeric ? 'number' : type}
        min={numeric ? (name === 'progress' || name === 'crew' ? 0 : type === 'money' ? 0.01 : 1) : undefined}
        max={limit}
        maxLength={160}
        name={name}
        step={type === 'money' ? '.01' : undefined}
        defaultValue={val}
        required
      />
    </label>
  )
}
export function Sheet({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    dialog.current?.showModal()
    return () => dialog.current?.close()
  }, [])
  return (
    <dialog
      aria-label={title}
      ref={dialog}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
    >
      <header>
        <h2>{title}</h2>
        <button className="icon" aria-label="Close" onClick={close}>
          <X />
        </button>
      </header>
      {children}
    </dialog>
  )
}
export function Edit({
  entry,
  close,
  submit,
}: {
  entry: Editor
  close: () => void
  submit: (x: Command, uid: string) => Promise<void>
}) {
  const { action: a, ref, project: p } = entry
  const [lines, setLines] = useState([{ description: '', qty: '1', rate: '' }]),
    [busy, setBusy] = useState(false),
    [err, error] = useState(''),
    [scan, setScan] = useState(''),
    [total, setTotal] = useState('')
  const token = useRef(crypto.randomUUID())
  const t = p && totals(p)
  const order = p?.orders.find((x) => x.id === ref),
    bill = p?.bills.find((x) => x.id === ref),
    q = p?.quotes.find((x) => x.id === ref)
  const actions: Partial<Record<Action, string>> = {
    accept: 'Confirm client acceptance',
    receive: 'Receive full order',
    pay: 'Save payment',
    create: 'Save enquiry',
    bill: 'Save invoice',
    log: 'Save entry',
    quote: 'Submit quotation',
    use: 'Issue materials',
  }
  async function extract(f: File) {
    setBusy(true)
    error('')
    try {
      const result = await api('ocr', f)
      setScan(result.text)
      if (result.total) setTotal(result.total)
    } catch (e) {
      error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Sheet title={labels[a]} close={() => !busy && close()}>
      <form
        onSubmit={async (e) => {
          e.preventDefault()
          const fields: any = Object.fromEntries(new FormData(e.currentTarget))
          for (const k of ['budget', 'amount', 'rate']) if (fields[k]) fields[k] = amount(fields[k])
          for (const k of ['qty', 'crew', 'progress']) if (fields[k]) fields[k] = Number(fields[k])
          if (a === 'quote')
            fields.lines = lines.map((l) => ({ ...l, qty: Number(l.qty), rate: amount(l.rate) }))
          const cmd = {
            type: a,
            ...(a === 'create' ? {} : { project: p.id }),
            ...(ref ? { ref } : {}),
            ...fields,
          }
          error('')
          setBusy(true)
          try {
            await submit(cmd, token.current)
          } catch (e) {
            error((e as Error).message)
            if (e instanceof Problem && e.status === 409)
              error('Another entry changed this site. Close this form and refresh before trying again.')
          } finally {
            setBusy(false)
          }
        }}
      >
        <div className="fields">
          {a !== 'create' && (
            <b>
              {p.name} · {p.location}
            </b>
          )}
          {a === 'create' && (
            <>
              {field('Project name', 'name')}
              {field('Client', 'client')}
              {field('Location', 'location')}
              {field('Site budget (₹)', 'budget', 'money')}
              {field('Follow up on', 'followup', 'date', today(2))}
              {field('Target completion', 'deadline', 'date', today(120))}
            </>
          )}
          {a === 'quote' && (
            <>
              {lines.map((l, i) => (
                <div className="line" key={i}>
                  {(['description', 'qty', 'rate'] as const).map((k) => (
                    <label key={k}>
                      {k === 'description' ? 'Scope' : k === 'qty' ? 'Qty' : 'Rate (₹)'}
                      <input
                        required
                        maxLength={160}
                        type={k === 'description' ? 'text' : 'number'}
                        min={k === 'rate' ? 0.01 : 1}
                        step={k === 'rate' ? '.01' : undefined}
                        value={l[k]}
                        onChange={(e) =>
                          setLines(lines.map((x, j) => (j === i ? { ...x, [k]: e.target.value } : x)))
                        }
                      />
                    </label>
                  ))}
                  <button
                    disabled={lines.length === 1}
                    type="button"
                    className="icon"
                    aria-label="Remove line"
                    onClick={() => setLines(lines.filter((_, j) => j !== i))}
                  >
                    <Trash2 />
                  </button>
                </div>
              ))}
              <button
                type="button"
                disabled={lines.length >= 40}
                onClick={() => setLines([...lines, { description: '', qty: '1', rate: '' }])}
              >
                <Plus />
                Add line
              </button>
              <b>Quotation total · {cash(lines.reduce((n, l) => n + Number(l.qty) * amount(l.rate), 0))}</b>
            </>
          )}
          {q && (
            <>
              <p>
                {q.id} · {cash(q.amount)} · {p.client}
              </p>
              {q.lines.map((l, i) => (
                <div key={i}>
                  {l.description} · {l.qty} × {cash(l.rate)}
                </div>
              ))}
              {a === 'accept' && (
                <label className="check">
                  <input type="checkbox" required />
                  The client accepted this quotation.
                </label>
              )}
            </>
          )}
          {a === 'request' && (
            <>
              {field('Material', 'item')}
              {field('Supplier', 'vendor')}
              <div className="pair">
                {field('Quantity', 'qty', 'number')}
                {field('Unit (bags, kg, m³)', 'unit')}
              </div>
              {field('Unit price (₹)', 'rate', 'money')}
              <p>Use whole units. For fractional quantities, choose a smaller unit.</p>
            </>
          )}
          {order && (
            <>
              <b>
                {order.id} · {order.item}
              </b>
              <p>
                {order.vendor} · {order.qty} {order.unit} × {cash(order.rate)} = {cash(order.amount)}
              </p>
              {a === 'approve' && <p>Available after approval · {cash(t.available - order.amount)}</p>}
              {a === 'receive' && (
                <p>This adds the full quantity to stock and posts {cash(order.amount)} to site costs once.</p>
              )}
              {a === 'use' && (
                <>
                  {field(
                    'Quantity to issue (' + (order.qty - order.used) + ' ' + order.unit + ' available)',
                    'qty',
                    'number',
                    undefined,
                    order.qty - order.used,
                  )}
                  {field('Work area or purpose', 'note')}
                </>
              )}
            </>
          )}
          {a === 'log' && (
            <>
              {field('Contractor / team', 'contractor')}
              <div className="pair">
                {field('People on site', 'crew', 'number')}
                {field('Completion (%)', 'progress', 'number', t.progress, 100)}
              </div>
              <label>
                Work completed and blockers
                <textarea name="note" maxLength={1500} required rows={5} />
              </label>
            </>
          )}
          {a === 'expense' && (
            <>
              <p>Use for labour and other direct costs. Received orders already count towards spend.</p>
              {!offline && (
                <label>
                  <span>
                    <ScanLine />
                    Read a bill photo (optional, up to 4 MB)
                  </span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png"
                    onChange={(e) => e.target.files?.[0] && extract(e.target.files[0])}
                  />
                </label>
              )}
              {scan && (
                <details open>
                  <summary>Check the extracted text and total</summary>
                  <pre>{scan}</pre>
                </details>
              )}
              {field('Vendor', 'vendor')}
              {field('Vendor bill number', 'reference')}
              {field('Description', 'note')}
              <label>
                Cost (₹)
                <input
                  required
                  min=".01"
                  step=".01"
                  type="number"
                  name="amount"
                  value={total}
                  onChange={(e) => setTotal(e.target.value)}
                />
              </label>
            </>
          )}
          {a === 'bill' && (
            <>
              <p>Available to invoice · {cash(t.contract - t.billed)}</p>
              {field('Milestone or scope', 'note')}
              {field('Amount (₹)', 'amount', 'money', undefined, (t.contract - t.billed) / 100)}
              {field('Payment due', 'due', 'date', today(14))}
            </>
          )}
          {a === 'pay' && bill && (
            <>
              <p>
                {bill.id} · {cash(bill.amount - bill.paid)} outstanding
              </p>
              {field('Payment reference', 'reference')}
              {field(
                'Amount received (₹)',
                'amount',
                'money',
                (bill.amount - bill.paid) / 100,
                (bill.amount - bill.paid) / 100,
              )}
            </>
          )}
          {err && (
            <p role="alert" className="error">
              {err}
            </p>
          )}
        </div>
        <footer>
          <button type="button" disabled={busy} onClick={close}>
            Cancel
          </button>
          <button className="primary" disabled={busy}>
            {busy ? 'Working…' : actions[a] || labels[a]}
          </button>
        </footer>
      </form>
    </Sheet>
  )
}
