import { z } from 'zod'
import { Problem, type Bill } from '../src/domain'
const options = z.object({
  ZOHO_DC: z.enum(['in', 'com', 'eu', 'com.au', 'ca', 'jp']).default('in'),
  ZOHO_CLIENT_ID: z.string().min(1),
  ZOHO_CLIENT_SECRET: z.string().min(1),
  ZOHO_REFRESH_TOKEN: z.string().min(1),
  ZOHO_ORGANIZATION_ID: z.string().regex(/^\d+$/),
})
const invoices = z.object({
  code: z.literal(0),
  invoices: z.array(
    z.object({
      invoice_number: z.string(),
      currency_code: z.string(),
      status: z.string(),
      total: z.number().nonnegative(),
      balance: z.number().nonnegative(),
    }),
  ),
  page_context: z.object({ has_more_page: z.boolean() }).optional(),
})
export function zoho(env: NodeJS.ProcessEnv, request = fetch) {
  if (!Object.keys(env).some((k) => k.startsWith('ZOHO_') && env[k])) return null
  const config = options.safeParse(env)
  if (!config.success) throw Error('Incomplete Zoho Books configuration')
  const {
    ZOHO_DC: dc,
    ZOHO_CLIENT_ID: client_id,
    ZOHO_CLIENT_SECRET: client_secret,
    ZOHO_REFRESH_TOKEN: refresh_token,
    ZOHO_ORGANIZATION_ID: org,
  } = config.data
  let access = '',
    expiry = 0,
    refresh: Promise<string> | undefined
  async function token() {
    const body = new URLSearchParams({ grant_type: 'refresh_token', client_id, client_secret, refresh_token })
    const response = await request('https://accounts.zoho.' + dc + '/oauth/v2/token', {
      method: 'POST',
      body,
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
    })
    const out = z
      .object({ access_token: z.string().min(1), expires_in: z.number().positive() })
      .parse(await response.json())
    if (!response.ok) throw Error()
    expiry = Date.now() + Math.max(0, out.expires_in - 60) * 1000
    return (access = out.access_token)
  }
  return async (bill: Bill, number: string) => {
    try {
      const url = new URL('https://www.zohoapis.' + dc + '/books/v3/invoices')
      url.search = new URLSearchParams({ organization_id: org, invoice_number: number }).toString()
      for (let attempt = 0; attempt < 2; attempt++) {
        const auth =
          Date.now() < expiry
            ? access
            : await (refresh ??= token().finally(() => {
                refresh = undefined
              }))
        const response = await request(url, {
          headers: { Authorization: 'Zoho-oauthtoken ' + auth },
          redirect: 'error',
          signal: AbortSignal.timeout(8000),
        })
        if (response.status === 401) {
          expiry = 0
          continue
        }
        if (response.status === 429) throw new Problem('Zoho API limit reached. Try later.', 429)
        if (!response.ok) throw Error()
        const data = invoices.parse(await response.json())
        const rows = data.invoices.filter((x) => x.invoice_number === number)
        if (rows.length !== 1 || data.page_context?.has_more_page)
          throw new Problem('No unique Zoho invoice found. Check the number.', 409)
        const row = rows[0]
        if (row.currency_code !== 'INR' || ['draft', 'void', 'voided'].includes(row.status.toLowerCase()))
          throw new Problem('Use an issued INR invoice.', 409)
        const total = Math.round(row.total * 100),
          balance = Math.round(row.balance * 100)
        return { number, total, balance, match: bill.amount === total && bill.amount - bill.paid === balance }
      }
      throw Error()
    } catch (err) {
      if (err instanceof Problem) throw err
      throw new Problem('Zoho Books unavailable. Check authorization and retry.', 502)
    }
  }
}
