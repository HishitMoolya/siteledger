import { useState } from 'react'
import { ArrowRight, BriefcaseBusiness, HardHat, Calculator, Eye, EyeOff, ArrowUpRight } from 'lucide-react'
import { Mark, Drawing } from './Drawing'
import { names, roles, demos, type Role } from './domain'
import { api, offline } from './access'
export const icons = { owner: BriefcaseBusiness, engineer: HardHat, accounts: Calculator }
export function Login({
  demo,
  refresh,
  individual,
}: {
  demo: boolean
  individual?: boolean
  refresh: () => Promise<void>
}) {
  const [role, setRole] = useState<Role>('owner'),
    [username, identify] = useState(''),
    [pass, setPass] = useState(''),
    [show, reveal] = useState(false),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false)
  async function login(role: Role, password: string) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await api('login', individual ? { username, password } : { role, password })
      await refresh()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <main className="login">
      <section className="blueprint">
        <Mark />
        <h1>
          Construction
          <br />
          operations
        </h1>
        <Drawing />
      </section>
      <section className="access">
        <div className="formwrap">
          <h2>Sign in</h2>
          <p>{individual ? 'Use your staff account.' : 'Choose your role to open your workspace.'}</p>
          <form
            aria-busy={busy}
            onSubmit={(e) => {
              e.preventDefault()
              login(role, pass)
            }}
          >
            {individual ? (
              <label>
                Staff ID
                <input
                  required
                  autoComplete="username"
                  value={username}
                  onChange={(e) => identify(e.target.value)}
                />
              </label>
            ) : (
              <div>
                <label htmlFor="role">Role</label>
                <select
                  id="role"
                  name="role"
                  value={role}
                  onChange={(e) => {
                    setError('')
                    setRole(e.target.value as Role)
                    setPass('')
                  }}
                >
                  {roles.map((r) => (
                    <option value={r} key={r}>
                      {names[r]}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div>
              <label htmlFor="password">Password</label>
              <div className="pass">
                <input
                  id="password"
                  autoComplete="current-password"
                  placeholder="Enter your password"
                  value={pass}
                  onChange={(e) => {
                    setError('')
                    setPass(e.target.value)
                  }}
                  type={show ? 'text' : 'password'}
                  required
                />
                <button
                  type="button"
                  className="icon"
                  aria-pressed={show}
                  aria-label={show ? 'Hide password' : 'Show password'}
                  onClick={() => reveal(!show)}
                >
                  {show ? <EyeOff /> : <Eye />}
                </button>
              </div>
            </div>
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
            <button disabled={busy} className="primary">
              {busy ? 'Signing in…' : 'Sign in'}
              <ArrowRight />
            </button>
          </form>
          {demo && (
            <div className="demo">
              <h3>Try a demo account</h3>
              <p>
                {offline ? 'Example data is saved in this browser.' : 'Shared demo. Use fictional data only.'}
              </p>
              {roles.map((r) => {
                const Icon = icons[r]
                return (
                  <button key={r} disabled={busy} onClick={() => login(r, demos[r])}>
                    <Icon />
                    <b>{names[r]}</b>
                    <ArrowUpRight />
                  </button>
                )
              })}
            </div>
          )}
        </div>
      </section>
    </main>
  )
}
