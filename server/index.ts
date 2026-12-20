import { cloudSnapshot } from './cloud'
import { startReceiver, sandbox } from './integration'
import { openStore } from './store'
import { createApp } from './app'
import { tenantRouter } from './tenants'
const env = process.env
const demo = env.SITE_MODE !== 'production'
const port = Number(env.PORT || 4310)
async function start() {
  if (env.SITE_MODE && !['demo', 'production'].includes(env.SITE_MODE)) throw Error('Invalid SITE_MODE')
  if (env.TENANTS_JSON) {
    if (
      demo ||
      env.DATABASE_URL ||
      env.SNAPSHOT_URL ||
      env.PAYMENT_SECRET ||
      env.STAFF_JSON ||
      env.ZOHO_CLIENT_ID ||
      env.KAFKA_BROKERS ||
      env.WEBHOOK_URL
    )
      throw Error('Use separate databases and tenant-specific configuration.')
    return tenantRouter(JSON.parse(env.TENANTS_JSON))
  }
  if (!demo && !env.DATABASE_URL) throw Error('Production requires PostgreSQL')
  if (env.SNAPSHOT_URL && !sandbox(demo)) throw Error('HTTPS demo requires the local test receiver')
  const db = await openStore(
    env.DATABASE_URL,
    env.DATA_DIR || '.data',
    demo,
    env.SNAPSHOT_URL
      ? cloudSnapshot(env.SNAPSHOT_URL, env.SNAPSHOT_KEY || '', env.SNAPSHOT_TOKEN || '')
      : undefined,
  )
  const app = createApp(db, demo)
  const stop = sandbox(demo) ? startReceiver(db, port) : () => {}
  return {
    app,
    close: async () => {
      stop()
      await db.close()
    },
  }
}
const runtime = await start()
const server = runtime.app.listen(port, env.HOST || '127.0.0.1', () =>
  console.log('SiteLedger listening on port ' + port + (demo ? ' · demo data' : ' · production')),
)
for (const signal of ['SIGTERM', 'SIGINT'])
  process.on(signal, () =>
    server.close(async () => {
      await runtime.close()
      process.exit()
    }),
  )
