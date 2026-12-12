import {questionOutcomes} from './question-assessment-job.js'
import { gradeOutcomes } from './gradation-results.js'
import { query, transaction, json } from './database.js'
import { readForms } from './form-store.js'
import { versionCatalog } from './store.js'
import { formView, formCatalog } from './presentation.js'
import { bindSources } from '../src/framework.js'
import { problem } from './organisation-source.js'
import { cycleActiveSql, participantSql } from './cycle-window.js'
import { levelOf } from '../src/data/admin-levels.js'

const parentJoin = (alias, child) => `LEFT JOIN organisation_snapshot ${alias}
  ON ${alias}.AssessmentCycleID=c.AssessmentCycleID AND ${alias}.AdminLevelID=${child}.ParentAdminLevelID
  AND ${alias}.LocaleID=${child}.ParentLocaleID`

// Materialise the authorised keys once. A direct JSON_TABLE join can rescan the national list for each unit.
const scopedUnits = `JOIN (
    SELECT DISTINCT x.source_key,x.unit_id
    FROM JSON_TABLE(?, '$[*]' COLUMNS (source_key VARCHAR(160) PATH '$')) k
    STRAIGHT_JOIN unit_crosswalk x ON x.source_key=BINARY k.source_key
  ) x ON x.unit_id=u.unit_id`

const coverageJoins = keys => `FROM assessment_cycle c JOIN snapshot_import i ON i.id=c.snapshot_generation
    JOIN organisation_capture h ON h.id=i.capture_id
    JOIN organisation_snapshot u ON u.AssessmentCycleID=c.AssessmentCycleID AND u.selected=1
    JOIN cycle_framework cf ON cf.cycle_id=c.AssessmentCycleID AND cf.category_id=u.category_id
    JOIN category cat ON cat.id=u.category_id AND ${participantSql('u', 'cat')}
    ${keys ? scopedUnits : ''}
    LEFT JOIN assessment a ON a.cycle_id=c.AssessmentCycleID AND a.unit_id=u.unit_id AND a.organisation_capture_id=h.id`

// d, s and n are the first, second and third ancestors of the participant u. For a unit they are its
// district, state and national body. A district, state or national participant has fewer ancestors,
// so its own level and those below it are left empty. Units still need all three, as before.
const ancestor = (ofUnit, ofDistrict, ofState, column) =>
  `CASE u.level_kind WHEN 'unit' THEN ${ofUnit}.${column} WHEN 'district' THEN ${ofDistrict}.${column}` +
  (ofState ? ` WHEN 'state' THEN ${ofState}.${column}` : '') +
  ` END`

// The snapshot determines the denominator. All restrictions passed here originate on the server.
export async function coverageRows(
  { keys, mode, allowedParticipants },
  { cycleId, assessmentId } = {},
) {
  if (keys && !keys.length) return []
  const rows = await query(
    `SELECT c.source_code AS cycleId,c.name AS cycleName,LOWER(c.status) AS cycleStatus,
    NOT ${cycleActiveSql('c.')} AS cycleDeactivated,c.reference_start AS dateFrom,c.reference_end AS dateTo,cat.code AS category,
    ${ancestor('n', 's', 'd', 'unit_id')} AS nationalId,${ancestor('n', 's', 'd', 'name')} AS nationalName,
    ${ancestor('s', 'd', null, 'unit_id')} AS stateId,${ancestor('s', 'd', null, 'name')} AS stateName,
    IF(u.level_kind='unit',d.unit_id,NULL) AS districtId,IF(u.level_kind='unit',d.name,NULL) AS districtName,
    u.unit_id AS unitId,u.name AS unitName,
    a.id AS assessmentId,a.status AS assessmentStatus,latest.lock_version AS revision,fr.code AS framework,
    frozen.submitted_at AS submittedAt,frozen.revision_no AS revisionNo,
    CASE WHEN latest.status='FROZEN' THEN 'Submitted'
      WHEN latest.id IS NOT NULL OR a.status IN ('IN_PROGRESS','REOPENED') THEN 'In Progress'
      ELSE 'Not Started' END AS status ${keys ? ',x.source_key AS sourceKey' : ''}
    ${coverageJoins(keys)}
    ${parentJoin('d', 'u')} ${parentJoin('s', 'd')} ${parentJoin('n', 's')}
    LEFT JOIN framework_version v ON v.id=a.version_id LEFT JOIN framework fr ON fr.id=v.framework_id
    LEFT JOIN assessment_revision latest ON latest.id=(SELECT r.id FROM assessment_revision r WHERE r.assessment_id=a.id ORDER BY r.revision_no DESC LIMIT 1)
    LEFT JOIN assessment_revision frozen ON frozen.id=(SELECT r.id FROM assessment_revision r WHERE r.assessment_id=a.id AND r.status='FROZEN' ORDER BY r.revision_no DESC LIMIT 1)
    WHERE c.coverage_confirmed_at IS NOT NULL AND (u.level_kind<>'unit' OR n.unit_id IS NOT NULL) ${mode ? 'AND h.source_mode=?' : ''}
    ${cycleId != null ? 'AND c.source_code=?' : ''} ${assessmentId != null ? 'AND a.id=?' : ''}
    ORDER BY c.reference_end DESC,c.AssessmentCycleID DESC,n.name,s.name,d.name,u.name,u.unit_id`,
    [
      ...(keys ? [JSON.stringify(keys)] : []),
      ...(mode ? [mode] : []),
      ...(cycleId != null ? [cycleId] : []),
      ...(assessmentId != null ? [assessmentId] : []),
    ],
  )
  if (!allowedParticipants) return rows
  const allowed = new Map()
  for (const id of new Set(rows.map((r) => r.cycleId)))
    allowed.set(
      id,
      new Set((await allowedParticipants(id)).map((r) => r.unitId)),
    )
  return rows.filter((r) => allowed.get(r.cycleId).has(r.unitId))
}

