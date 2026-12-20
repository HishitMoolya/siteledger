import { visible } from './visibility'
import { apply, conflicts, command, demos, Problem, type Role, type State } from './domain'
import { fixture } from './seed'
export const offline = import.meta.env.VITE_OFFLINE === 'true'
export type Session = {
  zoho?: boolean
  individual?: boolean
  actor?: string
  restricted?: boolean
  role: Role | null
  demo: boolean
  state: State | null
}
export async function api(path: string, data?: any) {
  if (offline) {
    const store = 'siteledger.sample.v1'
    if (path === 'ocr') throw new Problem('Start the full server for OCR.')
    if (path === 'logout') sessionStorage.removeItem('sl-user')
    if (path === 'login') {
      if (demos[data.role as Role] !== data.password) throw new Problem('Check your role and password.')
      sessionStorage.setItem('sl-user', data.role)
    }
    const role = sessionStorage.getItem('sl-user') as Role | null
    const s: State = JSON.parse(localStorage.getItem(store) || 'null') || fixture()
    if (path === 'command') {
      if (!role || conflicts(s, data.data, data.version))
        throw new Problem('Refresh the workspace before saving.', 409)
      apply(s, role, command.parse(data.data))
      localStorage.setItem(store, JSON.stringify(s))
    }
    return { demo: true, role, state: role ? visible(s, role) : null }
  }
  const file = data instanceof File
  const res = await fetch('/api/' + path, {
    method: data ? 'POST' : 'GET',
    headers: { 'X-SiteLedger': '1', 'Content-Type': file ? data.type : 'application/json' },
    body: file ? data : JSON.stringify(data),
  })
  const out = await res.json()
  if (!res.ok) throw new Problem(out.error, res.status)
  return out
}
