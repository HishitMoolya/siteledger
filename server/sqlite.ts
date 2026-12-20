import { DatabaseSync, type SQLInputValue } from 'node:sqlite'

// The disposable single-process demo uses SQLite. Only internal SQL templates
// reach this adapter. Values are always bound separately.
export function demoStore() {
  const db = new DatabaseSync(':memory:')
  let tail = Promise.resolve()
  const query = async (sql: string, args: unknown[] = []) => {
    const bindings: SQLInputValue[] = []
    const statement = sql
      .replace("now()+interval '8 hours'", "datetime('now','+8 hours')")
      .replace("now()+($3::integer * interval '1 second')", "datetime('now','+' || $3 || ' seconds')")
      .replaceAll('now()', 'CURRENT_TIMESTAMP')
      .replace(' FOR UPDATE OF o SKIP LOCKED', '')
      .replace(' FOR UPDATE', '')
      .replace('=ANY($1::text[])', ' IN (SELECT value FROM json_each($1))')
      .replaceAll('::jsonb', '')
      .replaceAll('jsonb', 'TEXT')
      .replace(/\$(\d+)/g, (_, index) => {
        const x = args[Number(index) - 1]
        bindings.push(
          Array.isArray(x) ? JSON.stringify(x) : typeof x === 'boolean' ? Number(x) : (x as SQLInputValue),
        )
        return '?'
      })
    const rows: Record<string, any>[] = db.prepare(statement).all(...bindings)
    for (const row of rows) {
      for (const key of ['doc', 'event', 'envelope'])
        if (typeof row[key] === 'string') row[key] = JSON.parse(row[key])
      if ('demo' in row) row.demo = Boolean(row.demo)
    }
    return rows
  }
  async function transaction<T>(fn: (q: typeof query) => Promise<T>): Promise<T> {
    const before = tail
    let unlock!: () => void
    tail = new Promise<void>((r) => (unlock = r))
    await before
    try {
      db.exec('BEGIN IMMEDIATE')
      try {
        const result = await fn(query)
        db.exec('COMMIT')
        return result
      } catch (e) {
        db.exec('ROLLBACK')
        throw e
      }
    } finally {
      unlock()
    }
  }
  return { transaction, close: () => db.close() }
}
