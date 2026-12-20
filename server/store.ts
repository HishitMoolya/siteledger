import { engine } from './integration'
import pg from 'pg'
import { apply, empty, Problem, type State, type Role, type Command } from '../src/domain'
import { fixture } from '../src/seed'

type Query = (sql: string, params?: unknown[]) => Promise<Record<string, any>[]>
export async function openStore(url: string | undefined, dir: string, demo: boolean) {
  const pool = url ? new pg.Pool({ connectionString: url }) : undefined
  const sqlite = !pool && demo && dir === 'memory://' ? (await import('./sqlite')).demoStore() : undefined
  const db = pool || sqlite ? undefined : new (await import('@electric-sql/pglite')).PGlite(dir)
  async function transaction<T>(fn: (q: Query) => Promise<T>): Promise<T> {
    if (sqlite) return sqlite.transaction(fn)
    if (db)
      return db.transaction(async (t) =>
        fn(async (sql, args) => (await t.query<Record<string, any>>(sql, args)).rows),
      )
    const c = await pool!.connect()
    try {
      await c.query('BEGIN')
      const out = await fn(async (q, args) => (await c.query(q, args)).rows)
      await c.query('COMMIT')
      return out
    } catch (e) {
      await c.query('ROLLBACK')
      throw e
    } finally {
      c.release()
    }
  }
  await transaction(async (q) => {
    // Coordinate web and worker schema initialization on a new PostgreSQL database.
    if (pool) await q('SELECT pg_advisory_xact_lock(431001)')
    await q(
      'CREATE TABLE IF NOT EXISTS workspace (id int PRIMARY KEY, demo boolean NOT NULL, doc jsonb NOT NULL)',
    )
    await q(
      'CREATE TABLE IF NOT EXISTS journal (seq bigint PRIMARY KEY, request_id text UNIQUE NOT NULL, actor text NOT NULL, payload jsonb NOT NULL, event jsonb NOT NULL, created timestamptz DEFAULT now())',
    )
    await q(
      'CREATE TABLE IF NOT EXISTS outbox (seq bigint REFERENCES journal, target text, attempts int DEFAULT 0, retry_at timestamptz DEFAULT now(), delivered timestamptz, PRIMARY KEY(seq,target))',
    )
    await q(
      'CREATE TABLE IF NOT EXISTS sessions (token text PRIMARY KEY, actor text NOT NULL, expires timestamptz NOT NULL)',
    )
    await q('INSERT INTO workspace VALUES(1,$1,$2) ON CONFLICT DO NOTHING', [
      demo,
      JSON.stringify(demo ? fixture() : empty()),
    ])
    if ((await q('SELECT demo FROM workspace WHERE id=1'))[0].demo !== demo)
      throw Error('Use a separate database for demo and production.')
  })
  const read = async () =>
    transaction(async (q) => (await q('SELECT doc FROM workspace WHERE id=1'))[0].doc as State)
  async function write(role: Role, c: Command, version: number | null, requestId: string, targets: string[]) {
    return transaction(async (q) => {
      const s = (await q('SELECT doc FROM workspace WHERE id=1 FOR UPDATE'))[0].doc as State
      const [old] = await q('SELECT actor, payload=$2::jsonb AS same FROM journal WHERE request_id=$1', [
        requestId,
        JSON.stringify(c),
      ])
      if (old) {
        if (old.actor !== role || !old.same) throw new Problem('Request ID already used.', 409)
        return s
      }
      if (version !== null && version !== s.version)
        throw new Problem('The site changed. Refresh and review before saving.', 409)
      const event = apply(s, role, c)
      const receiptAmount =
        c.type === 'receive'
          ? s.projects.find((x) => x.id === c.project)?.orders.find((o) => o.id === c.ref)?.amount
          : undefined
      const envelope = await engine({
        op: 'event',
        event,
        command: c,
        receiptAmount,
        origin: requestId.startsWith('erp:') ? 'erp' : 'dashboard',
      })
      await q('INSERT INTO journal(seq,request_id,actor,payload,event) VALUES ($1,$2,$3,$4,$5)', [
        s.version,
        requestId,
        role,
        JSON.stringify(c),
        JSON.stringify(envelope),
      ])
      for (const target of targets)
        await q('INSERT INTO outbox(seq,target) VALUES ($1,$2)', [s.version, target])
      await q('UPDATE workspace SET doc=$1 WHERE id=1', [JSON.stringify(s)])
      return s
    })
  }
  return {
    read,
    write,
    transaction,
    close: async () => {
      sqlite?.close()
      await pool?.end()
      await db?.close()
    },
  }
}
export type Store = Awaited<ReturnType<typeof openStore>>