function counts(rows) {
  const required = rows.length,
    submitted = rows.filter((r) => r.status === 'Submitted').length
  return completionCounts(required, submitted)
}

function completionCounts(required, submitted) {
  return {
    required,
    submitted,
    pending: required - submitted,
    percent: required ? Math.round((100 * submitted) / required) : 0,
  }
}
function group(rows, prop) {
  return Map.groupBy(rows, (r) => r[prop])
}
// Unit cycles always show Samithis and Bhajan Mandalis. A level cycle shows its own level.
function cardCategories(codes) {
  const levels = [...new Set(codes)].filter((code) => levelOf(code) !== 'unit')
  return levels.length ? levels : ['samithi', 'bhajan-mandali']
}
export function cycleCards(rows) {
  return Array.from(group(rows, 'cycleId'), ([id, units]) => {
    const { cycleName: name, dateFrom, dateTo, cycleStatus: status, cycleDeactivated } = units[0]
    return {
      id,
      name,
      dateFrom,
      dateTo,
      status,
      deactivated: Boolean(cycleDeactivated),
      categories: Object.fromEntries(
        cardCategories(units.map((u) => u.category)).map((k) => [
          k,
          counts(units.filter((u) => u.category === k)),
        ]),
      ),
    }
  })
}
// The sign-in listing needs only the latest revision's status for each covered unit.
export async function viewerCycleCards({ keys, mode }, cycleId) {
  if (!keys.length) return []
  const rows = await query(
    `SELECT c.source_code AS id,c.name,c.reference_start AS dateFrom,c.reference_end AS dateTo,
      LOWER(c.status) AS status,MAX(NOT ${cycleActiveSql('c.')}) AS deactivated,cat.code AS category,COUNT(*) AS required,
      COUNT(CASE WHEN (SELECT r.status FROM assessment_revision r WHERE r.assessment_id=a.id
        ORDER BY r.revision_no DESC LIMIT 1)='FROZEN' THEN 1 END) AS submitted
      ${coverageJoins(keys)}
      WHERE c.coverage_confirmed_at IS NOT NULL AND h.source_mode=?
      ${cycleId != null ? 'AND c.source_code=?' : ''}
      GROUP BY c.AssessmentCycleID,c.source_code,c.name,c.reference_start,c.reference_end,c.status,cat.code
      ORDER BY c.reference_end DESC,c.AssessmentCycleID DESC`,
    [JSON.stringify(keys), mode, ...(cycleId != null ? [cycleId] : [])],
  )
  return Array.from(group(rows, 'id'), ([id, categories]) => {
    const { name, dateFrom, dateTo, status, deactivated } = categories[0]
    const counts = Object.fromEntries(
      cardCategories(categories.map((row) => row.category)).map((k) => [k, completionCounts(0, 0)]),
    )
    for (const row of categories)
      counts[row.category] = completionCounts(Number(row.required), Number(row.submitted))
    return { id, name, dateFrom, dateTo, status, deactivated: Boolean(Number(deactivated)), categories: counts }
  })
}

