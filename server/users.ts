import { scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { z } from 'zod'
import { roles } from '../src/domain'
const derive = promisify(scrypt)
const user = z.strictObject({
  id: z.string().regex(/^[a-z0-9][a-z0-9._@-]{2,95}$/),
  role: z.enum(roles),
  sites: z.array(z.string().regex(/^SL-\d+$/)).optional(),
  salt: z.string().regex(/^[a-f0-9]{32}$/),
  hash: z.string().regex(/^[a-f0-9]{128}$/),
})
export const staffSchema = z
  .array(user)
  .min(1)
  .max(500)
  .refine(
    (users) =>
      new Set(users.map((u) => u.id)).size === users.length &&
      users.some((u) => u.role === 'owner' && !u.sites) &&
      users.every((u) => (u.role === 'owner' ? !u.sites : !!u.sites)),
    'Use unique staff IDs, an owner, and explicit site assignments for staff.',
  )
export type Staff = z.infer<typeof user>
export async function validPassword(u: Staff | undefined, password: string) {
  const hash = (await derive(password, u?.salt || '0'.repeat(32), 64)) as Buffer
  return timingSafeEqual(hash, Buffer.from(u?.hash || '0'.repeat(128), 'hex')) && !!u
}
