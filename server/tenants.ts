import express from 'express'
import { z } from 'zod'
import { staffSchema } from './users'
import { createApp } from './app'
import { openStore, type Store } from './store'

const configs = z
  .array(
    z.strictObject({
      host: z
        .string()
        .toLowerCase()
        .regex(/^(?:[a-z0-9-]+\.)+[a-z0-9-]+$/),
      databaseUrl: z.url({ protocol: /^postgres(ql)?$/ }),
      staff: staffSchema,
      paymentSecret: z.string().min(32).optional(),
    }),
  )
  .min(1)
  .max(50)
  .refine((list) => {
    const secrets = list.flatMap((t) => (t.paymentSecret ? [t.paymentSecret] : []))
    return new Set(list.map((t) => t.host)).size === list.length && new Set(secrets).size === secrets.length
  }, 'Tenants require distinct hosts and payment secrets.')

export async function tenantRouter(input: unknown, connect = (url: string) => openStore(url, '', false)) {
  // A host routes the request. A valid session in that database still authenticates it.
  const router = express()
  const apps = new Map<string, express.Express>()
  const stores: Store[] = []
  const close = async () => {
    await Promise.all(stores.map((store) => store.close()))
  }
  try {
    for (const config of configs.parse(input)) {
      const db = await connect(config.databaseUrl)
      stores.push(db)
      // Check actual database identity even when two URLs alias the same database.
      await db.transaction(async (q) => {
        await q('CREATE TABLE IF NOT EXISTS tenant_binding (id int PRIMARY KEY, host text NOT NULL)')
        await q('INSERT INTO tenant_binding VALUES(1,$1) ON CONFLICT DO NOTHING', [config.host])
        if ((await q('SELECT host FROM tenant_binding WHERE id=1'))[0].host !== config.host)
          throw Error('Database belongs to a different tenant.')
      })
      apps.set(config.host, createApp(db, false, config.staff, config.paymentSecret || '', null))
    }
  } catch (e) {
    await close()
    throw e
  }
  router.disable('x-powered-by')
  router.use((req, res, next) => {
    const site = apps.get(req.hostname?.toLowerCase())
    if (site) return site(req, res, next)
    res.sendStatus(404)
  })
  return { app: router, close }
}
