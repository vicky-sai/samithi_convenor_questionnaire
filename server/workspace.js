import { unitProfileConfirmed, unitProfileFields } from '../src/framework.js'
import { once } from './idempotency.js'
import {failedAssessments, runQuestionAssessments} from './question-assessment-job.js'
import { coverageRows, cycleCards, cycleTracker, submittedDetail } from './submission-tracker.js'
import { issueMemberCode, validateMember } from './sai-login.js'
import { memberIdentifier, saiAdminLevelIds } from '../src/data/sai-access.js'
import { manageSaiAccess } from './sai-access.js'
import { manageMasterDraft } from './framework-editions.js'
import { runGradation, unconfiguredCategories } from './gradation-job.js'
import { finaliseGrades, reopenGrades } from './grade-finalisation.js'
import { cycleGradationIssues, cycleGradationView, gradationView, publishIssues, saveCycleGradation, saveGradation } from './gradation-admin.js'
import { savePublishedAssessment } from './published-assessment.js'
import { applyTranslationFixes, translationFixes } from './translation-fixes.js'
import { addCycleOption, cycleOptions } from './cycle-options.js'
import { changeCycleLimits, cycleLimits } from './cycle-limits.js'
import { reorderCycleOptions } from './cycle-option-order.js'
import { masterFrameworkId } from '../src/data/cycle-questionnaire.js'
import { applyCycleQuestions } from './cycle-questionnaire.js'
import { deleteProfilePoint } from './sai-connect-catalog.js'
import { activityMaster, saiConnectSnapshot } from './sai-connect.js'
import { readChoiceLists, saveChoiceLists } from './choice-lists.js'
import { questionnaireDocument } from './questionnaire-document.js'
import { activityTypes, choiceListIssue, endpointError } from '../src/data/choice-lists.js'
import {
  snapshotActions,
  snapshotAction,
  organisationEndpointSettings,
  recordImportFailure,
} from './organisation-snapshot.js'
import { formSummaries, readForms, saveForm } from './form-store.js'
import { displayCode } from '../src/data/definition-codes.js'
import { isDeepStrictEqual } from 'node:util'
import { englishCopy } from '../src/data/translation-text.js'
import { allowedRights, canEditTranslations } from '../src/data/roles.js'
import { currentRights } from '../src/data/permissions.js'
import { settingsView, saveSetting, readSettings, respondentLanguages } from './portal-settings.js'
import { cycleActiveSql } from './cycle-window.js'
import { adminLevels, isLevelMaster, levelMaster, levelOf } from '../src/data/admin-levels.js'
import { draftAdditions, addFromDraft } from './version-additions.js'
import { catalogNeeds, definitionNeeds } from './permission-changes.js'
import { query, transaction, json } from './database.js'
import { languagePacks, publishedChoices } from './catalog-store.js'
import {
  checkEnglishEdits,
  translationGroups,
  wordingFields,
  setPhraseStatus,
  sharedQuestion,
  trackEnglishChanges,
  missingQuestionTranslation,
  languageGaps,
  questionLanguages,
  sameForEditors,
  withLatestTranslations,
} from './question-languages.js'
import {
  get,
  list,
  put,
  versionCatalog,
  publish,
  saveDrafts,
  indicatorCodeOwners,
  hasUnitForm,
} from './store.js'
import { listCycles, saveCycle, extendCycleClose, setCycleActive, setCycleLanguages, cycleLanguageGaps, covers, formKey, cycleAudit } from './cycles.js'
import { formView, formCatalog } from './presentation.js'
import { newForm, grants, publicNumbers } from './fixtures.js'
import { removedChoices, removedFields, removedItemUse, removedName, validId, validateCatalog } from './definitions.js'
import { targetUses, usesSentence } from '../src/data/dependencies.js'
import {
  bindSources,
  label,
  sectionTitle,
  issue,
  materialize,
  progress,
  visible,
  applyCardEdit,
  assessmentSummary,
  sourceLocked,
} from '../src/framework.js'

// Sai Connect choice lists, under Integration settings.
const choiceListActions = ['getChoiceLists', 'saveChoiceLists', 'checkActivityMaster']
export function reject(status, message) {
  throw Object.assign(new Error(message), { status })
}
const now = () => new Date().toISOString()
// A stale conflict means the caller's copy is out of date and must be reloaded.
// Other 409 responses, such as an indicator number in use, keep the edit open.
function staleConflict(message) {
  throw Object.assign(new Error(message), { status: 409, stale: true })
}
const conflict = () =>
  staleConflict(
    'Another session saved a change. Refresh the latest version and try again.',
  )
const event = (actor, action, detail) => ({
  actor: actor.phone,
  action,
  detail,
  created_at: now(),
})
const permits = (p, right) =>
  p.rights.includes(right) && (p.role !== 'translator' || right === 'translate')
function requireRight(p, right) {
  if (!permits(p, right))
    reject(403, 'This action needs ' + right + ' permission.')
}
// Any of the framework and cycle editing permissions, or publishing.
const editRights = ['frameworks', 'assessment', 'cycles', 'dataPoints', 'publish']
const permitsAny = (p, rights) => rights.some((right) => permits(p, right))
function requireAny(p, rights) {
  if (!permitsAny(p, rights))
    reject(403, 'This action needs ' + rights.join(' or ') + ' permission.')
}
// A change that touches several parts needs the permission for each part.
function requireAll(p, needs) {
  for (const right of needs) requireRight(p, right)
}
// A saved answer choice or field can be removed only while no published version of the
// framework has it and nothing in the draft uses it. Returns the paths validateCatalog may
// let go.
async function removableItems(next, prior, framework) {
  const removed = [...removedChoices(next, prior), ...removedFields(next, prior)]
  if (!removed.length) return new Set()
  const published = await publishedChoices(query, removed, framework)
  const kept = removed.find((r) => published.has(r.path))
  if (kept)
    reject(400, `${removedName(kept)} is in a published version, so it cannot be removed. ` +
      (kept.option ? 'Untick Active in its choice settings to hide it instead.' : 'Answers may use it.'))
  const use = removedItemUse(next, prior, removed)
  if (use) reject(400, use)
  return new Set(removed.map((r) => r.path))
}
async function write(kind, id, data, revision) {
  if (await put(kind, id, data, revision)) return
  // A framework is written with the revision read in the same request, so
  // another save landed while this one was being prepared.
  if (kind === 'framework')
    throw Object.assign(
      new Error('Another session saved a change. Refresh the latest version and try again.'),
      { status: 409, stale: true, draftRace: true },
    )
  conflict()
}

// A phrase as the Translations screen shows it in one language.
const phraseText = ({ node, prop, english }, locale, dictionary) =>
  node[prop]?.[locale] ?? dictionary[english] ?? ''
const phraseStatus = (item, key, locale) =>
  item.reviewByPhrase?.[key]?.[locale] ||
  item.translationStatus?.[locale] ||
  'draft'
// The phrase still has the English, wording and status the translator saw.
const phraseUnchanged = (item, field, seen, locale, dictionary) =>
  Boolean(field && seen) &&
  field.english === seen.english &&
  phraseText(field, locale, dictionary) === seen.text &&
  phraseStatus(item, field.key, locale) === seen.status

// One evidence-only indicator or data point, put into the latest draft. A copy
// that is out of date conflicts only when someone changed the same item.
function withDefinition(prior, definition, rebased) {
  const key = definition?.key
  if (
    !['indicators', 'dataPoints'].includes(key) ||
    !definition.item ||
    typeof definition.item !== 'object'
  )
    reject(400, 'Choose an item to save.')
  const list = prior[key] || []
  const item = structuredClone(definition.item)
  const current = list.find((entry) => entry.id === item.id)
  if (definition.isNew) {
    if (current)
      reject(
        409,
        key === 'indicators'
          ? 'This indicator number is already in use.'
          : 'This data point code is already in use.',
      )
    return { ...prior, [key]: [...list, item] }
  }
  if (!current) conflict()
  let next = item
  if (rebased) {
    if (!sameForEditors(current, definition.opened)) conflict()
    checkEnglishEdits(item, definition.opened)
    next = withLatestTranslations(item, current)
  }
  return {
    ...prior,
    [key]: list.map((entry) => (entry.id === next.id ? next : entry)),
  }
}

