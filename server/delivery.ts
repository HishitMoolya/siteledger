import type { Store } from './store'
export async function dispatch(
  db: Store,
  targets: string[],
  send: (target: string, event: any) => Promise<void>,
) {
  return db.transaction(async (q) => {
    // A lease lasts until the transaction ends. Use the event ID to deduplicate retries.
    const [row] = await q(
      `SELECT o.seq,o.target,o.attempts,j.event FROM outbox o
   JOIN journal j ON j.seq=o.seq WHERE o.delivered IS NULL AND o.attempts<8
   AND o.retry_at<=now() AND o.target=ANY($1::text[]) ORDER BY o.seq LIMIT 1 FOR UPDATE OF o SKIP LOCKED`,
      [targets],
    )
    if (!row) return false
    const args = [row.seq, row.target]
    try {
      await send(row.target, row.event)
    } catch {
      await q(
        "UPDATE outbox SET attempts=attempts+1,retry_at=now()+($3::integer * interval '1 second') WHERE seq=$1 AND target=$2",
        [...args, Math.min(600, 5 * 2 ** row.attempts)],
      )
      console.warn('Delivery deferred', row.target, row.seq)
      return true
    }
    await q('UPDATE outbox SET delivered=now() WHERE seq=$1 AND target=$2', args)
    return true
  })
}
export const targets = () => [
  ...(process.env.KAFKA_BROKERS ? ['kafka'] : []),
  ...(process.env.WEBHOOK_URL ? ['webhook'] : []),
]
