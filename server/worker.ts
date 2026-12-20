import { deliver } from './integration'
import { setTimeout as wait } from 'node:timers/promises'
import { Kafka, Partitioners } from 'kafkajs'
import { dispatch, targets } from './delivery'
import { openStore } from './store'
const { DATABASE_URL, KAFKA_BROKERS, WEBHOOK_URL, WEBHOOK_SECRET } = process.env
if (process.env.SITE_MODE && !['demo', 'production'].includes(process.env.SITE_MODE))
  throw Error('Invalid SITE_MODE')
if (!DATABASE_URL || !targets().length) throw Error('Set DATABASE_URL and at least one delivery target.')
if (WEBHOOK_URL && (!WEBHOOK_URL.startsWith('https://') || !WEBHOOK_SECRET))
  throw Error('Set an HTTPS webhook and shared secret.')
if (process.env.KAFKA_USER && (!process.env.KAFKA_PASSWORD || process.env.KAFKA_TLS !== 'true'))
  throw Error('Kafka credentials require TLS and a password')
const db = await openStore(DATABASE_URL, '', process.env.SITE_MODE !== 'production')
const producer = KAFKA_BROKERS
  ? new Kafka({
      brokers: KAFKA_BROKERS.split(','),
      clientId: 'siteledger',
      ssl: process.env.KAFKA_TLS === 'true',
      ...(process.env.KAFKA_USER
        ? {
            sasl: {
              mechanism: 'plain' as const,
              username: process.env.KAFKA_USER,
              password: process.env.KAFKA_PASSWORD!,
            },
          }
        : {}),
      retry: { retries: 2 },
    }).producer({
      createPartitioner: Partitioners.DefaultPartitioner,
    })
  : null
await producer?.connect()
let running = true
process.on('SIGTERM', () => (running = false))
process.on('SIGINT', () => (running = false))
while (running) {
  const delivered = await dispatch(db, targets(), async (target, event) => {
    const value = JSON.stringify(event)
    if (target === 'kafka') {
      if (!producer) throw Error('No broker')
      await producer.send({ topic: 'siteledger.events.v1', messages: [{ key: event.subject, value }] })
    } else {
      await deliver(WEBHOOK_URL!, WEBHOOK_SECRET!, event)
    }
  })
  if (!delivered) await wait(1000)
}
await producer?.disconnect()
await db.close()
