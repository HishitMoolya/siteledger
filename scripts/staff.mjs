// Read a single passphrase from a pipe. Keep the resulting JSON in a secret manager.
import { randomBytes, scryptSync } from 'node:crypto'
import { readFileSync } from 'node:fs'
const [id, role, ...sites] = process.argv.slice(2)
if (!id || !['owner', 'accounts', 'engineer'].includes(role) || (role !== 'owner' && !sites.length))
  throw Error('Provide staff ID, role and project IDs for non-owners.')
const pass = readFileSync(0, 'utf8').replace(/\r?\n$/, '')
if (pass.length < 16 || pass.length > 256) throw Error('Use a 16–256 character passphrase.')
const salt = randomBytes(16).toString('hex')
console.log(
  JSON.stringify({
    id,
    role,
    sites: role === 'owner' ? undefined : sites,
    salt,
    hash: scryptSync(pass, salt, 64).toString('hex'),
  }),
)
