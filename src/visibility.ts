import { activated, type Role, type State } from './domain'
export function visible(state: State, role: Role, sites?: string[]): State {
  const engineer = role === 'engineer'
  const projects = state.projects
    .filter((p) => (!sites || sites.includes(p.id)) && (!engineer || activated(p)))
    .map((p) => {
      if (!engineer) return p
      // Allow-list operational data and never serialize actual rates or accounting records.
      return {
        id: p.id,
        name: p.name,
        location: p.location,
        deadline: p.deadline,
        created: p.created,
        client: '',
        followup: '',
        budget: 0,
        activated: true,
        closed: p.closed,
        logs: p.logs,
        issues: p.issues,
        measured: p.measured,
        boq: p.boq?.map(({ rate, ...l }) => ({ ...l, rate: 0 })),
        orders: p.orders.map(({ rate, amount, ...o }) => ({ ...o, rate: 0, amount: 0 })),
        bills: [],
        quotes: [],
        payments: [],
        expenses: [],
      }
    })
  const ids = new Set(projects.map((x) => x.id))
  return {
    projects,
    version: state.version,
    events: state.events.filter(
      (e) =>
        ids.has(e.project) &&
        (!engineer ||
          ['request', 'receive', 'approve', 'reject', 'use', 'log', 'measured', 'boq', 'close'].includes(
            e.action,
          )),
    ),
  }
}
