import { useState } from 'react'
import { api } from './access'
import { cash } from './forms'
import type { Project } from './domain'
export function Books({ project }: { project: Project }) {
  const [invoice, choose] = useState(project.bills[0].id)
  const [number, enter] = useState(invoice)
  const [busy, wait] = useState(false)
  const [result, show] = useState('')
  return (
    <section className="ledger">
      <div className="caption">
        <h2>Zoho Books</h2>
        <small>Read only</small>
      </div>
      <form
        className="sync"
        onSubmit={async (e) => {
          e.preventDefault()
          wait(true)
          show('')
          try {
            const r = await api('integrations/zoho', { project: project.id, invoice, number })
            show(
              (r.match ? 'Amounts match' : 'Check the difference') +
                ' · Zoho total ' +
                cash(r.total) +
                ' · Balance ' +
                cash(r.balance),
            )
          } catch (err) {
            show((err as Error).message)
          } finally {
            wait(false)
          }
        }}
      >
        <label>
          Site invoice
          <select
            disabled={busy}
            value={invoice}
            onChange={(e) => {
              choose(e.target.value)
              enter(e.target.value)
              show('')
            }}
          >
            {project.bills.map((b) => (
              <option key={b.id}>{b.id}</option>
            ))}
          </select>
        </label>
        <label>
          Zoho invoice number
          <input
            disabled={busy}
            required
            maxLength={100}
            value={number}
            onChange={(e) => {
              enter(e.target.value)
              show('')
            }}
          />
        </label>
        <button disabled={busy}>{busy ? 'Checking…' : 'Compare balances'}</button>
        {result && <p role="status">{result}</p>}
      </form>
    </section>
  )
}