function options(rows, level) {
  return Array.from(group(rows, level + 'Id'), ([id, items]) => ({
    id,
    name: items[0][level + 'Name'],
  })).filter((option) => option.id != null)
}
const trackerLevels = ['national', 'state', 'district']
export function cycleTracker(rows, filter = {}, rootFor = () => 'national', canOpen = () => true) {
  if (!filter || typeof filter !== 'object' || Array.isArray(filter))
    throw problem(400, 'Choose valid tracker filters.')
  const states = options(rows, 'state'),
    stateRows = rows.filter(
      (r) => !filter.state || String(r.stateId) === String(filter.state),
    )
  const districts = options(stateRows, 'district')
  const term = String(filter.search || '')
    .trim()
    .toLocaleLowerCase()
  const filtered = stateRows.filter(
    (r) =>
      (!filter.district || String(r.districtId) === String(filter.district)) &&
      (!filter.category || filter.category === r.category) &&
      (!filter.status || filter.status === r.status) &&
      r.unitName.toLocaleLowerCase().includes(term),
  )
  function branches(items, levels) {
    const [level, ...rest] = levels
    // District, state and national participants are not grouped at their own level or below.
    if (level && items.every((r) => r[level + 'Id'] == null)) return branches(items, rest)
    if (!level)
      return items.map((row) => {
        const { unitId: id, unitName: name, category, status, revisionNo, revision, assessmentId } = row
        return {
          id,
          name,
          category,
          status,
          assessmentId: revisionNo ? assessmentId : null,
          revision,
          // The unit's status stays visible; only its answers are withheld.
          ...(!canOpen(row) && { answersHidden: true }),
        }
      })
    return Array.from(group(items, level + 'Id'), ([id, children]) => ({
      id,
      level,
      name: children[0][level + 'Name'],
      ...counts(children),
      children: branches(children, rest),
    }))
  }
  const categories = [
    ...new Set(
      stateRows
        .filter(
          (r) =>
            !filter.district ||
            String(r.districtId) === String(filter.district),
        )
        .map((r) => r.category),
    ),
  ]
  // Overlapping assignments use the broadest grant for each unit, so it appears once.
  const roots = Map.groupBy(filtered, rootFor)
  const availableRoots = new Set(rows.map(rootFor))
  const firstLevel = trackerLevels.findIndex((level) => availableRoots.has(level))
  return {
    levels:
      firstLevel < 0
        ? []
        : trackerLevels
            .slice(firstLevel)
            .filter((level) => rows.some((r) => r[level + 'Id'] != null)),
    states,
    districts,
    categories,
    summary: counts(filtered),
    tree: trackerLevels.flatMap((level, index) =>
      branches(roots.get(level) || [], trackerLevels.slice(index)),
    ),
  }
}

