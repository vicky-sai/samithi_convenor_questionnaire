import { timeStage } from './request-timing.js'
import { readSettings } from './portal-settings.js'
import { workspace } from './workspace.js'
import { get } from './store.js'
import { query } from './database.js'
import {
  accessRules,
  matchedScopes,
  memberAdminAccess,
  memberRoleChoices,
  saiMember,
} from './sai-access.js'
import {
  normaliseOrganisation,
  problem,
  viewerHierarchy,
} from './organisation-source.js'
import { sampleMember, sampleOrganisation } from './organisation-sample.js'
import { publicNumbers } from './fixtures.js'
import {
  coverageRows,
  viewerCycleCards,
  cycleCards,
  cycleTracker,
  submittedDetail,
} from './submission-tracker.js'

export function reviewMember(identifier) {
  const response = sampleMember(identifier)
  return response && saiMember(response)
}

// Viewers also reach the district, state and national bodies within their grants,
// for cycles that assess those levels. Respondents reach units only.
export function unitLocations(rows, grants, includeInactive = false, bodies = false) {
  if (!grants.length) return new Map()
  const nodes = new Map(rows.map((r) => [r.key, r]))
  const allowed = new Set(grants.map((g) => g.key))
  const parent = (r) => r && nodes.get('sc:' + r.parentLevel + ':' + r.parentLocale)
  const units = new Map()
  for (const unit of rows.filter((r) => r.kind === 'unit')) {
    const district = parent(unit),
      state = parent(district),
      national = parent(state)
    const branch = [national, state, district, unit]
    if (includeInactive || branch.every((r) => r.active !== false)) {
      const grant = branch.find((r) => allowed.has(r.key))
      if (grant) units.set(unit.key, { unit, district, state, rootLevel: grant.kind })
    }
  }
  if (bodies)
    for (const body of rows.filter((r) => r.kind !== 'unit')) {
      const branch = []
      for (let r = body; r; r = parent(r)) branch.unshift(r)
      if (includeInactive || branch.every((r) => r.active !== false)) {
        const grant = branch.find((r) => allowed.has(r.key))
        // Like a unit, a body is placed by the bodies above it.
        if (grant)
          units.set(body.key, {
            unit: body,
            district: null,
            state: body.kind === 'district' ? parent(body) : null,
            rootLevel: grant.kind,
          })
      }
    }
  return units
}

const databaseKey = (key, review) =>
  review ? key.replace(/^sc:/, 'review:') : key

async function viewer(member, body, locations, review) {
  const scope = {
    keys: [...locations.keys()].map((k) => databaseKey(k, review)),
    mode: review ? 'sample' : 'live',
  }
  // Settings decide, per level of the broadest grant for a unit, whether its answers open.
  const levelOf = (row) => locations.get(row.sourceKey.replace(/^review:/, 'sc:')).rootLevel
  const settings = ['submissionDetail', 'cycleTracker'].includes(body.action)
    ? (await readSettings()).settings : null
  const canOpen = (row) => settings?.responseVisibility[levelOf(row)] !== false
  // Printing and downloading also need the answers to open.
  const canDownload = (row) => canOpen(row) && settings?.responseExport[levelOf(row)] !== false
  // Grades show only where switched on for the level, and only once finalised.
  const canGrade = (row) => canOpen(row) && settings?.gradeVisibility[levelOf(row)] === true
  if (body.action === 'submissionDetail')
    return submittedDetail(scope, body, { canExport: canDownload, canOpen, canGrade, draftGrades: false })
  if (
    ![
      'state',
      'trackerCycles',
      'cycleTracker',
      'submissionTracker',
      'dashboard',
      'exportReport',
    ].includes(body.action)
  )
    throw problem(403, 'This account has read-only submission access.')
  if (body.action === 'cycleTracker' && typeof body.cycleId !== 'string')
    throw problem(400, 'Choose an assessment cycle.')
  if (body.action === 'trackerCycles' || (body.action === 'state' && body.masterWorkspace === true)) {
    const cards = await timeStage('cycle_summary', () =>
      viewerCycleCards(scope, body.action === 'state' ? body.cycleId : undefined))
    return body.action === 'trackerCycles' ? { cards } : { ...viewerProfile(member), cards }
  }
  const rows = await coverageRows(scope, { cycleId: body.cycleId })
  if (body.action === 'cycleTracker')
    return cycleTracker(rows, body.filters, levelOf, canOpen)
  const tracker = rows.map((r) => {
    const { unit, state, district } = locations.get(
      r.sourceKey.replace(/^review:/, 'sc:'),
    )
    return {
      assessmentId: r.assessmentId,
      cycleId: r.cycleId,
      cycleName: r.cycleName,
      dateFrom: r.dateFrom,
      dateTo: r.dateTo,
      status: r.status,
      trackerStatus: r.assessmentStatus || 'NOT_STARTED',
      category: r.category,
      submittedAt: r.submittedAt,
      originalState: r.stateName,
      originalDistrict: r.districtName,
      originalUnit: r.unitName,
      unit: { id: unit.key, name: unit.name },
      // A district, state or national body has no district, and a state or the national body no state.
      district: district && { id: district.key, name: district.name },
      state: state && { id: state.key, name: state.name },
    }
  })
  if (body.action === 'submissionTracker') return { tracker }
  if (body.action === 'exportReport') return { records: tracker }
  if (body.action === 'dashboard') {
    // A deactivated cycle is not counted towards progress.
    const counted = rows.filter((r) => !r.cycleDeactivated)
    return {
      total: counted.length,
      submitted: counted.filter((r) => r.status === 'Submitted').length,
    }
  }
  return {
    profile: { role: 'viewer', name: member.name },
    rights: ['responses'],
    cycles: [],
    cards: cycleCards(rows),
    submissions: tracker.filter((r) => r.submittedAt),
    tracker,
  }
}

