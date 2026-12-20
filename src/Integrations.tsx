import { useState, useEffect } from 'react'
import { api } from './access'
import { cash, when } from './forms'
import type { Project } from './domain'
type Row = {
  seq: string
  target: string | null
  attempts: number
  delivered: string | null
  envelope: {
    time: string
    subject: string
    data: {
      record: string
      origin: string
      event: { summary: string }
      entries: { account: string; debit: number; credit: number }[]
    }
  }
}
type Report = { targets: string[]; rows: Row[]; inbound: boolean }
export function Integrations({
  projects,
  owner,
  refresh,
}: {
  projects: Project[]
  owner: boolean
  refresh: () => Promise<void>
}) {
  const [report, set] = useState<Report>(),
    [error, warn] = useState(''),
    [busy, wait] = useState(false),
    [message, show] = useState('')
  async function reload() {
    try {
      set(await api('integrations'))
      warn('')
    } catch (e) {
      warn((e as Error).message)
    }
  }
  useEffect(() => {
    reload()
    const timer = setInterval(reload, 4500)
    return () => clearInterval(timer)
  }, [projects])
  async function post(path: string, data: unknown) {
    wait(true)
    warn('')
    show('')
    try {
      const result = await api('integrations/' + path, data)
      show(result.accepted ? 'Payment imported · Event ' + result.sequence : 'Delivery queued')
      await refresh()
    } catch (e) {
      warn((e as Error).message)
    } finally {
      wait(false)
    }
  }
  const invoices = projects.flatMap((p) =>
    p.bills
      .filter((b) => b.amount - b.paid >= 10000)
      .map((b) => ({ project: p.id, invoice: b.id, name: p.name, balance: b.amount - b.paid })),
  )
  const test = report?.targets.includes('sandbox')
  return (
    <>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {message && <p role="status">{message}</p>}
      {report && (
        <>
          <section className="ledger">
            <div className="caption">
              <h2>{test ? 'Test receiver' : 'Connected services'}</h2>
              <button
                onClick={() => {
                  const a = document.createElement('a')
                  a.href = URL.createObjectURL(
                    new Blob(
                      [
                        JSON.stringify(
                          [...new Map(report.rows.map((r) => [r.seq, r.envelope])).values()],
                          null,
                          2,
                        ),
                      ],
                      { type: 'application/json' },
                    ),
                  )
                  a.download = 'siteledger-events.json'
                  a.click()
                  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
                }}
                disabled={!report.rows.length}
              >
                Export JSON
              </button>
            </div>
            {test ? (
              <form
                className="sync"
                onSubmit={(e) => {
                  e.preventDefault()
                  const index = Number(new FormData(e.currentTarget).get('index'))
                  const { project, invoice } = invoices[index]
                  post('sample', { project, invoice })
                }}
              >
                <p>
                  Import a signed ₹100 payment against a sample invoice. This updates the shared demo balance.
                  No money moves.
                </p>
                {invoices.length ? (
                  <>
                    <label>
                      Invoice and open balance
                      <select name="index">
                        {invoices.map((x, i) => (
                          <option key={x.invoice} value={i}>
                            {x.name} · {x.invoice} · {cash(x.balance)}
                          </option>
                        ))}
                      </select>
                    </label>
                    <button className="primary" disabled={busy}>
                      Import test payment
                    </button>
                  </>
                ) : (
                  <p>No open invoices with ₹100 remaining.</p>
                )}
              </form>
            ) : (
              <div className="sync">
                <p>Destinations · {report.targets.join(', ') || 'Local journal only'}</p>
                <p>Payment imports · {report.inbound ? 'Enabled' : 'Disabled'}</p>
              </div>
            )}
          </section>
          <section className="ledger">
            <div className="caption">
              <h2>Delivery history</h2>
              <small>Latest 100 deliveries</small>
            </div>
            {!report.rows.length ? (
              <p className="empty">New site activity and imported payments will appear here.</p>
            ) : (
              <div className="tablewrap">
                <table>
                  <thead>
                    <tr>
                      {['Event', 'Destination', 'Posting', 'Status', 'Details'].map((h) => (
                        <th key={h}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {report.rows.map((r) => {
                      const e = r.envelope,
                        d = e.data,
                        failed = !r.delivered && r.attempts >= 8
                      return (
                        <tr key={r.seq + '-' + r.target}>
                          <td data-label="Event">
                            <strong>{d.event.summary}</strong>
                            <small>
                              #{r.seq} · {e.subject} · {when(e.time)}
                            </small>
                          </td>
                          <td data-label="Destination">
                            {r.target || 'Journal'}
                            <small>{d.origin === 'erp' ? 'ERP import' : 'SiteLedger'}</small>
                          </td>
                          <td data-label="Posting">
                            {d.entries.length ? (
                              <>
                                {cash(d.entries[0].debit)}
                                <small>
                                  {d.entries[0].account} (Dr)
                                  <br />
                                  {d.entries[1].account} (Cr)
                                </small>
                              </>
                            ) : (
                              'Operational'
                            )}
                          </td>
                          <td data-label="Status">
                            {r.delivered
                              ? 'Delivered'
                              : failed
                                ? 'Failed'
                                : !r.target
                                  ? 'Saved'
                                  : r.attempts
                                    ? 'Retrying'
                                    : 'Queued'}
                            {failed && owner && (
                              <button
                                disabled={busy}
                                onClick={() => post('retry', { seq: r.seq, target: r.target })}
                              >
                                Retry
                              </button>
                            )}
                          </td>
                          <td data-label="Details">
                            <details>
                              <summary>Payload</summary>
                              <pre>{JSON.stringify(e, null, 2)}</pre>
                            </details>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </>
  )
}
