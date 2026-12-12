import { grants } from '../src/data/roles.js'
import profile from '../src/data/v13-profile.json' with { type: 'json' }
import pillars from '../src/data/v13-pillars.json' with { type: 'json' }
import {
  fields,
  matches,
  materialize,
  options,
  visible,
  progress,
  pathValue,
  bindSources,
} from '../src/framework.js'

const baselineEnd = new Date(),
  baselineStart = new Date(baselineEnd)
baselineStart.setUTCFullYear(baselineStart.getUTCFullYear() - 1)
export const baseline = {
  period: {
    from: baselineStart.toISOString().slice(0, 10),
    to: baselineEnd.toISOString().slice(0, 10),
  },
  sections: [...profile.sections, ...pillars.sections],
  questions: [...profile.questions, ...pillars.questions],
  indicators: [],
  dataPoints: [],
}
const paths = new Set()
for (const q of baseline.questions) {
  for (const f of [q, ...(q.fields || [])]) {
    if (!f.source) continue
    f.dataPoint = 'sc-' + f.source
    if (paths.has(f.source)) continue
    paths.add(f.source)
    baseline.dataPoints.push({
      id: f.dataPoint,
      label: f.label,
      path: f.source,
      dataType: f.type,
      schemaVersion: 'demo-1',
      referencePeriod: 'Unit reporting period',
      endpoint: 'Consolidated demo unit snapshot',
      active: true,
    })
  }
}
// Both questions explicitly refer to the same first-time PN Seva population.
baseline.questions.find((q) => q.id === 'MP-12').maxField = 'MP-10'
export { grants } from '../src/data/roles.js'
export const roster = [
  ['101', 'Meera Rao', 'convenor', 'Jayanagar'],
  ['102', 'Ravi Kumar', 'convenor', 'Malleswaram'],
  ['103', 'Anita Devi', 'convenor', 'Indiranagar'],
  ['104', 'S. Narayan', 'dp', 'District office'],
  ['105', 'State reviewer', 'state', 'State office'],
  ['106', 'National reviewer', 'national', 'National office'],
  ['107', 'Framework editor', 'config', 'National office'],
  ['108', 'Framework approver', 'approver', 'National office'],
  ['109', 'System administrator', 'admin', 'National office'],
  ['110', 'Demo Mandali Convenor', 'convenor', 'Whitefield'],
].map(([suffix, name, role, samithi]) => ({
  phone: '9000000' + suffix,
  name,
  role,
  samithi,
  state: 'Karnataka',
  district: 'Bengaluru Urban',
  category: suffix === '110' ? 'bhajan-mandali' : 'samithi',
  active: true,
  rights: grants[role],
}))
// The demo system administrator, provisioned only in the shared review database and in tests.
export const reviewAdminPhone = roster.find((a) => a.role === 'admin').phone
// Public demo authentication is restricted to synthetic units and read-only reviewers.
export const publicNumbers = new Set(
  roster
    .filter((a) => ['convenor', 'dp', 'state', 'national'].includes(a.role))
    .map((a) => a.phone),
)
export function sourceSnapshot(unit, period, points = []) {
  const end = new Date(),
    start = new Date(end)
  start.setUTCFullYear(start.getUTCFullYear() - 1)
  const demo = publicNumbers.has(unit.phone)
  const snapshot = {
    provider: 'Sai Connect demo',
    schema: 'demo-1',
    status: 'demo',
    retrievedAt: end.toISOString(),
    period: period || {
      from: start.toISOString().slice(0, 10),
      to: end.toISOString().slice(0, 10),
    },
    data: {
      name: unit.name,
      convenorId: unit.phone,
      category: unit.category,
      district: unit.district,
      state: unit.state,
      samithi: unit.samithi,
      ...(demo
        ? {
            activityMasters: {
              spiritual: [
                { id: 'vedaCircle', label: { en: 'Veda study circle' } },
              ],
            },
            membership: {
              gentsSenior: 45,
              ladiesSenior: 38,
              gentsYouth: 12,
              ladiesYouth: 10,
            },
            vidyaJyotiSchools: [
              { name: 'Demo community school', village: 'Demo locality' },
            ],
            adoptedVillages: [{ name: 'Demo village' }],
            balVikas: { distinctCentres: 2 },
            regularActivities: {
              spiritual: { studyCircles: { conducted: 'yes' } },
            },
          }
        : {}),
    },
  }
  snapshot.data.samithiProfile = {
    samithiName: unit.samithi,
    samithiCategoryName: unit.category,
    districtName: unit.district,
    stateName: unit.state,
    convenorSaiConnectId: unit.phone,
  }
  if (snapshot.data.membership)
    snapshot.data.membershipProfile = snapshot.data.membership
  snapshot.availability = Object.fromEntries(
    points.map((p) => [
      p.path,
      pathValue(snapshot.data, p.path) == null ? 'unavailable' : 'available',
    ]),
  )
  return snapshot
}
function example(q, source, existing) {
  if (q.readOnly || q.totalOf) return existing
  if (q.type === 'group' || q.type === 'records') {
    const row = (seed = {}) => {
      const r = { ...seed }
      for (const f of fields(q))
        if (matches(f.when, r, source)) r[f.id] = example(f, source, r[f.id])
      return r
    }
    return q.type === 'group' && !Array.isArray(existing)
      ? row(existing)
      : Array.from(
          existing ||
            q.initialRows ||
            Array.from({ length: q.minRows || 0 }, () => ({})),
          (r) => row(r),
        )
  }
  if (existing !== undefined && existing !== null && existing !== '')
    return existing
  if (q.id === 'PR-ESTABLISHED') return 1996
  if (q.type === 'number' || q.type === 'decimal') return q.min || 0
  if (q.type === 'date') return '2025-11-23'
  if (q.type === 'text') return 'Demo response'
  const picks = options(q)
  if (q.type === 'multi')
    return picks
      .filter((o) => !o.exclusive && !o.detail)
      .slice(0, Math.max(1, q.min || 0))
      .map((o) => o.id)
  return (
    picks.find((o) => o.id === 'no' || o.id === 'vacant') ||
    picks.find((o) => !o.detail) ||
    picks[0]
  )?.id
}
export function newForm(
  unit,
  version,
  catalog,
  seed = false,
  source = sourceSnapshot(unit, catalog.period, catalog.dataPoints),
) {
  const answers = {}
  catalog = bindSources(catalog, source)
  const full = seed && unit.phone.endsWith('103'),
    half = seed && unit.phone.endsWith('102')
  for (const q of catalog.questions) {
    if (!matches(q.when, answers, source) || q.active === false) continue
    let v = materialize(q, undefined, source)
    if (full || (half && catalog.questions.indexOf(q) < 64))
      v = materialize(q, example(q, source, v), source)
    if (v !== undefined && v !== null) answers[q.id] = v
  }
  const visibleIds = new Set(visible(catalog, answers, source).map((q) => q.id))
  for (const id of Object.keys(answers))
    if (!visibleIds.has(id)) delete answers[id]
  return {
    unit: {
      phone: unit.phone,
      name: unit.name,
      samithi: unit.samithi,
      state: unit.state,
      district: unit.district,
      category: unit.category,
    },
    version,
    source,
    answers,
    percent: progress(catalog, answers, source).percent,
    confirmations:
      full || half ? { state: true, district: true, samithi: true } : {},
    has_submitted: !!full,
    submitted_at: full ? new Date().toISOString() : null,
    updated_at: new Date().toISOString(),
    history: [],
    audit: [],
    edits: {},
  }
}