// unit is a Samithi or Bhajan Mandali, or with kind 'district', 'state' or 'national',
// the body an office bearer answers for. A body has no Samithi profile in Sai Connect.
async function convenorWorkspace(member, actor, body, { unit, district, state }, review) {
  const ownBody = unit.kind != null && unit.kind !== 'unit'
  if (!['state', 'answer', 'confirm', 'submit', 'skip', 'clear'].includes(body.action))
    throw problem(403, 'Questionnaire access is required.')
  const participation = await query(
    `SELECT sp.*,a.id AS assessmentId FROM unit_crosswalk x
    JOIN assessment a ON a.unit_id=x.unit_id JOIN organisation_capture h ON h.id=a.organisation_capture_id
    JOIN assessment_cycle c ON c.AssessmentCycleID=a.cycle_id JOIN cycle_participant sp ON sp.cycle_code=c.source_code AND sp.unitId=a.unit_id
    WHERE x.source_key=? AND h.source_mode=? AND c.coverage_confirmed_at IS NOT NULL
    ORDER BY c.reference_end DESC,c.AssessmentCycleID DESC`,
    [databaseKey(unit.key, review), review ? 'sample' : 'live'],
  )
  const latest = participation[0]
  return workspace(
    {
      phone: actor,
      name: member.name,
      active: true,
      role: 'convenor',
      rights: [],
      category: latest?.category ?? (ownBody ? unit.kind : unit.category),
      samithi: latest?.samithi ?? unit.name,
      district: latest?.district ?? district?.name,
      state: latest?.state ?? state?.name,
      saiConnectSamithiId: review || ownBody ? null : unit.locale,
      saiParticipation: participation,
    },
    { ...body, unit: actor },
  )
}

function viewerProfile(member) {
  return { profile: { role: 'viewer', name: member.name }, rights: ['responses'], cycles: [] }
}

// Only identity information from a validated assignment is shown before hierarchy resolution.
export function viewerIntroduction(member, grants, selected) {
  if (!selected || selected.scopeKind === 'unit' || selected.fill || !selected.assignment.localeName) return null
  const locale = selected.assignment.localeName
  return {
    ...viewerProfile(member),
    accessMode: selected.id,
    accessModes: grants.map(({ id, name }) => ({ id, name })),
    jurisdictions: [{ level: selected.scopeKind, locale, designations: [selected.designation].filter(Boolean) }],
  }
}