export async function submittedDetail(
  scope,
  body,
  // canGrade, for pillar and overall grades, follows canEvaluate unless decided per unit.
  // draftGrades shows grades not yet finalised, marked draft; otherwise only final grades show.
  { canExport, canWorkbook = false, canEvaluate = true, canGrade = canEvaluate, canOpen = () => true, draftGrades = true },
) {
  if (
    !Number.isSafeInteger(body.assessmentId) ||
    body.assessmentId < 1 ||
    (body.revisionNo != null &&
      (!Number.isSafeInteger(body.revisionNo) || body.revisionNo < 1))
  )
    throw problem(400, 'Choose a submitted revision.')
  // canExport is either fixed or decided per unit, once the unit is known.
  const perUnit = typeof canExport === 'function'
  if (body.output && !(body.output === 'workbook' ? canWorkbook : perUnit || canExport))
    throw problem(403, 'Export permission is required.')
  const [row] = await coverageRows(scope, body)
  if (!row?.revisionNo) throw problem(404, 'Submission was not found.')
  if (!canOpen(row))
    throw problem(403, 'Answers are not shown at your level. The tracker still shows which units have submitted.')
  if (perUnit) canExport = canExport(row)
  if (typeof canGrade === 'function') canGrade = canGrade(row)
  if (body.output && body.output !== 'workbook' && !canExport)
    throw problem(403, 'Answers cannot be printed or downloaded at your level.')
  const revisionNo = body.revisionNo ?? row.revisionNo
  const result = await transaction(async (q) => {
    const revisions = await q(
      "SELECT revision_no AS number,submitted_at AS submittedAt,id FROM assessment_revision WHERE assessment_id=? AND status='FROZEN' ORDER BY revision_no DESC",
      [row.assessmentId],
    )
    const rev = revisions.find((r) => r.number === revisionNo)
    if (!rev) throw problem(404, 'Submitted revision was not found.')
    const [f] = await readForms(q, {
      assessmentId: row.assessmentId,
      frozenOnly: true,
      revisionNo,
    })
    const [run] = canEvaluate
      ? await q(
          "SELECT e.id FROM evaluation_run e JOIN assessment a ON a.id=? AND a.version_id=e.version_id WHERE e.revision_id=? AND e.engine_version NOT IN ('question-assessment-v1','pillar-gradation-v1','overall-gradation-v1') AND e.authoritative=1 AND e.status='COMPLETE' ORDER BY e.id DESC LIMIT 1",
          [row.assessmentId, rev.id],
        )
      : []
    const outcomes = run
      ? await q(
          "SELECT stage,target_code AS target,outcome,COALESCE(JSON_UNQUOTE(JSON_EXTRACT(trace,'$.explanation')),JSON_UNQUOTE(JSON_EXTRACT(trace,'$.reason')),JSON_UNQUOTE(JSON_EXTRACT(evidence,'$.explanation'))) AS reason FROM evaluation_result WHERE run_id=? AND stage IN ('INDICATOR','PILLAR','OVERALL') ORDER BY id",
          [run.id],
        )
      : []
    const findings = run
      ? await q(
          'SELECT r.target_code AS target,f.details FROM finding f JOIN rule_definition r ON r.id=f.rule_id WHERE f.run_id=? ORDER BY f.id',
          [run.id],
        )
      : []
    const levelOne=canEvaluate ? await questionOutcomes(q,rev.id) : {outcomes:[],findings:[]}
    const graded = canGrade ? await gradeOutcomes(q, rev.id, { finalOnly: !draftGrades }) : { outcomes: [], findings: [] }
    return {
      f,
      revisions: revisions.map(({ number, submittedAt }) => ({
        number,
        submittedAt,
      })),
      outcomes: [...outcomes,...levelOne.outcomes,...graded.outcomes],
      findings: findings.map(({ target, details }) => {
        const data = json(details)
        return {
          target,
          text:
            typeof data === 'string'
              ? data
              : [
                  data?.title,
                  data?.description,
                  data?.message,
                  data?.text,
                  data?.label?.en,
                ]
                  .filter((v) => typeof v === 'string')
                  .join(' · ') || target,
        }
      }).concat(levelOne.findings, graded.findings),
    }
  }, true)
  const { f, revisions, outcomes, findings } = result
  const source = f.source ?? { data: {} }
  const catalog = bindSources(
    await versionCatalog(row.framework, f.version, row.cycleId, row.category),
    source,
  )
  const safe = formView({ ...f, source }, catalog)
  const locales = await query(
    'SELECT locale_code AS code FROM translation_release_locale WHERE release_id=?',
    [catalog.translationReleaseId],
  )
  const submitEvent = f.audit?.findLast((e) => e.action === 'Submitted')
  const submittedBy =
    f.submittedBy ||
    (submitEvent?.actor === f.unit.phone ? f.unit.name : submitEvent?.actor) ||
    null
  const {
    unitName,
    category,
    stateName,
    districtName,
    cycleName,
    dateFrom,
    dateTo,
    assessmentStatus,
  } = row
  return {
    header: {
      unitName,
      category,
      stateName,
      districtName,
      cycleName,
      dateFrom,
      dateTo,
      assessmentStatus,
      revisionNo,
      submittedAt: f.submitted_at,
      submittedBy,
    },
    record: {
      answers: safe.answers,
      skipped: safe.skipped,
      source: safe.source,
      version: f.version,
      revision: f.revision,
      has_submitted: true,
      submitted_at: f.submitted_at,
    },
    catalog: formCatalog(catalog),
    locales: locales.map((l) => l.code),
    revisions,
    canExport, canWorkbook, canEvaluate, canGrade,
    outcomes,
    findings,
  }
}
