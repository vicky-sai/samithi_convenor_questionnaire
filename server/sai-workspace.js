import { workspace } from './workspace.js'
import { get, versionCatalog } from './store.js'
import { query, transaction } from './database.js'
import {
  accessRules,
  matchedScopes,
  memberRights,
  saiMember,
} from './sai-access.js'
import {
  normaliseOrganisation,
  problem,
  retrieveOrganisation,
} from './organisation-source.js'
import { reviewConvenors, sampleOrganisation } from './organisation-sample.js'
import { publicNumbers, roster } from './fixtures.js'
import { readForms } from './form-store.js'
import { formView, formCatalog } from './presentation.js'
import { bindSources } from '../src/framework.js'

const reviewViewers = {
  9000000104: ['designation', 201, 3, 379],
  9000000105: ['customRole', 501, 2, 19],
  9000000106: ['designation', 301, 1, 1],
}

export function reviewMember(identifier) {
  const phone = String(identifier)
    .toUpperCase()
    .replace(/^DEMO(\d{3})$/, '9000000$1')
  if (!publicNumbers.has(phone)) return null
  const unit = [...reviewConvenors].find(([, number]) => number === phone)
  const assignment = unit
    ? ['designation', 101, 4, unit[0]]
    : reviewViewers[phone]
  if (!assignment) return null
  const [source, id, level, locale] = assignment
  const scope = { AdminLevelID: level, LocaleID: locale }
  return saiMember({
    Success: true,
    Data: {
      MemberID: Number(phone.slice(-3)),
      SaiConnectID: 'DEMO' + phone.slice(-3),
      MemberName: roster.find((r) => r.phone === phone).name,
      RegisteredMobile: phone,
      Designations:
        source === 'designation' ? [{ DesignationID: id, Scope: scope }] : [],
      CustomRoles: phone === '9000000102'
        ? [{ CustomRoleID: 502, Scope: { AdminLevelID: 3, LocaleID: 579 } }]
        : source === 'customRole' ? [{ CustomRoleID: id, Scope: scope }] : [],
    },
  })
}

export function unitLocations(rows, grants) {
  const nodes = new Map(rows.map((r) => [r.key, r]))
  const allowed = new Set(grants.map((g) => g.key))
  const parent = (r) => nodes.get('sc:' + r.parentLevel + ':' + r.parentLocale)
  const units = new Map()
  for (const unit of rows.filter((r) => r.kind === 'unit')) {
    const district = parent(unit),
      state = parent(district),
      national = parent(state)
    const branch = [unit, district, state, national]
    if (
      branch.every((r) => r.active !== false) &&
      branch.some((r) => allowed.has(r.key))
    )
      units.set(unit.key, { unit, district, state })
  }
  return units
}

const databaseKey = (key, review) =>
  review ? key.replace(/^sc:/, 'review:') : key

async function submissions(locations, review, id) {
  const keys = [...locations.keys()].map((k) => databaseKey(k, review))
  if (!keys.length) return []
  return query(
    `SELECT x.source_key AS sourceKey,a.id AS assessmentId,c.source_code AS cycleId,c.name AS cycleName,
    c.reference_start AS dateFrom,c.reference_end AS dateTo,sp.state AS originalState,sp.district AS originalDistrict,
    sp.samithi AS originalUnit,sp.category,fr.code AS framework,r.submitted_at AS submittedAt
    FROM JSON_TABLE(?, '$[*]' COLUMNS (source_key VARCHAR(160) PATH '$')) k
    JOIN unit_crosswalk x ON x.source_key=BINARY k.source_key JOIN assessment a ON a.unit_id=x.unit_id
    JOIN organisation_capture h ON h.id=a.organisation_capture_id AND h.source_mode=?
    JOIN assessment_cycle c ON c.AssessmentCycleID=a.cycle_id
    JOIN cycle_participant sp ON sp.cycle_code=c.source_code AND sp.unitId=a.unit_id
    JOIN framework_version v ON v.id=a.version_id JOIN framework fr ON fr.id=v.framework_id
    JOIN assessment_revision r ON r.id=(SELECT last.id FROM assessment_revision last WHERE last.assessment_id=a.id AND last.status='FROZEN' ORDER BY last.revision_no DESC LIMIT 1)
    WHERE c.status<>'DRAFT' ${id != null ? 'AND a.id=?' : ''}
    ORDER BY c.reference_end DESC,c.reference_start DESC,c.AssessmentCycleID DESC`,
    [
      JSON.stringify(keys),
      review ? 'sample' : 'live',
      ...(id != null ? [id] : []),
    ],
  )
}

