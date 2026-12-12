// A cycle covers the rows of its admin level: units, or districts, states or the national body.
export const eligible = (r, level = 'unit') =>
  r.kind === level && r.active !== 0 && Boolean(r.binding)

export function coverageTree(rows, filter, selected, level = 'unit') {
  const children = new Map(),
    leaves = new Map(),
    branchCounts = new Map(),
    visible = new Set(),
    byId = new Map(rows.map((r) => [r.unitId, r]))
  const term = filter.name?.trim().toLowerCase()
  for (const row of rows) {
    if (!children.has(row.parentId)) children.set(row.parentId, [])
    children.get(row.parentId).push(row)
    let nameMatches = !term
    for (let node = row; node && !nameMatches; node = byId.get(node.parentId))
      nameMatches = node.name.toLowerCase().includes(term)
    const match =
      nameMatches &&
      (!filter.category || row.category === filter.category) &&
      (!filter.state ||
        String(row.stateId) === filter.state ||
        String(row.unitId) === filter.state) &&
      (!filter.district ||
        String(row.districtId) === filter.district ||
        String(row.unitId) === filter.district) &&
      (!filter.included ||
        (row.kind === level &&
          selected.has(row.unitId) === (filter.included === 'yes')))
    for (let r = row; r; r = byId.get(r.parentId)) {
      if (r.kind !== 'unit') {
        if (!branchCounts.has(r.unitId))
          branchCounts.set(r.unitId, {
            state: 0,
            district: 0,
            samithi: 0,
            'bhajan-mandali': 0,
          })
        if (r !== row) {
          const counts = branchCounts.get(r.unitId)
          counts[row.kind === 'unit' ? row.category : row.kind]++
        }
      }
      if (match) visible.add(r.unitId)
      if (eligible(row, level)) {
        if (!leaves.has(r.unitId)) leaves.set(r.unitId, [])
        leaves.get(r.unitId).push(row.unitId)
      }
    }
  }
  return { children, leaves, visible, branchCounts }
}
