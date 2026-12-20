import { apply, empty, today, type Command, type Role } from './domain'
export function fixture() {
  const s = empty()
  function write(c: Command, offset: number, role: Role = 'owner') {
    return apply(s, role, c, today(offset) + 'T05:30:00Z')
  }
  const sites = [
    ['Cedar House', 'Meera Naik', 'Thane West', 2600000, 35, 2900000, 900000, 600000, 740000],
    ['Meridian Offices', 'Northpoint LLP', 'Bandra East', 5100000, 84, 6200000, 4200000, 3800000, 3400000],
    ['Bayview Residences', 'Harbour Homes', 'Nerul', 8400000, 62, 9800000, 5500000, 3900000, 4230000],
  ] as const
  for (const [name, client, location, budget, progress, value, billed, paid, spent] of sites) {
    const { project } = write(
      {
        type: 'create',
        name,
        client,
        location,
        budget: budget * 100,
        deadline: today(110 - progress),
        followup: today(-80),
      },
      -100,
    )
    write(
      {
        type: 'quote',
        project,
        lines: [{ description: 'Civil works and finishes', qty: 1, rate: value * 100 }],
      },
      -90,
      'accounts',
    )
    const p = s.projects[0]
    write({ type: 'accept', project, ref: p.quotes[0].id }, -87)
    write(
      {
        type: 'expense',
        project,
        vendor: 'Konkan Civil Works',
        note: 'Foundation and structural work',
        reference: project + '-A',
        amount: spent * 100,
      },
      -38,
      'accounts',
    )
    write(
      {
        type: 'bill',
        project,
        note: 'Milestone billing',
        due: today(progress === 62 ? -4 : 7),
        amount: billed * 100,
      },
      -21,
      'accounts',
    )
    write(
      { type: 'pay', project, ref: p.bills[0].id, amount: paid * 100, reference: 'DEMO-' + project },
      -10,
      'accounts',
    )
    write(
      {
        type: 'request',
        project,
        item: 'OPC 53 cement',
        unit: 'bags',
        qty: 500,
        rate: 40500,
        vendor: 'Western Cement',
      },
      -8,
      'engineer',
    )
    const ref = p.orders[0].id
    write({ type: 'approve', project, ref }, -7)
    write({ type: 'receive', project, ref, qty: 500, reference: project + '-CEMENT' }, -6, 'engineer')
    write({ type: 'use', project, ref, qty: 340, note: 'Slab casting' }, -4, 'engineer')
    write(
      {
        type: 'log',
        project,
        note: 'Slab poured and curing started. Check shuttering before the next pour.',
        crew: 24,
        progress,
        contractor: 'Konkan Civil Works',
      },
      -2,
      'engineer',
    )
    write(
      {
        type: 'request',
        project,
        item: 'TMT steel · 12 mm',
        qty: 3800,
        unit: 'kg',
        rate: 6400,
        vendor: 'Sahyadri Steel',
      },
      -1,
      'engineer',
    )
  }
  const p = s.projects[0],
    project = p.id
  write(
    {
      type: 'request',
      project,
      item: 'M25 ready-mix concrete',
      qty: 48,
      unit: 'm³',
      rate: 565000,
      vendor: 'Metro Mix',
    },
    0,
    'engineer',
  )
  write({ type: 'approve', project, ref: p.orders[0].id }, 0)
  write(
    {
      type: 'request',
      project,
      item: 'Film-faced plywood',
      qty: 80,
      unit: 'sheets',
      rate: 182500,
      vendor: 'Oakline Traders',
    },
    0,
    'engineer',
  )
  write(
    {
      type: 'create',
      name: 'Olive Courtyard',
      client: 'Aarav Shah',
      location: 'Mulund West',
      budget: 320000000,
      deadline: today(150),
      followup: today(1),
    },
    0,
  )
  s.events.sort((a, b) => b.created.localeCompare(a.created) || b.id - a.id)
  return s
}
