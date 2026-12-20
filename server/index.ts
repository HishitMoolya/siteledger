import { startReceiver, sandbox } from './integration'
import { openStore } from './store'
import { createApp, passwords } from './app'
const env = process.env
const demo = env.SITE_MODE !== 'production'
if (env.SITE_MODE && !['demo', 'production'].includes(env.SITE_MODE)) throw Error('Invalid SITE_MODE')
if (!demo && !env.DATABASE_URL) throw Error('Production requires PostgreSQL')
passwords(demo)
const store = await openStore(env.DATABASE_URL, env.DATA_DIR || '.data', demo)
const port = Number(env.PORT || 4310)
const server = createApp(store, demo).listen(port, env.HOST || '127.0.0.1', () =>
  console.log('SiteLedger listening on port ' + port + (demo ? ' · demo data' : ' · production')),
)
const stop = sandbox(demo) ? startReceiver(store, port) : () => {}
for (const signal of ['SIGTERM', 'SIGINT'])
  process.on(signal, () =>
    server.close(async () => {
      stop()
      await store.close()
      process.exit()
    }),
  )