async function viewer(member, body, locations, review) {
  const detail = body.action === 'submissionDetail'
  if (!detail && body.action !== 'state')
    throw problem(403, 'This account has read-only submission access.')
  if (
    detail &&
    (!Number.isSafeInteger(body.assessmentId) || body.assessmentId < 1)
  )
    throw problem(400, 'Choose a submission.')
  const list = await submissions(
    locations,
    review,
    detail ? body.assessmentId : null,
  )
  if (detail) {
    if (!list.length) throw problem(404, 'Submission was not found.')
    const row = list[0]
    const [f] = await transaction(
      (q) => readForms(q, { assessmentId: row.assessmentId, frozenOnly: true }),
      true,
    )
    if (!f) throw problem(404, 'Submission was not found.')
    const catalog = bindSources(
      await versionCatalog(row.framework, f.version, row.cycleId, row.category),
      f.source,
    )
    return { record: formView(f, catalog), catalog: formCatalog(catalog) }
  }
  return {
    profile: { role: 'viewer', name: member.name },
    rights: ['responses'],
    cycles: [],
    submissions: list.map(({ sourceKey, framework, ...r }) => {
      const { unit, district, state } = locations.get(
        sourceKey.replace(/^review:/, 'sc:'),
      )
      return {
        ...r,
        unit: { id: unit.key, name: unit.name },
        district: { id: district.key, name: district.name },
        state: { id: state.key, name: state.name },
      }
    }),
  }
}

// The caller supplies a verified identity from the server. Client-supplied scopes are never used.
export async function saiWorkspace(member, body, { review = false } = {}) {
  if (
    review &&
    (!(await get('account', member.phone))?.active ||
      !publicNumbers.has(member.phone))
  )
    throw problem(403, 'This review account is inactive.')
  const rights = review ? [] : await memberRights(member)
  const actor = review ? member.phone : 'sai-' + member.saiId
  const admin = {
    role: 'delegated',
    active: true,
    name: member.name,
    phone: actor,
    rights,
  }
  if (!review)
    await query(
      'INSERT INTO app_user(external_subject) VALUES (?) ON DUPLICATE KEY UPDATE id=id',
      [actor],
    )
  const chooseAdmin = rights.length && body.accessMode === 'admin'
  if (
    chooseAdmin &&
    rights.some((r) => r !== 'responses') &&
    body.action !== 'state'
  )
    return workspace(admin, body)
  const service = review
    ? null
    : (
        await query(
          "SELECT endpoint_path AS path FROM organisation_service WHERE service_code='hierarchy'",
        )
      )[0]
  const adminMode = rights.some((r) => r !== 'responses')
  let rows = []
  if (review || member.assignments.length || rights.includes('responses')) {
    try {
      rows = normaliseOrganisation(
        review
          ? sampleOrganisation()
          : await retrieveOrganisation(service?.path),
      ).rows
    } catch (error) {
      if (!adminMode || (body.accessMode && body.accessMode !== 'admin'))
        throw error
    }
  }
  const scopes = matchedScopes(member, await accessRules(review), rows)
  if (rights.includes('responses'))
    scopes.viewer = rows.filter(
      (r) => r.kind === 'national' && r.active !== false,
    )
  const respondents = unitLocations(rows, scopes.respondent)
  const viewers = unitLocations(rows, scopes.viewer)
  const modes = [
    ...(adminMode ? [{ id: 'admin', name: 'Administration' }] : []),
    ...(scopes.viewer.length
      ? [{ id: 'viewer', name: 'View submissions' }]
      : []),
    ...[...respondents.values()].map(({ unit }) => ({
      id: unit.key,
      name: 'Fill questionnaire · ' + unit.name,
    })),
  ]
  if (!modes.length)
    throw problem(
      403,
      'No active portal access matches your Sai Connect assignments.',
    )
  if (body.action === 'questionLanguage')
    return workspace({ ...admin, rights: [] }, body)
  const mode = body.accessMode || (modes.length === 1 ? modes[0].id : null)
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
    if (body.action === 'state') {
      const scope = scopes.viewer.length === 1 && scopes.viewer[0].kind
      result.groupLevels =
        scope === 'district'
          ? ['unit']
          : scope === 'state'
            ? ['district', 'unit']
            : ['state', 'district', 'unit']
      result.scopeLabel = scopes.viewer.map((s) => s.name).join(' · ')
    }
  } else if (mode === 'admin') result = await workspace(admin, body)
  else {
    if (!['state', 'answer', 'confirm', 'submit', 'skip'].includes(body.action))
      throw problem(403, 'Questionnaire access is required.')
    const { unit, district, state } = respondents.get(mode)
    const participation = await query(
      `SELECT sp.*,a.id AS assessmentId FROM unit_crosswalk x
      JOIN assessment a ON a.unit_id=x.unit_id JOIN organisation_capture h ON h.id=a.organisation_capture_id
      JOIN assessment_cycle c ON c.AssessmentCycleID=a.cycle_id JOIN cycle_participant sp ON sp.cycle_code=c.source_code AND sp.unitId=a.unit_id
      WHERE x.source_key=? AND h.source_mode=?`,
      [databaseKey(unit.key, review), review ? 'sample' : 'live'],
    )
    result = await workspace(
      {
        phone: actor,
        name: member.name,
        active: true,
        role: 'convenor',
        rights: [],
        category: unit.category,
        samithi: unit.name,
        district: district.name,
        state: state.name,
        saiConnectSamithiId: review ? null : unit.locale,
        saiParticipation: participation,
      },
      { ...body, unit: actor },
    )
  }
  if (body.action === 'state')
    Object.assign(result, { accessMode: mode, accessModes: modes })
  return result
}
