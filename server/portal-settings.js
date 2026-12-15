import { query, transaction, json } from './database.js'
import {
  settingDefaults, settingError, responseLevels, responseLevelNames, regionalLanguages, availableLanguages,
} from '../src/data/settings.js'

const problem = (status, message) => Object.assign(Error(message), { status })
const missingTable = (error) => error?.code === 'ER_NO_SUCH_TABLE'

// Before migration 024 every setting keeps its default.
async function storedRows(q, lock = false) {
  try {
    return await q(
      'SELECT setting_key AS setting,value_json AS value,lock_version AS revision FROM portal_setting' +
        (lock ? ' FOR UPDATE' : ''),
    )
  } catch (error) {
    if (missingTable(error)) return null
    throw error
  }
}

export async function readSettings(q = query) {
  const rows = await storedRows(q)
  const settings = structuredClone(settingDefaults),
    revisions = Object.fromEntries(Object.keys(settingDefaults).map((key) => [key, 0]))
  for (const row of rows || []) {
    if (!Object.hasOwn(settings, row.setting)) continue
    settings[row.setting] = { ...settings[row.setting], ...json(row.value) }
    revisions[row.setting] = row.revision
  }
  return { settings, revisions, ready: rows !== null }
}

const settingAudit = `SELECT u.external_subject AS actor,e.action_code AS action,e.object_id AS setting,
  e.operation_detail AS detail,DATE_FORMAT(e.created_at,'%Y-%m-%dT%H:%i:%s.%fZ') AS created_at
  FROM audit_event e JOIN app_user u ON u.id=e.actor_id WHERE e.object_type='PORTAL_SETTING' ORDER BY e.id DESC LIMIT 50`

// The languages convenors and office bearers can choose, English first.
export async function respondentLanguages(q = query) {
  return availableLanguages((await readSettings(q)).settings)
}

export async function settingsView() {
  return { ...(await readSettings()), history: await query(settingAudit) }
}

function describe(key, value) {
  const names = (on) => responseLevels.filter((l) => value[l] === on).map((l) => responseLevelNames[l]).join(', ')
  if (key === 'responseVisibility')
    return ['Answers visible to: ' + (names(true) || 'none'), 'Tracking only: ' + (names(false) || 'none')].join(' · ')
  if (key === 'responseExport')
    return ['Answers downloadable by: ' + (names(true) || 'none'), 'No downloads: ' + (names(false) || 'none')].join(' · ')
  if (key === 'gradeVisibility')
    return ['Grades visible to: ' + (names(true) || 'none'), 'No grades: ' + (names(false) || 'none')].join(' · ')
  if (key === 'reopenOnNewQuestions')
    return value.automatic
      ? 'Submitted questionnaires reopen automatically when new questions apply'
      : 'Submitted questionnaires with new questions wait to be reopened by hand'
  if (key === 'previousCycleAnswers')
    return value.convenors ? 'Convenors see their previous cycle answers' : 'Convenors do not see previous cycle answers'
  if (key === 'respondentLanguages') {
    const names = (on) => regionalLanguages.filter(({ id }) => value[id] === on).map((l) => l.english).join(', ')
    return ['Languages available to respondents: English' + (names(true) ? ', ' + names(true) : ''),
      'Not available: ' + (names(false) || 'none')].join(' · ')
  }
  return JSON.stringify(value)
}

export async function saveSetting({ key, value, revision }, actor) {
  const error = settingError(key, value)
  if (error) throw problem(400, error)
  if (!Number.isSafeInteger(revision) || revision < 0) throw problem(400, 'Reload the settings and try again.')
  await transaction(async (q) => {
    const rows = await storedRows(q, true)
    if (rows === null) throw problem(409, 'Apply database migration 024 before changing settings.')
    const current = rows.find((r) => r.setting === key)?.revision ?? 0
    if (current !== revision)
      throw problem(409, 'These settings were changed in another session. Reload and try again.')
    await q(
      `INSERT INTO portal_setting(setting_key,value_json,lock_version,updated_by,updated_at)
      VALUES (?,?,1,(SELECT id FROM app_user WHERE external_subject=?),UTC_TIMESTAMP(6))
      ON DUPLICATE KEY UPDATE value_json=VALUES(value_json),lock_version=lock_version+1,
      updated_by=VALUES(updated_by),updated_at=VALUES(updated_at)`,
      [key, JSON.stringify(value), actor],
    )
    await q(
      `INSERT INTO audit_event(actor_id,action_code,object_type,object_id,operation_detail)
      SELECT id,'Changed portal settings','PORTAL_SETTING',?,? FROM app_user WHERE external_subject=?`,
      [key, describe(key, value), actor],
    )
  })
  return settingsView()
}
