import { Problem, type State } from '../src/domain'
import type { Query } from './store'

// Used only by a single demo instance. The production store connects to PostgreSQL directly.
export function cloudSnapshot(url: string, apiKey: string, token: string, http = fetch) {
  if (!/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(url) || !apiKey || token.length < 32)
    throw Error('Invalid demo database configuration')
  const endpoint = url + '/rest/v1/siteledger_demo?id=eq.1'
  let revision = -1
  type Snapshot = { state?: State; entries?: any[]; outbox?: any[] }
  async function request(write?: Snapshot) {
    const response = await http(
      endpoint + (write ? '&revision=eq.' + revision : '&select=revision,snapshot'),
      {
        method: write ? 'PATCH' : 'GET',
        redirect: 'error',
        signal: AbortSignal.timeout(10000),
        headers: {
          apikey: apiKey,
          'x-ledger-key': token,
          'Content-Type': 'application/json',
          Prefer: 'return=representation',
        },
        body: write ? JSON.stringify({ revision: revision + 1, snapshot: write }) : undefined,
      },
    )
    if (!response.ok) throw new Problem('Cloud database unavailable. Retry the save.', 503)
    const [row] = await response.json()
    if (!row) throw new Problem('Cloud state changed. Reload before retrying.', 409)
    revision = row.revision
    return row.snapshot as Snapshot
  }
  async function restore(q: Query) {
    const { state, entries = [], outbox = [] } = await request()
    if (!state && revision !== 0) throw Error('Bad cloud snapshot')
    if (!state) return
    await q('DELETE FROM outbox')
    await q('DELETE FROM journal')
    for (const row of entries)
      await q('INSERT INTO journal(seq,request_id,actor,payload,event,created) VALUES ($1,$2,$3,$4,$5,$6)', [
        row.seq,
        row.request_id,
        row.actor,
        row.payload,
        JSON.stringify(row.event),
        row.created ?? row.event.time,
      ])
    for (const row of outbox)
      await q('INSERT INTO outbox(seq,target,attempts,delivered,retry_at) VALUES ($1,$2,$3,$4,$5)', [
        row.seq,
        row.target,
        row.attempts,
        row.delivered,
        row.retry_at,
      ])
    await q('UPDATE workspace SET doc=$1 WHERE id=1', [JSON.stringify(state)])
  }
  async function persist(q: Query) {
    const state = (await q('SELECT doc FROM workspace WHERE id=1'))[0].doc
    const entries = await q('SELECT seq,request_id,actor,payload,event,created FROM journal')
    const outbox = await q('SELECT * FROM outbox')
    try {
      await request({ state, entries, outbox })
    } catch (e) {
      revision = -1
      throw e
    }
  }
  return { persist, restore, stale: () => revision < 0 }
}