// A new order for one list. It applies only to the order it was made from.
// Samithis and Bhajan Mandalis of the latest live organisation capture whose name, district
// or Sai Connect ID matches, for choosing the unit a convenor preview shows.
async function previewUnits(search) {
  const text = typeof search === 'string' ? search.trim() : ''
  if (text.length < 2 || text.length > 80)
    reject(400, 'Enter at least two letters of a Samithi or district name, or a Sai Connect ID.')
  const like = '%' + text.replace(/[\\%_]/g, (c) => '\\' + c) + '%'
  return query(
    `SELECT CAST(n.locale_id AS CHAR) AS id,n.name,cat.code AS category,d.name AS district,s.name AS state
     FROM organisation_capture_unit n
     JOIN (SELECT id FROM organisation_capture WHERE source_mode='live' ORDER BY captured_at DESC,id DESC LIMIT 1) h
       ON h.id=n.capture_id
     LEFT JOIN organisation_capture_unit d ON d.capture_id=n.capture_id AND d.unit_id=n.parent_id
     LEFT JOIN organisation_capture_unit s ON s.capture_id=n.capture_id AND s.unit_id=d.parent_id
     LEFT JOIN category cat ON cat.id=n.category_id
     WHERE n.kind='unit' AND (n.name LIKE ? OR d.name LIKE ? OR CAST(n.locale_id AS CHAR)=?)
     ORDER BY n.name,n.locale_id LIMIT 25`,
    [like, like, text],
  )
}
// The Samithis and Bhajan Mandalis where a member holds a role in Sai Connect, found from the
// member's Sai Connect ID or mobile number, for choosing the unit a convenor preview shows.
// Only the units and role names are returned, not the member's details.
async function previewConvenorUnits(identifier) {
  if (!memberIdentifier(identifier))
    reject(400, 'Enter the convenor’s 6-digit Sai Connect ID or 10-digit mobile number.')
  const member = await validateMember(identifier)
  const units = new Map()
  for (const assignment of member.assignments) {
    if (assignment.level !== saiAdminLevelIds.unit) continue
    const unit = units.get(assignment.locale) || {
      id: assignment.locale,
      name: typeof assignment.localeName === 'string' ? assignment.localeName : undefined,
      designations: [],
    }
    if (typeof assignment.name === 'string' && assignment.name && !unit.designations.includes(assignment.name))
      unit.designations.push(assignment.name)
    units.set(assignment.locale, unit)
  }
  if (!units.size)
    reject(404, 'This member holds no Samithi or Bhajan Mandali role in Sai Connect. Enter a convenor’s Sai Connect ID or mobile number.')
  return [...units.values()]
}
function previewPeriod(from, to) {
  const day = (value) =>
    typeof value === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    !Number.isNaN(Date.parse(value + 'T00:00:00Z')) &&
    new Date(value + 'T00:00:00Z').toISOString().slice(0, 10) === value
  if (!day(from) || !day(to) || from > to)
    reject(400, 'Enter a reporting period whose start date is on or before its end date.')
  return { from, to }
}
function withPreviewQuestion(catalog, question) {
  if (
    !question ||
    typeof question !== 'object' ||
    Array.isArray(question) ||
    typeof question.id !== 'string' ||
    !question.id
  )
    reject(400, 'Choose a question to preview.')
  const questions = catalog.questions.some((q) => q.id === question.id)
    ? catalog.questions.map((q) => (q.id === question.id ? question : q))
    : [...catalog.questions, question]
  return { ...catalog, questions }
}
function withOrder(prior, order) {
  const key = order?.key
  if (
    !['sections', 'questions', 'dataPoints'].includes(key) ||
    !Array.isArray(order.ids) ||
    !Array.isArray(order.previous)
  )
    reject(400, 'Choose a list to reorder.')
  const list = prior[key] || []
  if (!isDeepStrictEqual(list.map((item) => item.id), order.previous))
    conflict()
  const byId = new Map(list.map((item) => [item.id, item]))
  if (
    order.ids.length !== list.length ||
    new Set(order.ids).size !== list.length ||
    order.ids.some((id) => !byId.has(id))
  )
    reject(400, 'Choose a list to reorder.')
  return { ...prior, [key]: order.ids.map((id) => byId.get(id)) }
}
function scoped(p, unit) {
  if (publicNumbers.has(p.phone) && !publicNumbers.has(unit.phone)) return false
  if (p.role === 'dp')
    return p.state === unit.state && p.district === unit.district
  if (p.role === 'state') return p.state === unit.state
  if (p.role === 'convenor')
    return p.phone === unit.phone || p.unitIds?.includes(unit.phone)
  return true
}
function summary(f) {
  return {
    ...f.unit,
    assessmentId:f.assessmentId,
    captureId: f.captureId,
    revision: f.revision,
    version: f.version,
    percent: f.percent,
    corrections: Object.keys(f.confirmations).filter(
      (k) => f.confirmations[k] === false,
    ),
    has_submitted: f.has_submitted,
    updated_at: f.updated_at,
    submitted_at: f.submitted_at,
  }
}
async function unitForm(unit, cycle, create, assigned = null) {
  const key = formKey(unit.phone, cycle.id)
  const read = async () => assigned
    ? (await readForms(query,{assessmentId:assigned.assessmentId}))[0]
    : get('form',key)
  let form = await read()
  if (assigned && form) form.unit.phone = unit.phone
  if (!form && (!create || !cycle.writable)) return {}
  const category = form?.unit.category || unit.category
  const v = form?.version ?? cycle.bindings[category]
  const catalog = await versionCatalog(
    cycle.bindingSources[category],
    v,
    cycle.id,
    category,
  )
  if (!catalog) reject(409, 'This unit needs a published framework.')
  catalog.period = form?.source?.period || {
    from: cycle.dateFrom,
    to: cycle.dateTo,
  }
  const liveUnit = !publicNumbers.has(unit.phone)
  const upgrade =
    form &&
    liveUnit &&
    create &&
    cycle.writable &&
    !form.has_submitted &&
    !form.history.length &&
    unit.saiConnectSamithiId &&
    (form.source.provider !== 'Sai Connect' ||
      form.source.status === 'unlinked')
  if (!form || upgrade) {
    const source = liveUnit
      ? await saiConnectSnapshot(unit, catalog)
      : undefined
    if (upgrade) {
      const bound = bindSources(catalog, source)
      const answers = { ...form.answers }
      for (const q of bound.questions) {
        // Rows from Sai Connect replace any rows prepared before the unit was linked.
        const value = materialize(q, q.sourceRows ? undefined : answers[q.id], source)
        if (value !== undefined) answers[q.id] = value
      }
      const visibleIds = new Set(
        visible(bound, answers, source).map((q) => q.id),
      )
      for (const key of Object.keys(answers))
        if (!visibleIds.has(key)) delete answers[key]
      const next = {
        ...form,
        source,
        answers,
        percent: progress(bound, answers, source).percent,
        updated_at: now(),
      }
      if (!(await transaction((q) => saveForm(q, next, form.revision, true, assigned?.unitId))))
        conflict()
    } else {
      const data = { ...newForm(unit, v, catalog, false, source), cycleId: cycle.id }
      if (assigned) await transaction(q => saveForm(q,data,null,false,assigned.unitId))
      else await put('form',key,data,null)
    }
    form = await read()
    if (assigned && form) form.unit.phone = unit.phone
  }
  const previous = create && !form.has_submitted && form.history.findLast(r => r.has_submitted)
  const previousCatalog = previous && bindSources(catalog, previous.source)
  return {
    form,
    catalog: bindSources(catalog, form.source),
    previousSubmission: previous ? {record: formView(previous, previousCatalog), catalog: formCatalog(previousCatalog)} : null,
  }
}
// The unit's last submitted answers from an earlier cycle, read-only, when the settings
// allow it: the most recent cycle by reporting period that is not deactivated.
async function previousCycleAnswers(form, cycle) {
  if (form?.unitId == null || !(await readSettings()).settings.previousCycleAnswers.convenors) return null
  const [earlier] = await query(
    `SELECT a.id AS assessmentId,c.source_code AS cycleId,c.name AS cycleName,cat.code AS category,
      f.code AS source,v.version_no AS version
    FROM assessment a JOIN assessment_cycle c ON c.AssessmentCycleID=a.cycle_id
    JOIN assessment_cycle cur ON cur.source_code=?
    JOIN category cat ON cat.id=a.category_id
    JOIN cycle_framework b ON b.cycle_id=a.cycle_id AND b.category_id=a.category_id
    JOIN framework f ON f.id=b.framework_id JOIN framework_version v ON v.id=a.version_id
    WHERE a.unit_id=? AND c.AssessmentCycleID<>cur.AssessmentCycleID AND c.reference_start<cur.reference_start
      AND ${cycleActiveSql('c.')}
      AND EXISTS(SELECT 1 FROM assessment_revision r WHERE r.assessment_id=a.id AND r.status='FROZEN')
    ORDER BY c.reference_start DESC,c.AssessmentCycleID DESC LIMIT 1`,
    [cycle.id, form.unitId],
  )
  if (!earlier) return null
  const [record] = await readForms(query, { assessmentId: earlier.assessmentId, frozenOnly: true })
  const catalog = record && (await versionCatalog(earlier.source, earlier.version, earlier.cycleId, earlier.category))
  if (!catalog) return null
  const bound = bindSources(catalog, record.source)
  return { cycleName: earlier.cycleName, record: formView(record, bound), catalog: formCatalog(bound) }
}
function publicAccount(a) {
  const { audit, saiParticipation, saiViewUnitIds, ...rest } = a
  return rest
}
// Classify by the frozen tree. Authorise against current account assignments.
async function authorisedParticipants(p,cycleId) {
  const unrestricted = !publicNumbers.has(p.phone) && ['admin','delegated','national','approver','config'].includes(p.role)
  const rows = await query(`SELECT s.*,o.phone,a.portal_profile,a.active FROM cycle_participant s
    LEFT JOIN convenor_organisation o ON o.unit_id=s.unitId
    LEFT JOIN app_user a ON a.external_subject=o.phone WHERE s.cycle_code=? ORDER BY s.unitId,a.active DESC,o.phone`,[cycleId])
  const allowed = new Map()
  for (const {portal_profile,active,...row} of rows) {
    if (allowed.has(row.unitId) || (p.role==='delegated' && !p.saiViewUnitIds?.has(row.unitId))) continue
    const account = json(portal_profile)
    if (!unrestricted && (!active || !account || !scoped(p,{...account,phone:row.phone}))) continue
    allowed.set(row.unitId,{...row,name:account?.name || '',phone:row.phone || null})
  }
  return [...allowed.values()]
}
function canReadSubmissions(p) {
  return permits(p, 'responses') || (p.role === 'delegated' && Boolean(p.saiViewUnitIds?.size))
}
function trackerScope(p) {
  return p.role === 'admin' && !publicNumbers.has(p.phone)
    ? {}
    : { allowedParticipants: (id) => authorisedParticipants(p, id) }
}
async function accessibleForm(p,cycle,phone) {
  const form=await get('form',formKey(phone,cycle.id))
  if(!form || (p.role==='delegated' && (!cycle.captureId || form.captureId!==cycle.captureId || !p.saiViewUnitIds?.has(form.unitId)))) return null
  if(!cycle.snapshotGeneration) return scoped(p,form.unit) ? form : null
  const assigned=await get('account',phone)
  return assigned && scoped(p,assigned) ? form : null
}
function reopenSubmission(f, p, reason) {
  f.history.push({
    revision: f.revision,
    submitted_at: f.submitted_at,
    version: f.version,
    answers: f.answers,
    source: f.source,
    confirmations: f.confirmations,
    edits: f.edits,
  })
  f.audit.push(event(p, 'Reopened ' + f.unit.samithi, reason))
  f.has_submitted = false
  f.submitted_at = null
  f.updated_at = now()
}
// A submitted questionnaire whose unit now has to answer a question that was hidden
// before is reopened, so the convenor can answer it and submit again. Outside the
// submission window it is only counted, until the close date is extended. When the
// settings turn automatic reopening off, it stays submitted and is listed instead.
async function reopenAffected(q, p, { cycleId, writable, bound, before, after }) {
  const automatic = (await readSettings(q)).settings.reopenOnNewQuestions.automatic
  let reopened = 0,
    waiting = 0
  const held = []
  for (const f of await readForms(q, { cycleId })) {
    if (!f.has_submitted) continue
    const b = bound.find((x) => x.category_code === f.unit?.category)
    if (!b) continue
    const view = (rules) =>
      bindSources(applyCycleQuestions(structuredClone(b.master), rules[b.category_code]), f.source)
    const shown = new Set(assessmentSummary(view(before), f).items.map((x) => x.id))
    const added = assessmentSummary(view(after), f).remaining.filter((x) => !shown.has(x.id))
    if (!added.length) continue
    if (!automatic) {
      held.push(f.unit?.samithi || String(f.unitId))
      continue
    }
    if (!writable) {
      waiting++
      continue
    }
    reopenSubmission(f, p, 'Questions added to the cycle: ' + added.map((x) => displayCode(x)).join(', '))
    if (!(await saveForm(q, f, f.revision, false, f.unitId))) conflict()
    reopened++
  }
  return { reopened, waiting, held }
}
// The framework the Frameworks tab works on: the chosen edition's own, else the chosen
// level's. District, state and national frameworks exist once an admin starts them.
async function selectedMaster(b) {
  if (b.editionId != null) {
    const [row] = await query(
      'SELECT f.code FROM framework_version v JOIN framework f ON f.id=v.framework_id WHERE v.id=?',
      [b.editionId],
    )
    if (row && isLevelMaster(row.code)) return row.code
  }
  return levelMaster(b.level) || masterFrameworkId
}
// The levels offered in the Frameworks tab, and whether each one's framework exists.
const frameworkLevels = (frames, master) => ({
  masterId: master,
  frameworkLevel: levelOf(master),
  frameworkLevels: adminLevels.map(({ id, label, master: code }) => ({
    id, label, started: frames.some((f) => f.id === code),
  })),
})
async function reviewerState(p, cycle, masterOnly, includeUnitReport, editionId, masterId = masterFrameworkId) {
  const result = { profile: publicAccount(p), rights: p.rights }
  if (p.role === 'translator' || (p.role==='delegated' && p.rights.every(r=>r==='translate'))) {
    const frames = permits(p, 'translate')
      ? await list('framework', null, false, editionId, masterOnly, masterId) : []
    result.frameworks = frames.map(({ id, label, level }) => ({ id, label, level }))
    Object.assign(result, frameworkLevels(frames, masterId))
    const master = frames.find((f) => f.id === masterId)
    if (masterOnly && master) {
      result.masterEditions = master.editions
      result.selectedEditionId = master.selectedId
    }
    return result
  }
  result.canReadSubmissions = canReadSubmissions(p)
  if ((result.canReadSubmissions || permits(p, 'reopen')) && masterOnly)
    result.cards = cycleCards(await coverageRows(trackerScope(p)))
  const configure = permitsAny(p, editRights)
  // The cycle editor says whether saving can reopen submitted questionnaires.
  if (configure) result.reopenAutomatically = (await readSettings()).settings.reopenOnNewQuestions.automatic
  const translates = permits(p,'translate')
  const audit = permits(p, 'audit')
  const dashboard = includeUnitReport && permits(p, 'dashboard')
  const frames =
    configure || audit || translates
      ? await list(
          'framework',
          null,
          masterOnly ? masterId : undefined,
          editionId, masterOnly && (configure || translates), masterId,
        )
      : []
  if (configure || translates) Object.assign(result, frameworkLevels(frames, masterId))
  const master = frames.find((f) => f.id === masterId)
  if (masterOnly && (configure || translates) && master) {
    result.masterEditions = master.editions
    result.selectedEditionId = master.selectedId
  }
  if (permitsAny(p, ['frameworks', 'assessment']))
    result.indicatorCodes = [
      ...new Set((await indicatorCodeOwners()).map((row) => row.code)),
    ]
  if (!configure && translates) result.frameworks = frames.map(({id,label,level}) => ({id,label,level}))
  if (configure)
    result.frameworks = await Promise.all(
      frames.map(async (f) => ({
        id: f.id,
        label: f.label,
        level: f.level,
        published: f.published,
        live:
          (!masterOnly || f.id === masterId) && f.published
            ? await versionCatalog(f.id, f.published)
            : null,
        draft: f.draft,
        inspection: f.inspection,
        draftRevision: f.revision,
        versions: f.versions,
      })),
    )
  const accounts =
    permits(p, 'users') || dashboard || audit
      ? (await list('account')).filter((a) => scoped(p, a))
      : []
  if (permits(p, 'users')) result.accounts = accounts.map(publicAccount)
  const participants =
    cycle?.snapshotGeneration && (dashboard || audit || permits(p, 'reopen'))
      ? await authorisedParticipants(p, cycle.id)
      : []
  const byId = new Map(participants.map((r) => [r.unitId, r]))
  const forms =
    cycle && (permits(p, 'reopen') || dashboard || audit)
      ? (await formSummaries(query, cycle.id)).flatMap((f) => {
          if (!cycle.snapshotGeneration) return p.role!=='delegated' && scoped(p, f.unit) ? [f] : []
          const unit = byId.get(f.unitId)
          return unit ? [{ ...f, unit: { ...f.unit, ...unit,phone:unit.phone || f.unit.phone } }] : []
        })
      : []
  if (permits(p, 'reopen')) result.submissions = forms.map(summary)
  if (dashboard) {
    const units = !cycle ? [] : cycle.snapshotGeneration
      ? participants
      : p.role==='delegated' ? [] : accounts.filter(
          (a) => a.role === 'convenor' && covers(cycle, a.category),
        )
    const byPhone = new Map(forms.map((f) => [f.unit.phone, f]))
    const byStableId = new Map(forms.map((f) => [f.unitId, f]))
    result.report = units.map((a) => {
      const f = cycle.snapshotGeneration
        ? byStableId.get(a.unitId)
        : byPhone.get(a.phone)
      return f
        ? summary(f)
        : {
            ...Object.fromEntries(
              ['phone', 'state', 'district', 'samithi', 'name', 'category'].map(
                (k) => [k, a[k]],
              ),
            ),
            revision: null,
            has_submitted: false,
          }
    })
  }
  if (audit)
    result.audit = [...frames, ...forms, ...accounts]
      .flatMap((r) => r.audit || [])
      .concat(cycle ? await cycleAudit(cycle.id) : [])
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
  return result
}
async function manage(p, b, cycle) {
  const masterEdit =
    b.action === 'saveMasterDefinition' || b.action === 'deleteMasterQuestion'
  const action = masterEdit
    ? b.action === 'saveMasterDefinition'
      ? 'saveDefinition'
      : 'deleteQuestion'
    : b.action
  const master = await selectedMaster(b)
  const id = masterEdit || action === 'deleteMasterDataPoint' ? master : b.id
  async function loadFrame(readOnly = false) {
    if (b.editionId != null && id !== master)
      reject(400, 'Select an edition of the master framework.')
    const frame = await get('framework', id, b.editionId)
    if (frame && b.editionId != null && !readOnly && !frame.draft)
      staleConflict('This edition is published. Choose a working draft to edit.')
    return frame
  }
  if (action === 'translationList' || action === 'saveTranslation') {
    const editing = action === 'saveTranslation'
    if (!questionLanguages.some((l) => l.id === b.locale))
      reject(400, 'Choose a regional language.')
    const translating = canEditTranslations(p, b.locale)
    const approvalOnly =
      permits(p, 'publish') &&
      Array.isArray(b.reviews) &&
      b.reviews.length > 0 &&
      b.reviews.every((review) => review?.status === 'approved') &&
      b.changes?.length === 0 &&
      b.status === undefined
    if (
      editing
        ? !translating && !approvalOnly
        : !['translate', 'frameworks', 'publish'].some((right) =>
            permits(p, right),
          )
    )
      reject(
        403,
        'You do not have permission to ' +
          (editing ? 'edit' : 'view') +
          ' translations.',
      )
    if (!translating && !permits(p, 'frameworks') && !permits(p, 'publish'))
      reject(403, 'This language is not assigned to your translator account.')
    const frame = await loadFrame(!editing)
    if (!frame) reject(404, 'Framework was not found.')
    const catalog = frame.draft || frame.inspection || (await versionCatalog(id, frame.published))
    if (!editing) {
      const packs = await languagePacks(
        query,
        b.locale,
        catalog.translationReleaseId,
      )
      const dictionary = packs[b.locale] || {}
      const items = translationGroups
        .flatMap((group) =>
          (catalog[group] || []).map((item) => ({
            group,
            id: item.id,
            name: label(item.label) || item.id,
            section: group === 'sections' ? item.id : item.section,
            code: displayCode(item),
            status: item.translationStatus?.[b.locale] || 'draft',
            fields: wordingFields(item).map(
              ({ key, node, prop, english, context }) => ({
                key,
                prop,
                english,
                context,
                text: phraseText({ node, prop, english }, b.locale, dictionary),
                previousEnglish:
                  item.reviewByPhrase?.[key]?.[b.locale] === 'changed'
                    ? item.reviewByPhrase[key].previousEnglish
                    : undefined,
                previousText:
                  item.reviewByPhrase?.[key]?.[b.locale] === 'changed'
                    ? (node[prop]?.[b.locale] ??
                      dictionary[item.reviewByPhrase[key].previousEnglish])
                    : undefined,
                status: phraseStatus(item, key, b.locale),
              }),
            ),
          })),
        )
        .filter((item) => item.fields.length)
      return {
        revision: frame.revision,
        sections: catalog.sections.map((s) => ({
          id: s.id,
          name: sectionTitle(s) || s.id,
        })),
        items,
      }
    }
    const item =
      translationGroups.includes(b.group) &&
      catalog[b.group]?.find((i) => i.id === b.itemId)
    if (frame.revision !== b.revision) {
      // Another session saved this draft after the translator's list was loaded.
      // The save goes ahead when none of the phrases it touches changed since.
      const keys = new Set(
        [
          ...(Array.isArray(b.changes) ? b.changes : []),
          ...(Array.isArray(b.reviews) ? b.reviews : []),
        ].map((entry) => entry?.key),
      )
      const phrases = new Map(
        item ? wordingFields(item).map((f) => [f.key, f]) : [],
      )
      const dictionary = item
        ? (await languagePacks(query, b.locale, catalog.translationReleaseId))[
            b.locale
          ] || {}
        : {}
      if (
        !item ||
        b.status !== undefined ||
        !keys.size ||
        [...keys].some(
          (key) =>
            !phraseUnchanged(
              item,
              phrases.get(key),
              b.base?.[key],
              b.locale,
              dictionary,
            ),
        )
      )
        conflict()
    }
    if (
      !item ||
      !Array.isArray(b.changes) ||
      (b.reviews === undefined
        ? !['draft', 'reviewed'].includes(b.status)
        : !Array.isArray(b.reviews) || b.status !== undefined)
    )
      reject(400, 'Choose an item and a review status.')
    const fields = new Map(wordingFields(item).map((f) => [f.key, f]))
    for (const change of b.changes) {
      const field = fields.get(change?.key)
      if (
        !field ||
        typeof change.text !== 'string' ||
        change.text.length > 6000
      )
        reject(
          400,
          'Choose an existing English phrase and enter its translation.',
        )
      const { node, prop, english } = field
      const value =
        typeof node[prop] === 'string' ? { en: english } : node[prop]
      const text = change.text.trim()
      if (text) value[b.locale] = text
      else delete value[b.locale]
      node[prop] = value
    }
    // Older clients send a single status for the whole item.
    const reviews =
      b.reviews ??
      Array.from(fields.keys(), (key) => ({ key, status: b.status }))
    const edited = new Set(b.changes.map((change) => change.key))
    for (const key of edited) setPhraseStatus(item, key, b.locale, 'draft')
    const seenReviews = new Set()
    const packs = await languagePacks(
      query,
      b.locale,
      catalog.translationReleaseId,
    )
    for (const review of reviews) {
      const field = fields.get(review?.key)
      if (!field) reject(400, 'Select a phrase to review.')
      if (seenReviews.has(field.key)) reject(400, 'Choose one status per phrase.')
      seenReviews.add(field.key)
      const current =
        item.reviewByPhrase?.[field.key]?.[b.locale] ||
        item.translationStatus?.[b.locale] ||
        'draft'
      if (review.status === 'approved') {
        requireRight(p, 'publish')
        if (current !== 'reviewed' || edited.has(field.key))
          reject(400, 'Only reviewed translations can be approved.')
      } else if (!['draft', 'reviewed'].includes(review.status))
        reject(403, 'Only an approver can approve a reviewed translation.')
      const text =
        field.node[field.prop]?.[b.locale] || packs[b.locale]?.[field.english]
      if (review.status !== 'draft' && !text?.trim())
        reject(400, 'Enter a translation before sending it for approval.')
      setPhraseStatus(item, field.key, b.locale, review.status)
    }
    if (b.status)
      item.translationStatus = {
        ...item.translationStatus,
        [b.locale]: b.status,
      }
    frame.draft = catalog
    frame.audit.push(
      event(
        p,
        action,
        [
          id,
          b.group,
          item.id,
          b.locale,
          approvalOnly ? 'approved' : b.status || 'updated',
        ].join(' · '),
      ),
    )
    await write('framework', id, frame, frame.revision)
    return { ok: true }
  }
  // Approves many reviewed phrases of one language in a single save.
  if (action === 'approveTranslations') {
    requireRight(p, 'publish')
    if (!questionLanguages.some((l) => l.id === b.locale))
      reject(400, 'Choose a regional language.')
    if (!Array.isArray(b.phrases) || !b.phrases.length || b.phrases.length > 10000)
      reject(400, 'Choose the translations to approve.')
    const frame = await loadFrame()
    if (!frame) reject(404, 'Framework was not found.')
    // After another session saved this draft, each phrase is approved only when
    // it still has the wording and status the approver saw.
    const moved = frame.revision !== b.revision
    const catalog = frame.draft || frame.inspection || (await versionCatalog(id, frame.published))
    const packs = await languagePacks(query, b.locale, catalog.translationReleaseId)
    const fieldsOf = new Map()
    const seen = new Set()
    for (const phrase of b.phrases) {
      const item =
        translationGroups.includes(phrase?.group) &&
        catalog[phrase.group]?.find((i) => i.id === phrase.itemId)
      if (item && !fieldsOf.has(item))
        fieldsOf.set(item, new Map(wordingFields(item).map((f) => [f.key, f])))
      const field = item && fieldsOf.get(item).get(phrase.key)
      if (!field && moved) conflict()
      if (!field) reject(400, 'Select a phrase to approve.')
      if (
        moved &&
        !phraseUnchanged(item, field, phrase.base, b.locale, packs[b.locale] || {})
      )
        conflict()
      const ref = JSON.stringify([phrase.group, item.id, field.key])
      if (seen.has(ref)) reject(400, 'Choose each phrase once.')
      seen.add(ref)
      const current =
        item.reviewByPhrase?.[field.key]?.[b.locale] ||
        item.translationStatus?.[b.locale] ||
        'draft'
      if (current !== 'reviewed')
        reject(400, 'Only reviewed translations can be approved.')
      const text =
        field.node[field.prop]?.[b.locale] || packs[b.locale]?.[field.english]
      if (!text?.trim())
        reject(400, 'Enter a translation before sending it for approval.')
      setPhraseStatus(item, field.key, b.locale, 'approved')
    }
    frame.draft = catalog
    frame.audit.push(
      event(p, action, [id, b.locale, seen.size + ' approved'].join(' · ')),
    )
    await write('framework', id, frame, frame.revision)
    return { ok: true, approved: seen.size }
  }
  // Marks many draft phrases of one language reviewed in a single save. Phrases
  // without wording, or whose English changed, are left for a translator to check.
  if (action === 'reviewTranslations') {
    if (!questionLanguages.some((l) => l.id === b.locale))
      reject(400, 'Choose a regional language.')
    if (!canEditTranslations(p, b.locale))
      reject(403, 'You do not have permission to review translations in this language.')
    if (!Array.isArray(b.phrases) || !b.phrases.length || b.phrases.length > 10000)
      reject(400, 'Choose the translations to mark reviewed.')
    const frame = await loadFrame()
    if (!frame) reject(404, 'Framework was not found.')
    // After another session saved this draft, each phrase is marked only when
    // it still has the wording and status the translator saw.
    const moved = frame.revision !== b.revision
    const catalog = frame.draft || frame.inspection || (await versionCatalog(id, frame.published))
    const packs = await languagePacks(query, b.locale, catalog.translationReleaseId)
    const fieldsOf = new Map()
    const seen = new Set()
    for (const phrase of b.phrases) {
      const item =
        translationGroups.includes(phrase?.group) &&
        catalog[phrase.group]?.find((i) => i.id === phrase.itemId)
      if (item && !fieldsOf.has(item))
        fieldsOf.set(item, new Map(wordingFields(item).map((f) => [f.key, f])))
      const field = item && fieldsOf.get(item).get(phrase.key)
      if (!field && moved) conflict()
      if (!field) reject(400, 'Select a phrase to mark reviewed.')
      if (
        moved &&
        !phraseUnchanged(item, field, phrase.base, b.locale, packs[b.locale] || {})
      )
        conflict()
      const ref = JSON.stringify([phrase.group, item.id, field.key])
      if (seen.has(ref)) reject(400, 'Choose each phrase once.')
      seen.add(ref)
      if (phraseStatus(item, field.key, b.locale) !== 'draft')
        reject(400, 'Only draft translations can be marked reviewed.')
      const text =
        field.node[field.prop]?.[b.locale] || packs[b.locale]?.[field.english]
      if (!text?.trim())
        reject(400, 'Enter a translation before marking it reviewed.')
      setPhraseStatus(item, field.key, b.locale, 'reviewed')
    }
    frame.draft = catalog
    frame.audit.push(
      event(p, action, [id, b.locale, seen.size + ' marked reviewed'].join(' · ')),
    )
    await write('framework', id, frame, frame.revision)
    return { ok: true, reviewed: seen.size }
  }
  if (action === 'deleteMasterDataPoint') {
    requireRight(p, 'dataPoints')
    const frame = await loadFrame()
    if (!frame) reject(404, 'Master framework was not found.')
    const prior =
      frame.draft || (await versionCatalog(frame.id, frame.published))
    // A newer draft conflicts only when someone changed this data point.
    if (
      frame.revision !== b.revision &&
      !sameForEditors(
        prior.dataPoints?.find((point) => point.id === b.pointId),
        b.opened,
      )
    )
      conflict()
    frame.draft = deleteProfilePoint(prior, b.pointId)
    validateCatalog(frame.draft, {
      ...prior,
      dataPoints: frame.draft.dataPoints,
    })
    frame.audit.push(event(p, action, b.pointId))
    await saveDrafts([frame])
    return { ok: true }
  }
  if (action === 'saveDefinition' || action === 'deleteQuestion') {
    // Criteria-only edits of a master question are checked once the stored question is read.
    if (action === 'saveDefinition' && masterEdit && b.kind === 'question')
      requireAny(p, ['frameworks', 'assessment'])
    else requireRight(p, 'frameworks')
    if (!validId(b.item?.id))
      reject(
        400,
        b.kind === 'section'
          ? 'Enter a valid section abbreviation.'
          : 'Enter a valid indicator number.',
      )
    if (!['question', 'section'].includes(b.kind))
      reject(400, 'Choose a question or section.')
    const key = b.kind === 'question' ? 'questions' : 'sections'
    if (!masterEdit && b.editionId != null) reject(400, 'Use the master editor for named drafts.')
    const all = masterEdit
      ? [await loadFrame()].filter(Boolean)
      : (await list('framework')).filter((f) => f.level === levelOf(id))
    const origin = all.find((f) => f.id === id)
    if (!origin) reject(404, 'Framework was not found.')
    if (action === 'deleteQuestion' && key !== 'questions')
      reject(400, 'Choose a question to delete.')
    if (
      !masterEdit &&
      action === 'saveDefinition' &&
      (!Array.isArray(b.categories) ||
        !b.categories.every((id) => all.some((f) => f.id === id)))
    )
      reject(400, 'Choose valid categories.')
    if (
      b.scope !== undefined &&
      (key !== 'questions' || !['shared', 'category'].includes(b.scope))
    )
      reject(400, 'Choose where the question edits apply.')
    const sourceCatalog =
      origin.draft || (await versionCatalog(id, origin.published))
    const sourceItem = sourceCatalog[key].find((item) => item.id === b.item.id)
    // The master editor's change applies to a newer draft when no one else
    // changed the same item. Translations saved since are kept.
    const rebased = masterEdit && origin.revision !== b.revisions?.[origin.id]
    if (rebased && !(action === 'saveDefinition' && b.isNew)) {
      if (!sameForEditors(sourceItem, b.opened)) conflict()
      if (action === 'saveDefinition') checkEnglishEdits(b.item, b.opened)
    }
    const edited =
      rebased && sourceItem && action === 'saveDefinition'
        ? withLatestTranslations(b.item, sourceItem)
        : b.item
    if (action === 'saveDefinition' && key === 'questions') {
      const needs = definitionNeeds(b.isNew ? null : sourceItem, edited, 'question')
      requireAll(p, needs.size ? needs : ['frameworks'])
    }
    const assignments = []
    if (action === 'saveDefinition' && b.isNew)
      assignments.push({ kind: b.kind, item: b.item })
    const keptVariants = []
    const changed = []
    for (const f of all) {
      if (action === 'deleteQuestion' && f.id !== id) continue
      const c =
        f.id === id
          ? sourceCatalog
          : f.draft || (await versionCatalog(f.id, f.published))
      const prior = c[key].find((item) => item.id === b.item.id)
      const belongs = Boolean(prior && prior.categoryEnabled !== false)
      const wanted = masterEdit || b.categories?.includes(f.id)
      if (action === 'saveDefinition' && b.isNew && prior)
        reject(
          409,
          (key === 'sections'
            ? 'This section abbreviation'
            : 'This indicator number') +
            ' is already in use in ' +
            f.label +
            '.',
        )
      let share =
        f.id !== id && key === 'questions' && b.scope === 'shared' && wanted
      if (
        share &&
        prior &&
        (prior.categoryOverride ||
          (prior.categoryOverride === undefined &&
            sourceItem &&
            !sourceItem.categoryOverride &&
            !isDeepStrictEqual(
              englishCopy(sharedQuestion(sourceItem, prior)),
              englishCopy(prior),
            )))
      ) {
        keptVariants.push(f.label)
        share = false
      }
      if (f.id !== id && wanted === belongs && !share) continue
      if (f.revision !== b.revisions?.[f.id] && !(rebased && f.id === id))
        conflict()
      let draft
      if (action === 'deleteQuestion') {
        if (!prior) reject(404, 'Question was not found.')
        draft = {
          ...c,
          questions: c.questions.filter((q) => q.id !== prior.id),
        }
        // Every use of the question: indicator evidence, limits, display conditions,
        // assessment rules and data point calculations.
        const uses = targetUses({ question: prior.id }, draft, c, draft)
        if (uses.length) reject(400, usesSentence(displayCode(prior), uses))
        validateCatalog(draft, { ...c, questions: draft.questions })
      } else {
        if (f.id === id && !b.isNew && !prior)
          reject(404, 'Definition was not found.')
        if (f.id === id) checkEnglishEdits(edited, prior)
        let entry = f.id === id ? structuredClone(edited) : prior
        if (f.id !== id && (share || !prior))
          entry = sharedQuestion(b.item, prior)
        entry = { ...entry, categoryEnabled: wanted }
        if (!masterEdit && f.id === id && key === 'questions' && b.scope)
          entry.categoryOverride = b.scope === 'category'
        trackEnglishChanges(entry, prior || sourceItem)
        if (
          key === 'questions' &&
          (entry.indicatorNumber || prior?.indicatorNumber) &&
          (!prior || displayCode(entry) !== displayCode(prior))
        )
          assignments.push({ kind: 'question', item: entry, renumber: true })
        if (f.id !== id && isDeepStrictEqual(entry, prior)) continue
        if (
          key === 'questions' &&
          !c.sections.some((s) => s.id === entry.section)
        )
          reject(400, 'Add the parent section to ' + f.label + ' first.')
        // A question moved to another section goes to the end of that section.
        const moved = key === 'questions' && prior && prior.section !== entry.section
        const others = moved ? c[key].filter((v) => v.id !== entry.id) : []
        const after = others.findLastIndex((v) => v.section === entry.section)
        draft = {
          ...c,
          [key]: moved
            ? others.toSpliced(after < 0 ? others.length : after + 1, 0, entry)
            : prior
              ? c[key].map((v) => (v.id === entry.id ? entry : v))
              : [...c[key], entry],
        }
        const removable = await removableItems(draft, c, f.id)
        try {
          validateCatalog(draft, c, false, removable)
        } catch (e) {
          // Display conditions must refer to earlier questions, which a move can break.
          if (moved && e.status === 400)
            e.message = `${displayCode(prior)} cannot move to that section: ${e.message}`
          throw e
        }
        if (f.draft && prior && key === 'questions') {
          const changed = [
            ...new Set([...Object.keys(prior), ...Object.keys(entry)]),
          ].filter((k) => !isDeepStrictEqual(prior[k], entry[k]))
          const fields = changed.filter(
            (k) => !['active', 'categoryEnabled'].includes(k),
          )
          if (
            fields.every((k) =>
              [
                'label',
                'help',
                'instructions',
                'required',
                'min',
                'max',
                'indicatorNumber',
                'translationStatus',
                'reviewByPhrase',
                'categoryOverride',
              ].includes(k),
            )
          )
            f.definitionPatch = {
              kind: 'QUESTION',
              item: entry,
              changed: fields,
            }
        }
      }
      f.draft = draft
      const code = displayCode(b.item)
      const detail =
        prior && code !== displayCode(prior)
          ? displayCode(prior) + ' → ' + code
          : code
      f.audit.push(event(p, action, f.id + ' · ' + detail))
      changed.push(f)
    }
    await saveDrafts(changed, assignments)
    return {
      ok: true,
      keptVariants,
      ...(masterEdit && {
        edit: {
          key,
          id: b.item.id,
          entry:
            origin.draft[key].find((item) => item.id === b.item.id) || null,
          revision: origin.revision + 1,
          // Saved onto a newer draft, so the editor reloads it in full.
          rebased,
          audit: origin.audit.at(-1),
          // A moved question changes the order of questions, so the editor reloads.
          moved: Boolean(sourceItem && key === 'questions' && sourceItem.section !== b.item.section),
          codes: assignments
            .filter((a) => a.kind === 'question')
            .map((a) => displayCode(a.item)),
        },
      }),
    }
  }
  if (
    ['saveConfig', 'restoreConfig', 'publishConfig', 'cloneFramework'].includes(
      action,
    )
  ) {
    if (action === 'publishConfig') requireRight(p, 'publish')
    else if (action === 'saveConfig') requireAny(p, ['frameworks', 'assessment', 'dataPoints'])
    else requireRight(p, 'frameworks')
    if (action === 'publishConfig' && b.requestKey !== undefined) {
      const {requestKey, ...request} = b
      return once(p.phone,b,async q => {
        const value = await manage(p,request,cycle)
        const [version] = await q(`SELECT v.id FROM framework_version v JOIN framework f ON f.id=v.framework_id
          WHERE f.code=? AND v.status='PUBLISHED' ORDER BY v.version_no DESC LIMIT 1`,[id])
        return {id:version.id,value}
      }, () => ({ok:true}))
    }
    const f = await loadFrame()
    if (!f) reject(404, 'Framework was not found.')
    if (action === 'cloneFramework') {
      if (!validId(b.newId) || typeof b.label !== 'string' || !b.label.trim())
        reject(400, 'Choose a valid category ID and name.')
      if (isLevelMaster(b.newId)) reject(400, 'That category ID is kept for an admin level’s framework.')
      await write(
        'framework',
        b.newId,
        {
          label: b.label,
          published: 0,
          draft: f.draft || (await versionCatalog(f.id, f.published)),
          audit: [event(p, action, 'Cloned ' + id + ' into ' + b.newId)],
        },
        null,
      )
      return { ok: true }
    }
    // One item or one list order is put into the latest draft, so a save made
    // elsewhere in the meantime, such as a translation, does not stop it.
    const itemSave =
      action === 'saveConfig' &&
      (b.definition !== undefined || b.order !== undefined)
    if (f.revision !== b.revision && !itemSave) conflict()
    const newDefinitions = []
    if (action === 'saveConfig') {
      const prior = f.draft || (await versionCatalog(f.id, f.published))
      const catalog =
        b.definition !== undefined
          ? withDefinition(prior, b.definition, f.revision !== b.revision)
          : b.order !== undefined
            ? withOrder(prior, b.order)
            : b.catalog
      const needs = catalogNeeds(prior, catalog)
      requireAll(p, needs.size ? needs : ['frameworks'])
      validateCatalog(catalog, prior, false, await removableItems(catalog, prior, f.id))
      checkEnglishEdits(catalog, prior)
      if (catalog.translationReleaseId !== prior.translationReleaseId)
        reject(403, 'Keep the translation version assigned to this framework.')
      for (const group of translationGroups) {
        const previous = new Map(
          (prior[group] || []).map((item) => [item.id, item]),
        )
        for (const item of catalog[group] || []) {
          trackEnglishChanges(item, previous.get(item.id))
          if (!['questions', 'indicators', 'sections'].includes(group)) continue
          const kind = {
            questions: 'question',
            indicators: 'indicator',
            sections: 'section',
          }[group]
          const old = previous.get(item.id)
          if (!old)
            newDefinitions.push({
              kind,
              item,
              existingMapping:
                kind === 'indicator' && b.newIndicator !== item.id,
            })
          if (
            kind !== 'section' &&
            (item.indicatorNumber || old?.indicatorNumber) &&
            (!old || displayCode(old) !== displayCode(item))
          )
            newDefinitions.push({ kind, item, renumber: true })
        }
      }
      f.draft = catalog
    } else if (action === 'restoreConfig') {
      const restored =
        Number.isSafeInteger(b.version) &&
        (await versionCatalog(f.id, b.version))
      if (!restored) reject(400, 'Select a published version.')
      f.draft = restored
    } else {
      if (!f.draft) reject(400, 'Save a draft before publishing.')
      validateCatalog(f.draft, null, true)
      const listIssue = choiceListIssue(f.draft.questions, (await readChoiceLists()).lists, displayCode)
      if (listIssue) reject(400, listIssue)
      const gradeIssues = await publishIssues(id, b.editionId, f.draft)
      if (gradeIssues.length) reject(400, gradeIssues[0])
      // Only the languages available to respondents need complete, approved translations.
      const available = await respondentLanguages()
      const missing = missingQuestionTranslation(
        f.draft,
        await languagePacks(query, null, f.draft.translationReleaseId),
        questionLanguages.filter(({ id }) => available.includes(id)),
      )
      if (missing) reject(400, missing)
      const approved = f.draft
      f.published++
      f.draft = null
      f.audit.push(event(p, action, id + ' · version ' + f.published))
      if (!(await publish(f, approved))) conflict()
      return { ok: true }
    }
    f.audit.push(
      event(
        p,
        action,
        id +
          ' · ' +
          (action === 'restoreConfig'
            ? 'version ' + b.version
            : 'revision ' + (f.revision + 1)),
      ),
    )
    await saveDrafts([f], newDefinitions)
    return { ok: true }
  }
  if (action === 'saveAccount') {
    requireRight(p, 'users')
    const a = b.account || {}
    if (
      !/^\d{10}$/.test(a.phone) ||
      typeof a.name !== 'string' ||
      !a.name.trim() ||
      !Object.hasOwn(grants, a.role) ||
      !Array.isArray(a.rights)
    )
      reject(400, 'Check the account details.')
    if (a.phone === p.phone || publicNumbers.has(a.phone))
      reject(
        403,
        'Built-in demonstration accounts and your own administrator account are protected.',
      )
    const old = await get('account', a.phone)
    if (old && old.revision !== a.revision) conflict()
    a.rights = currentRights(a.rights)
    const rights = a.role === 'translator' ? ['translate'] : a.rights
    if (
      a.role === 'translator' &&
      (!Array.isArray(a.translationLanguages) ||
        !a.translationLanguages.length ||
        a.translationLanguages.some(
          (id) => !questionLanguages.some((language) => language.id === id),
        ))
    )
      reject(
        400,
        'Assign at least one supported regional language to this translator.',
      )
    const allowed = allowedRights(a.role)
    if (a.rights.some((r) => !allowed.includes(r)))
      reject(400, 'Choose permissions available to this role.')
    if (
      (!a.state && ['dp', 'state', 'convenor'].includes(a.role)) ||
      (!a.district && ['dp', 'convenor'].includes(a.role))
    )
      reject(400, 'Enter the jurisdiction for this account.')
    if (
      a.role === 'convenor' &&
      (!a.samithi || !(await get('framework', a.category))?.published)
    )
      reject(400, 'Assign a unit and a published category.')
    const samithiId =
      a.role === 'convenor'
        ? String(a.saiConnectSamithiId ?? old?.saiConnectSamithiId ?? '').trim()
        : ''
    if (samithiId && !/^[1-9]\d{0,14}$/.test(samithiId))
      reject(400, 'Enter the numeric Sai Connect Samithi ID.')
    const existing = await hasUnitForm(a.phone)
    if (
      existing &&
      old?.saiConnectSamithiId &&
      old.saiConnectSamithiId !== samithiId
    )
      reject(
        400,
        'This account already has an assessment linked to its Sai Connect unit.',
      )
    if (
      existing &&
      ['category', 'state', 'district', 'samithi', 'role'].some(
        (k) => old[k] !== a[k],
      )
    )
      reject(400, 'An existing form is bound to this unit and jurisdiction.')
    const unitIds = Array.isArray(a.unitIds) ? [...new Set(a.unitIds)] : []
    for (const id of unitIds)
      if ((await get('account', id))?.role !== 'convenor')
        reject(400, 'Select a registered unit convenor.')
    const account = Object.fromEntries(
      ['phone', 'name', 'role', 'state', 'district', 'samithi', 'category'].map(
        (k) => [k, String(a[k] || '').slice(0, 180)],
      ),
    )
    Object.assign(account, {
      rights,
      ...(samithiId && { saiConnectSamithiId: samithiId }),
      ...(a.role === 'translator' && {
        translationLanguages: [...new Set(a.translationLanguages)],
      }),
      unitIds,
      active: a.active !== false,
      audit: [
        ...(old?.audit || []),
        event(p, action, a.phone + ' · ' + a.role),
      ],
    })
    await write('account', a.phone, account, old?.revision)
    return { ok: true }
  }
  if (action === 'reopenSubmissions') {
    requireRight(p, 'reopen')
    if (!cycle?.captureId || !cycle.writable) reject(409, 'Select an open cycle within its submission window.')
    const { selections, reason } = b
    if (!Array.isArray(selections) || !selections.length ||
        selections.some(s => !Number.isSafeInteger(s?.assessmentId) || s.assessmentId < 1 ||
          !Number.isSafeInteger(s.revision) || s.revision < 0) ||
        new Set(selections.map(s => s.assessmentId)).size !== selections.length)
      reject(400, 'Choose one or more distinct submitted units.')
    if (typeof reason !== 'string' || !reason.trim() || reason.length > 2000)
      reject(400, 'Enter a reason of up to 2,000 characters.')
    const rows = await coverageRows(trackerScope(p), {cycleId: cycle.id})
    const allowed = new Map(rows.map(row => [row.assessmentId, row]))
    const ordered = [...selections].sort((a, b) => a.assessmentId - b.assessmentId)
    await transaction(async q => {
      for (const { assessmentId, revision } of ordered) {
        const row = allowed.get(assessmentId)
        if (!row) reject(404, 'A selected submission is outside this cycle or your jurisdiction.')
        if (row.status !== 'Submitted' || row.revision !== revision) conflict()
        const [form] = await readForms(q, { assessmentId })
        if (!form?.has_submitted || form.revision !== revision || form.captureId !== cycle.captureId ||
            form.cycleId !== cycle.id || form.unitId !== row.unitId) conflict()
        reopenSubmission(form, p, reason.trim())
        if (!await saveForm(q, form, revision, false, form.unitId)) conflict()
      }
    })
    return { reopened: selections.length }
  }
  if (action === 'reopenForm') {
    requireRight(p, 'reopen')
    let f
    if (cycle.captureId && Number.isSafeInteger(b.assessmentId) && ['admin','delegated','approver'].includes(p.role)) {
      if (p.role === 'delegated') {
        const [target] = await query(
          'SELECT unit_id AS unitId FROM assessment WHERE id=? AND organisation_capture_id=?',
          [b.assessmentId, cycle.captureId],
        )
        if (!p.saiViewUnitIds?.has(target?.unitId)) reject(404, 'Submission was not found.')
      }
      const [record] = await readForms(query,{assessmentId:b.assessmentId})
      if(record?.cycleId===cycle.id && record.captureId===cycle.captureId) f=record
    } else {
      if (!/^\d{10}$/.test(b.phone)) reject(400, 'Choose a registered unit.')
      f=await accessibleForm(p,cycle,b.phone)
    }
    if (!f) reject(404, 'Submission was not found.')
    if (f.revision !== b.revision) conflict()
    if (
      !f.has_submitted ||
      typeof b.reason !== 'string' ||
      !b.reason.trim() ||
      b.reason.length > 2000
    )
      reject(400, 'Choose a submitted form and enter the reason for reopening.')
    reopenSubmission(f, p, b.reason)
    if(cycle.captureId && f.unitId) {
      if(!(await transaction(q=>saveForm(q,f,f.revision,false,f.unitId)))) conflict()
    } else await write('form', f.id, f, f.revision)
    return { ok: true }
  }
  if (action === 'exportReport') {
    requireRight(p, 'export')
    const authorised =
      cycle.snapshotGeneration &&
      new Map(
        (await authorisedParticipants(p, cycle.id)).map((r) => [r.unitId, r]),
      )
    return {
      records: (await list('form', cycle.id))
        .filter((f) =>
          authorised ? authorised.has(f.unitId) : p.role!=='delegated' && scoped(p, f.unit),
        )
        .map((f) => ({
          ...summary(f),
          ...(authorised && authorised.get(f.unitId)),
          cycleId: cycle.id,
          cycleName: cycle.name,
          dateFrom: cycle.dateFrom,
          dateTo: cycle.dateTo,
        })),
    }
  }
  if (action === 'viewResponse') {
    requireRight(p, 'responses')
    if (!/^\d{10}$/.test(b.phone)) reject(400, 'Choose a registered unit.')
    const f = await accessibleForm(p, cycle, b.phone)
    if (!f) reject(404, 'Response was not found.')
    const historical =
      b.versionRevision != null
        ? f.history.find((h) => h.revision === b.versionRevision)
        : f
    if (!historical) reject(404, 'Revision was not found.')
    const category = f.unit.category
    const catalog = bindSources(
      await versionCatalog(
        cycle.bindingSources[category],
        historical.version,
        cycle.id,
        category,
      ),
      historical.source,
    )
    return {
      record: formView({ ...historical, unit: f.unit }, catalog),
      catalog: formCatalog(catalog),
      history: f.history.map((h) => ({
        revision: h.revision,
        submitted_at: h.submitted_at,
      })),
    }
  }
  reject(403, 'This action is unavailable for your role.')
}
// Draft edits are checked against the draft read in the same request. One that
// loses a race with another save is checked and applied again on the newer draft.
const draftEdits = new Set([
  'saveConfig',
  'saveMasterDefinition',
  'deleteMasterQuestion',
  'deleteMasterDataPoint',
  'saveTranslation',
  'approveTranslations',
  'reviewTranslations',
])
async function manageDraftEdit(p, b) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await manage(p, b)
    } catch (error) {
      if (!error.draftRace || attempt === 3) throw error
    }
  }
}
export async function workspace(p, b) {
  // Grants stored before the 'configure' split are read as its replacements.
  if (Array.isArray(p.rights)) p = { ...p, rights: currentRights(p.rights) }
  // Whoever manages accounts and access could grant themselves settings, so they have it.
  if (p.rights?.includes('users') && !p.rights.includes('settings'))
    p = { ...p, rights: [...p.rights, 'settings'] }
  if (b.action === 'portalSettings') {
    requireRight(p, 'settings')
    return settingsView()
  }
  if (b.action === 'savePortalSettings') {
    requireRight(p, 'settings')
    return saveSetting(b, p.phone)
  }
  // Before a language is made available to respondents: the phrases it lacks, and the
  // translations waiting for approval, in each framework's published version and draft.
  if (b.action === 'languageGaps') {
    requireRight(p, 'settings')
    if (!Array.isArray(b.locales) || !b.locales.length ||
        b.locales.some((id) => !questionLanguages.some((l) => l.id === id)))
      reject(400, 'Choose regional languages.')
    const packs = new Map()
    const dictionaries = async (locale, release) => {
      const key = locale + '/' + (release ?? 'latest')
      if (!packs.has(key)) packs.set(key, await languagePacks(query, locale, release))
      return packs.get(key)
    }
    const gaps = Object.fromEntries(b.locales.map((id) => [id, []]))
    for (const f of await list('framework')) {
      const catalogs = [
        ...(f.published ? [{ version: f.published, catalog: await versionCatalog(f.id, f.published) }] : []),
        ...(f.draft ? [{ draft: true, catalog: f.draft }] : []),
      ]
      for (const { catalog, ...which } of catalogs)
        for (const locale of b.locales) {
          const counts = languageGaps(catalog, await dictionaries(locale, catalog.translationReleaseId), locale)
          if (counts.missing || counts.unapproved) gaps[locale].push({ framework: f.label || f.id, ...which, ...counts })
        }
    }
    return { gaps }
  }
  if (b.action === 'issueMemberCode') {
    requireRight(p,'users')
    if (!['admin','delegated'].includes(p.role)) reject(403,'An authorised administrator is required.')
    return issueMemberCode(b.identifier,p.phone)
  }
  if (b.action === 'runQuestionAssessment') {
    requireAny(p,['assessment','publish'])
    if (typeof b.cycleId !== 'string') reject(400,'Choose an assessment cycle.')
    // A retry queues again the revisions set aside after failing.
    const retry = b.retry === true
    if (b.requestKey === undefined) return runQuestionAssessments(b.cycleId,p.phone,retry)
    return once(p.phone,b,async q => {
      const value = await runQuestionAssessments(b.cycleId,p.phone,retry)
      const batch = await q(`INSERT INTO question_assessment_batch(cycle_id,processed_count,pending_count)
        SELECT AssessmentCycleID,?,? FROM assessment_cycle WHERE source_code=?`,[value.processed,value.pending,b.cycleId])
      return {id:batch.insertId,value}
    }, async (q,id) => {
      const [batch] = await q('SELECT cycle_id,processed_count AS processed,pending_count AS pending FROM question_assessment_batch WHERE id=?',[id])
      return { processed: batch.processed, pending: batch.pending, failed: await failedAssessments(q, batch.cycle_id) }
    })
  }
  // Pillar and overall gradation each have their own manual run.
  if (b.action === 'runGradation') {
    requireAny(p, ['assessment', 'publish'])
    if (typeof b.cycleId !== 'string') reject(400, 'Choose an assessment cycle.')
    const retry = b.retry === true
    if (b.requestKey === undefined) return runGradation(b.cycleId, b.stage, p.phone, retry)
    return once(p.phone, b, async (q) => {
      const value = await runGradation(b.cycleId, b.stage, p.phone, retry)
      const batch = await q(
        `INSERT INTO grade_batch(cycle_id,level,processed_count,pending_count,failed_count)
        SELECT AssessmentCycleID,?,?,?,? FROM assessment_cycle WHERE source_code=?`,
        [b.stage, value.processed, value.pending, value.failed, b.cycleId],
      )
      return { id: batch.insertId, value }
    }, async (q, id) => {
      const [batch] = await q(
        'SELECT cycle_id,level,processed_count AS processed,pending_count AS pending,failed_count AS failed FROM grade_batch WHERE id=?',
        [id],
      )
      return {
        processed: batch.processed,
        pending: batch.pending,
        failed: batch.failed,
        unconfigured: await unconfiguredCategories(q, batch.cycle_id, batch.level),
      }
    })
  }
  // A cycle's pillar or overall grades become final, or go back to draft with a reason.
  if (b.action === 'finaliseGrades' || b.action === 'reopenGrades') {
    requireAny(p, ['assessment', 'publish'])
    if (typeof b.cycleId !== 'string') reject(400, 'Choose an assessment cycle.')
    return b.action === 'finaliseGrades'
      ? finaliseGrades(b.cycleId, b.stage, b.token, p.phone)
      : reopenGrades(b.cycleId, b.stage, b.reason, p.phone)
  }
  if (
    ['trackerCycles', 'cycleTracker', 'submissionDetail', 'workbookRevisions'].includes(b.action)
  ) {
    if (!canReadSubmissions(p) && (b.action === 'submissionDetail' || !permits(p, 'reopen')))
      reject(403, 'Submission viewing permission is required.')
    const scope = trackerScope(p)
    const canWorkbook = ['admin','delegated','config','approver'].includes(p.role) && canReadSubmissions(p) && (permits(p,'export') || permits(p,'exportSubmissions'))
    if (b.action === 'submissionDetail')
      return submittedDetail(scope, b, {
        canExport: permits(p, 'export'), canWorkbook,
        canEvaluate: permits(p, 'dashboard') || (b.output === 'workbook' && canWorkbook && permits(p,'exportSubmissions')),
      })
    if (b.action === 'trackerCycles')
      return { cards: cycleCards(await coverageRows(scope)) }
    if (typeof b.cycleId !== 'string')
      reject(400, 'Choose an assessment cycle.')
    if (b.action === 'workbookRevisions' && !canWorkbook) reject(403,'Administrative submission export permission is required.')
    const rows = await coverageRows(scope,{cycleId:b.cycleId})
    if (b.action === 'workbookRevisions') return { revisions: rows.filter(r => r.revisionNo).map(({assessmentId,revisionNo}) => ({assessmentId,revisionNo})) }
    return {canWorkbook,...cycleTracker(
      rows,
      b.filters,
      () => ({ dp: 'district', state: 'state' })[p.role] || 'national',
    )}
  }
  if (['accessConfiguration','accessCatalogue','deactivateAccessRule','saveAccessRule','saveAccessRole','saveAccessAdmin'].includes(b.action))
    return manageSaiAccess(p,b)
  if (b.action === 'questionLanguage') {
    if (!questionLanguages.some((l) => l.id === b.locale))
      reject(400, 'Choose a supported question language.')
    if (b.release != null) {
      if (!Number.isSafeInteger(b.release) || b.release <= 0)
        reject(400, 'Choose a valid translation release.')
      const rows = await query(
        "SELECT id FROM translation_release WHERE id=? AND status IN ('PUBLISHED','ARCHIVED')",
        [b.release],
      )
      if (!rows.length)
        reject(404, 'Published translation release was not found.')
    }
    // A release may hold no shared wording in a language: a database set up without the
    // seed keeps its translations on the questions themselves, and the browser falls back
    // to English for a phrase translated in neither place.
    const packs = await languagePacks(query, b.locale, b.release)
    return { entries: packs[b.locale] || {} }
  }
  // The convenor preview: the Samithi of a convenor or the Samithis matching a search, then one
  // Samithi's Sai Connect data for the edition shown, draft or published, with no cycle.
  // Nothing is stored.
  if (b.action === 'previewUnits') {
    requireAny(p, ['frameworks', 'dataPoints'])
    return { units: await previewUnits(b.search) }
  }
  if (b.action === 'previewConvenor') {
    requireAny(p, ['frameworks', 'dataPoints'])
    return { units: await previewConvenorUnits(b.identifier) }
  }
  if (b.action === 'previewSaiConnect') {
    requireAny(p, ['frameworks', 'dataPoints'])
    const samithiId = typeof b.samithiId === 'string' ? b.samithiId.trim() : ''
    if (!/^[1-9]\d{0,14}$/.test(samithiId))
      reject(400, 'Choose a Samithi or enter its Sai Connect Samithi ID.')
    const period = previewPeriod(b.from, b.to)
    const code = await selectedMaster(b)
    const master = await get('framework', code, b.editionId)
    if (!master) reject(404, 'Framework was not found.')
    let catalog =
      master.draft || master.inspection ||
      (await versionCatalog(code, master.published))
    // A question being edited is previewed with its unsaved Sai Connect links.
    if (b.question !== undefined) catalog = withPreviewQuestion(catalog, b.question)
    // The unit's own names are read for the details a convenor confirms.
    const identity = ['samithi', 'district', 'state', 'category'].map((path) => ({
      id: 'preview:' + path,
      source: path,
    }))
    const source = await saiConnectSnapshot(
      { saiConnectSamithiId: samithiId },
      { ...catalog, period, questions: [...catalog.questions, ...identity] },
    )
    let projected
    try {
      projected = formView(
        { source, answers: {} },
        bindSources(catalog, source),
      ).source
    } catch {
      reject(400, 'This question cannot be previewed yet. Check its answer settings.')
    }
    if (source.data.activityMasters)
      projected.data.activityMasters = source.data.activityMasters
    const name = (value) => (typeof value === 'string' ? value : undefined)
    return {
      source: projected,
      unit: {
        samithi: name(source.data.samithi),
        district: name(source.data.district),
        state: name(source.data.state),
        category: /bhajan/i.test(name(source.data.category) || '')
          ? 'bhajan-mandali'
          : 'samithi',
      },
    }
  }
  if (b.action === 'manageMasterDraft') {
    requireRight(p, 'frameworks')
    return manageMasterDraft(b, p.phone, await selectedMaster(b))
  }
  if (b.action === 'choiceListOptions') {
    // The question editor's Sai Connect lists, with the activities each adds when Sai Connect answers.
    if (!permitsAny(p, editRights)) reject(403, 'Framework access required.')
    const { endpoint, lists } = await readChoiceLists()
    try {
      return { lists, types: activityTypes(await activityMaster(endpoint)) }
    } catch (error) {
      if (error.status !== 503) throw error
      return { lists, types: null, error: error.message }
    }
  }
  // A version's questions and answer choices, with no responses, for a downloaded or
  // printed document: as stored, or as a cycle shows it to one category.
  if (b.action === 'questionnaireDocument') {
    requireRight(p, 'frameworks')
    return questionnaireDocument(await selectedMaster(b), b)
  }
  if (b.action === 'masterVersions') {
    if (!permitsAny(p, editRights))
      reject(403, 'Framework access required.')
    return {
      versions: await query(
        `SELECT v.id,v.version_no AS version,v.edition_name AS name,v.status,v.lock_version AS revision,v.published_at AS publishedAt,
        COUNT(CASE WHEN m.entity_type IN ('PILLAR','SECTION') THEN 1 END) AS sections,
        COUNT(CASE WHEN m.entity_type IN ('QUESTION','INDICATOR') THEN 1 END) AS questions,
        COUNT(CASE WHEN m.entity_type='DATA_POINT' AND COALESCE(JSON_UNQUOTE(JSON_EXTRACT(d.definition,'$.sourceOnly')),'false') <> 'true' THEN 1 END) AS points
       FROM framework_version v JOIN framework f ON f.id=v.framework_id
       LEFT JOIN version_definition d ON d.version_id=v.id LEFT JOIN master_entity m ON m.id=d.entity_id
       WHERE f.code=? AND v.status IN ('PUBLISHED','ARCHIVED','DRAFT')
       GROUP BY v.id,v.version_no,v.published_at ORDER BY (v.status='DRAFT') DESC,v.version_no DESC,v.id`,
        [await selectedMaster(b)],
      ),
    }
  }
  // Master default gradation rules of a framework edition, per category.
  if (b.action === 'gradation') {
    if (!permitsAny(p, editRights)) reject(403, 'Framework access required.')
    return gradationView(await selectedMaster(b), b.editionId, permits(p, 'assessment'), permits(p, 'publish'))
  }
  if (b.action === 'saveGradation') {
    requireRight(p, 'assessment')
    return saveGradation(await selectedMaster(b), b, p.phone, permits(p, 'publish'))
  }
  // A published version's assessment settings for a question change the cycles using it,
  // so changing them is a publishing act, with the rights a draft edit of the same parts needs.
  if (b.action === 'savePublishedAssessment') {
    requireRight(p, 'publish')
    requireAny(p, ['frameworks', 'assessment'])
    return savePublishedAssessment(await selectedMaster(b), b, p.phone, (needs) => requireAll(p, needs))
  }
  // A cycle's own gradation rules, per category.
  if (b.action === 'cycleGradation') {
    requireAny(p, ['cycles', 'assessment', 'publish'])
    return cycleGradationView(b.cycleId, permits(p, 'assessment'))
  }
  if (b.action === 'saveCycleGradation') {
    requireRight(p, 'assessment')
    return saveCycleGradation(b, p.phone)
  }
  if (b.action === 'cycleMaster') {
    requireAny(p, ['cycles', 'assessment'])
    const catalog =
      typeof b.id === 'string' &&
      Number.isSafeInteger(b.version) &&
      (await versionCatalog(b.id, b.version))
    if (!catalog) reject(404, 'Published framework version was not found.')
    return { catalog }
  }
  if (['getOrganisationEndpoint', 'saveOrganisationEndpoint', ...choiceListActions].includes(b.action)) {
    requireRight(p, p.role==='delegated'?'integrations':'cycles')
    if (p.role !== 'admin' && !(p.role==='delegated' && permits(p,'integrations'))) reject(403, 'System administrator access is required for integration settings.')
    if (b.action === 'getChoiceLists') return readChoiceLists()
    if (b.action === 'saveChoiceLists') return saveChoiceLists(b, p.phone)
    if (b.action === 'checkActivityMaster') {
      // Checks the endpoint being edited, before it is saved.
      const endpoint = b.endpoint ?? (await readChoiceLists()).endpoint
      const error = endpointError(endpoint)
      if (error) reject(400, error)
      return { types: activityTypes(await activityMaster(endpoint)) }
    }
    return organisationEndpointSettings(b, p.phone)
  }
  if (snapshotActions.includes(b.action)) {
    if (b.action === 'reconcileSourceIdentifier') requireRight(p, 'publish')
    const read = ['organisationSnapshot', 'validateSnapshot', 'captureLibrary', 'viewCapture'].includes(b.action)
    requireRight(
      p,
      ['openCycle', 'extendCoverage', 'removeCoverage'].includes(b.action) || (read && permits(p, 'publish'))
        ? 'publish'
        : 'cycles',
    )
    if (b.requestKey !== undefined && ['captureOrganisation','finalizeCapture','generateSnapshot','regenerateSnapshot','applyCapture'].includes(b.action)) {
      return once(p.phone,b,async () => {
        const result = await snapshotAction(b,p.phone)
        if (b.action === 'captureOrganisation') return {id:result.reviewId,value:result}
        if (b.action === 'finalizeCapture') return {id:result.captureId,value:result}
        return {id:result.cycle.generation,value:{generation:result.cycle.generation}}
      },async (q,id) => {
        if (b.action === 'captureOrganisation') return {reviewId:id}
        if (b.action === 'finalizeCapture') {
          const [row] = await q(`SELECT c.source_code AS cycleId FROM organisation_capture_review r
            LEFT JOIN assessment_cycle c ON c.AssessmentCycleID=r.cycle_id WHERE r.id=?`,[b.reviewId])
          return {captureId:id,cycleId:row?.cycleId ?? null}
        }
        return {generation:id}
      }).catch(async (error) => {
        // The receipt and the request's writes have rolled back. Keep a record of a failed import.
        throw await recordImportFailure(b, p.phone, error)
      })
    }
    return snapshotAction(b, p.phone)
  }
  if (b.action === 'saveCycle') {
    requireAny(p, ['cycles', 'assessment'])
    const result = await saveCycle(b.cycle, p.phone, undefined, {
      authorise: (needs) => requireAll(p, needs.size ? needs : ['cycles']),
      reopenAffected: (q, change) => reopenAffected(q, p, change),
    })
    // Changed questions can leave gradation rules naming indicators no longer graded.
    // The cycle is already saved, so this advisory check never fails the request.
    const gradationIssues = await cycleGradationIssues(result.id).catch(() => [])
    return gradationIssues.length ? { ...result, gradationIssues } : result
  }
  if (b.action === 'extendCycleClose') {
    requireRight(p, 'cycles')
    return extendCycleClose(b, p.phone)
  }
  if (b.action === 'setCycleActive') {
    requireRight(p, 'publish')
    return setCycleActive(b, p.phone)
  }
  if (b.action === 'setCycleLanguages') {
    requireRight(p, 'cycles')
    return setCycleLanguages(b, p.phone)
  }
  if (b.action === 'cycleLanguageGaps') {
    requireRight(p, 'cycles')
    return cycleLanguageGaps(b)
  }
  // Adding to a published version is a publishing act.
  if (b.action === 'draftAdditions') {
    requireRight(p, 'publish')
    return draftAdditions(b)
  }
  if (b.action === 'addFromDraft') {
    requireRight(p, 'publish')
    return addFromDraft(b, p.phone)
  }
  // Correcting a published version's wording is a publishing act too. Clearing answers or
  // reopening submissions with it also needs the reopening permission.
  if (b.action === 'translationFixes') {
    requireRight(p, 'publish')
    return translationFixes(b)
  }
  if (b.action === 'applyTranslationFixes') {
    requireRight(p, 'publish')
    return applyTranslationFixes(b, p.phone, {
      authorise: (needs) => requireAll(p, needs),
      reopen: (f, reason) => reopenSubmission(f, p, reason),
    })
  }
  // A new answer option goes into the cycle's published version and its framework's drafts.
  if (b.action === 'cycleOptions') {
    requireRight(p, 'publish')
    return cycleOptions(b)
  }
  if (b.action === 'addCycleOption') {
    requireRight(p, 'publish')
    return addCycleOption(b, p.phone)
  }
  // A new order of a question's answer options goes into the cycle's published version and
  // its framework's drafts. The panel lists the questions with cycleOptions.
  if (b.action === 'reorderCycleOptions') {
    requireRight(p, 'publish')
    return reorderCycleOptions(b, p.phone)
  }
  // Changed answer limits go into the cycle's published version and its framework's drafts.
  // Clearing the answers they refuse, or reopening submissions with them, also needs the
  // reopening permission.
  if (b.action === 'cycleLimits') {
    requireRight(p, 'publish')
    return cycleLimits(b)
  }
  if (b.action === 'changeCycleLimits') {
    requireRight(p, 'publish')
    return changeCycleLimits(b, p.phone, {
      authorise: (needs) => requireAll(p, needs),
      reopen: (f, reason) => reopenSubmission(f, p, reason),
    })
  }
  const cycleActions = [
    'state',
    'confirm',
    'answer',
    'submit',
    'reopenForm',
    'reopenSubmissions',
    'viewResponse',
    'exportReport',
  ]
  if (p.role !== 'convenor' && !cycleActions.includes(b.action))
    return draftEdits.has(b.action) ? manageDraftEdit(p, b) : manage(p, b)
  const cycles = await listCycles(
    p.role !== 'convenor' && permitsAny(p, editRights),
  )
  function choose(available) {
    if (b.cycleId != null) {
      const found = available.find((c) => c.id === b.cycleId)
      if (!found) reject(404, 'Assessment cycle was not found.')
      return found
    }
    if (b.action !== 'state' && available.length > 1)
      reject(409, 'Refresh and select the assessment cycle.')
    return available.find((c) => c.writable) || available[0]
  }
  if (p.role !== 'convenor') {
    const available = cycles.filter(
      (c) =>
        c.status !== 'draft' ||
        permitsAny(p, editRights),
    )
    const cycle = choose(available)
    return b.action === 'state'
      ? {
          ...(await reviewerState(p, cycle, b.masterWorkspace === true, b.includeUnitReport !== false, b.editionId,
            await selectedMaster(b))),
          cycle,
          cycles: available,
        }
      : manage(p, b, cycle)
  }
  const unit = b.unit && b.unit !== p.phone ? await get('account', b.unit) : p
  if (!unit || !scoped(p, unit) || unit.role !== 'convenor' || !unit.active)
    reject(403, 'This unit is outside your access.')
  const participation = p.saiParticipation ?? (cycles.some((c) => c.snapshotGeneration)
    ? await query(
        'SELECT s.* FROM cycle_participant s JOIN convenor_organisation o ON o.unit_id=s.unitId WHERE o.phone=?',
        [unit.phone],
      )
    : [])
  const frozenUnits = new Map(participation.map((s) => [s.cycle_code, s]))
  const available = cycles.filter(
    (c) =>
      c.status !== 'draft' &&
      (p.saiParticipation || c.snapshotGeneration ? frozenUnits.has(c.id) : covers(c, unit.category)),
  )

  const cycle = choose(available)
  const { form: f, catalog, previousSubmission } = cycle
    ? await unitForm(
        { ...unit, ...frozenUnits.get(cycle.id) },
        cycle,
        b.action === 'state',
        p.saiParticipation && frozenUnits.get(cycle.id),
      )
    : {}
  if (b.action === 'state') {
    const units = [{ phone: p.phone, samithi: p.samithi }]
    for (const id of p.unitIds || []) {
      const u = await get('account', id)
      if (u?.active && scoped(p, u))
        units.push({ phone: id, samithi: u.samithi })
    }
    return {
      profile: {
        ...publicAccount(p),
        phone: unit.phone,
        name: unit.name,
        state: unit.state,
        district: unit.district,
        samithi: unit.samithi,
        category: unit.category,
        ...f?.unit,
        signedInName: p.name,
        role: 'convenor',
      },
      cycle,
      cycles: available,
      selectedUnit: unit.phone,
      ...(previousSubmission && { previousSubmission }),
      previousCycle: await previousCycleAnswers(f, cycle),
      assessment: f ? formView(f, catalog) : null,
      catalog: f ? formCatalog(catalog) : null,
      units,
      rights: p.rights,
    }
  }
  if (b.action === 'submit' && b.requestKey !== undefined) {
    if (!cycle || !f) reject(409,'This assessment is unavailable.')
    async function restore(q, revisionId) {
      const [{assessmentId, revisionNo}] = await q('SELECT assessment_id AS assessmentId,revision_no AS revisionNo FROM assessment_revision WHERE id=?',[revisionId])
      const [frozen] = await readForms(q,{assessmentId,revisionNo,frozenOnly:true})
      if (!frozen || frozen.unitId !== f.unitId || frozen.cycleId !== cycle.id) reject(403,'Submission is outside your access.')
      frozen.unit.phone = unit.phone
      return {assessment:formView(frozen,bindSources(catalog,frozen.source))}
    }
    return once(p.phone,b,async q => {
      await saveResponse()
      const [r] = await q(`SELECT r.id FROM assessment a JOIN assessment_cycle c ON c.AssessmentCycleID=a.cycle_id
        JOIN assessment_revision r ON r.assessment_id=a.id WHERE c.source_code=? AND a.unit_id=? AND r.status='FROZEN'
        ORDER BY r.revision_no DESC LIMIT 1`,[cycle.id,f.unitId])
      return {id:r.id,value:await restore(q,r.id)}
    },restore)
  }
  return saveResponse()
  async function saveResponse() {
    if (!cycle?.writable || !f)
      reject(409, 'This cycle is unavailable for data entry.')
    if (f.has_submitted && b.action === 'submit')
      return { assessment: formView(f, catalog) }
    if (f.has_submitted) reject(409, 'This form has been submitted.')
    if (b.revision !== f.revision) conflict()
    if (b.action === 'confirm') {
      if (
        !unitProfileFields.includes(b.field) ||
        typeof b.value !== 'boolean'
      )
        reject(400, 'Select a listed detail and confirm Yes or No.')
      f.confirmations[b.field] = b.value
    } else {
      if (!unitProfileConfirmed(f.confirmations, f.unit))
        reject(400, 'Confirm Yes for all three unit details before continuing.')
      if (['answer', 'skip', 'clear'].includes(b.action)) {
        const q = visible(catalog, f.answers, f.source).find((q) => q.id === b.id)
        if (!q) reject(400, 'This question is unavailable.')
        if (b.action === 'answer') {
          const value = materialize(q, b.value, f.source)
          const problem = issue(q, value, f.source, f.answers, false,
            { answers: f.answers, questions: catalog.questions })
          if (problem) reject(400, problem)
        } else if (sourceLocked(q, f.source)) {
          reject(400, 'This card is read-only.')
        }
        applyCardEdit(f, catalog, q, b, { actor: p.phone, at: now() })
        f.percent = assessmentSummary(catalog, f).percent
      } else if (b.action === 'submit') {
        if (assessmentSummary(catalog, f).remaining.length)
          reject(400, 'Complete the applicable questions before submitting.')
        f.has_submitted = true
        f.submitted_at = now()
        f.submittedBy = p.name || p.phone
        f.audit.push(event(p, 'Submitted', f.unit.samithi + ' · v' + f.version))
      } else reject(400, 'Unknown action.')
    }
    f.updated_at = now()
    if (p.saiParticipation) {
      if (!(await transaction(q => saveForm(q,f,f.revision,false,frozenUnits.get(cycle.id).unitId)))) conflict()
    } else await write('form', f.id, f, f.revision)
    f.revision++
    return { assessment: formView(f, catalog) }
  }
}