// The caller supplies a verified identity from the server. Client-supplied scopes are never used.
export async function saiWorkspace(member, body, { review = false, reviewAdmin = false } = {}) {
  if (
    review &&
    (!(await get('account', member.phone))?.active ||
      !publicNumbers.has(member.phone))
  )
    throw problem(403, 'This review account is inactive.')
  const memberOnly = !review && !reviewAdmin
  const rules = await accessRules(review)
  let choices, selected
  if (memberOnly) {
    const grants = memberRoleChoices(member, rules)
    if (!grants.length) throw problem(403, 'No active access rule matches your Sai Connect assignments.')
    choices = grants.map(({ id, name }) => ({ id, name }))
    selected = body.accessMode ? grants.find(({ id }) => id === body.accessMode)
      : grants.length === 1 ? grants[0] : null
    if (!selected) {
      if (body.action === 'state' && !body.accessMode)
        return { profile: {role:'access', name:member.name}, rights:[], cycles:[], accessModes:choices }
      throw problem(403, 'Select an authorised role to continue.')
    }
    if (body.action === 'state' && body.masterWorkspace === true && body.deferViewerCards === true) {
      const introduction = viewerIntroduction(member, grants, selected)
      if (introduction) return introduction
    }
    member = { ...member, assignments: [selected.assignment] }
  }
  const { rights, translationLanguages } = review || memberOnly
    ? { rights: [], translationLanguages: [] }
    : await memberAdminAccess(member)
  const actor = review ? member.phone : (reviewAdmin ? 'review-admin-' : 'sai-') + member.saiId
  const admin = {
    role: 'delegated',
    active: true,
    name: member.name,
    phone: actor,
    rights,
    translationLanguages,
  }
  if (!review)
    await query(
      'INSERT INTO app_user(external_subject) VALUES (?) ON DUPLICATE KEY UPDATE id=id',
      [actor],
    )
  if (selected?.scopeKind === 'unit' || selected?.fill) {
    if (body.action === 'questionLanguage') return workspace(admin, body)
    const { key, locale, localeName } = selected.assignment
    const unit = { key, locale, name: localeName, ...(selected.fill && { kind: selected.scopeKind }) }
    const result = await convenorWorkspace(member, actor, body, { unit }, false)
    if (body.action === 'state') Object.assign(result, { accessMode: selected.id, accessModes: choices, designation: selected.designation, localeName })
    return result
  }
  const adminMode = rights.length > 0
  let rows = []
  if (review || member.assignments.length) {
    try {
      const [service] = review ? [] : await query(
        "SELECT endpoint_path AS path FROM organisation_service WHERE service_code='hierarchy'",
      )
      rows = await timeStage('hierarchy', () =>
        review ? normaliseOrganisation(sampleOrganisation()).rows : viewerHierarchy(service?.path))
    } catch (error) {
      if (!adminMode || (body.accessMode && body.accessMode !== 'admin'))
        throw error
    }
  }
  const scopes = matchedScopes(member, rules, rows, memberOnly)
  const respondents = unitLocations(rows, scopes.respondent)
  const viewers = unitLocations(rows, scopes.viewer, memberOnly, true)
  // District, state and national bodies whose office bearers answer their own questionnaire.
  const ownBodies = new Map(scopes.levelRespondent.map((node) => [node.key, node]))
  const modes = [
    ...(adminMode ? [{ id: 'admin', name: 'Administration' }] : []),
    ...(scopes.viewer.length
      ? [{ id: 'viewer', name: 'View submissions' }]
      : []),
    ...[...respondents.values()].map(({ unit }) => ({
      id: unit.key,
      name: 'Fill questionnaire · ' + unit.name,
    })),
    ...[...ownBodies.values()].map((node) => ({
      id: node.key,
      name: 'Fill questionnaire · ' + node.name,
    })),
  ]
  if (!modes.length)
    throw problem(
      403,
      'No active portal access matches your Sai Connect assignments.',
    )
  if (body.action === 'questionLanguage')
    return workspace({ ...admin, rights: [] }, body)
  const mode = selected ? 'viewer'
    : body.accessMode || (modes.length === 1 ? modes[0].id : null)
  if (!mode && body.action === 'state')
    return {
      profile: { role: 'access', name: member.name },
      rights: [],
      cycles: [],
      accessModes: modes,
    }
  if (!modes.some((m) => m.id === mode))
    throw problem(403, 'Choose an authorised workspace.')
  let result
  if (mode === 'viewer') {
    result = await viewer(member, body, viewers, review)
    if (body.action === 'state' || body.action === 'trackerCycles') {
      const scope = scopes.viewer.length === 1 && scopes.viewer[0].kind
      result.groupLevels =
        scope === 'district' || scope === 'unit'
          ? ['unit']
          : scope === 'state'
            ? ['district', 'unit']
            : ['state', 'district', 'unit']
      result.jurisdictions = scopes.viewer.map(s => ({
        level: s.kind, locale: selected?.assignment.localeName || s.name, scope: s.name, designations: s.designations || [],
      }))
      result.scopeLabel = scopes.viewer.map((s) => s.name).join(' · ')
    }
  } else if (mode === 'admin') {
    if (body.action === 'viewResponse')
      throw problem(
        403,
        'Open submitted responses in the submissions workspace.',
      )
    const keys = [...viewers.keys()].map((k) => databaseKey(k, review))
    admin.saiViewUnitIds = new Set(
      keys.length
        ? (
            await query(
              `SELECT x.unit_id AS id FROM JSON_TABLE(?, '$[*]' COLUMNS (source_key VARCHAR(160) PATH '$')) k
       JOIN unit_crosswalk x ON x.source_key=BINARY k.source_key`,
              [JSON.stringify(keys)],
            )
          ).map((row) => row.id)
        : [],
    )
    result = await workspace(admin, body)
  } else {
    result = await convenorWorkspace(member, actor, body,
      ownBodies.has(mode) ? { unit: ownBodies.get(mode) } : respondents.get(mode), review)
    if (body.action === 'state')
      result.designation = [...scopes.respondent, ...scopes.levelRespondent]
        .find(s => s.key === mode)?.designations?.join(' · ')
  }
  if (body.action === 'state')
    Object.assign(result, { accessMode: selected?.id || mode, accessModes: choices || modes })
  return result
}
