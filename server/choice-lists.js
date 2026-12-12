import { query, transaction, json } from './database.js'
import { choiceListSetting, choiceListsError, defaultChoiceLists } from '../src/data/choice-lists.js'

const problem = (status, message) => Object.assign(Error(message), { status })
const changed = () =>
  problem(409, 'The choice lists were changed in another session. Reload them and try again.')

// The lists are one row of portal_setting (migration 024). Without a row, the defaults apply.
export async function readChoiceLists(q = query) {
  let row
  try {
    ;[row] = await q(
      'SELECT value_json AS value,lock_version AS revision FROM portal_setting WHERE setting_key=?',
      [choiceListSetting],
    )
  } catch (error) {
    if (error?.code !== 'ER_NO_SUCH_TABLE') throw error
    return { ...structuredClone(defaultChoiceLists), revision: 0, ready: false }
  }
  const value = row ? json(row.value) : defaultChoiceLists
  return {
    endpoint: value.endpoint || defaultChoiceLists.endpoint,
    lists: structuredClone(value.lists || []),
    revision: row?.revision ?? 0,
    ready: true,
  }
}

function describe(before, after) {
  const parts = []
  if (before.endpoint !== after.endpoint) parts.push('Endpoint ' + after.endpoint)
  const old = new Map(before.lists.map((list) => [list.code, list]))
  for (const list of after.lists) {
    const prior = old.get(list.code)
    const what = list.name + ' (' + list.code + ', types ' + list.types.join(' ') + ')'
    if (!prior) parts.push('Added ' + what)
    else if (prior.active !== list.active) parts.push((list.active ? 'Activated ' : 'Deactivated ') + what)
    else if (prior.name !== list.name || prior.types.join() !== list.types.join()) parts.push('Changed ' + what)
  }
  return (parts.join(' · ') || 'No changes').slice(0, 512)
}

export async function saveChoiceLists({ endpoint, lists, revision }, actor) {
  if (!Number.isSafeInteger(revision) || revision < 0)
    throw problem(400, 'Reload the choice lists and try again.')
  await transaction(async (q) => {
    const current = await readChoiceLists(q)
    if (!current.ready) throw problem(409, 'Apply database migration 024 before saving choice lists.')
    if (current.revision !== revision) throw changed()
    const error = choiceListsError({ endpoint, lists }, current)
    if (error) throw problem(400, error)
    const value = {
      endpoint,
      lists: lists.map((list) => ({
        code: list.code, name: list.name.trim(), types: list.types, active: list.active,
      })),
    }
    let result
    try {
      result = revision === 0
        ? await q(
          `INSERT INTO portal_setting(setting_key,value_json,lock_version,updated_by,updated_at)
          VALUES (?,?,1,(SELECT id FROM app_user WHERE external_subject=?),UTC_TIMESTAMP(6))`,
          [choiceListSetting, JSON.stringify(value), actor],
        )
        : await q(
          `UPDATE portal_setting SET value_json=?,lock_version=lock_version+1,
          updated_by=(SELECT id FROM app_user WHERE external_subject=?),updated_at=UTC_TIMESTAMP(6)
          WHERE setting_key=? AND lock_version=?`,
          [JSON.stringify(value), actor, choiceListSetting, revision],
        )
    } catch (error) {
      if (error?.code === 'ER_DUP_ENTRY') throw changed()
      throw error
    }
    if (!result.affectedRows) throw changed()
    await q(
      `INSERT INTO audit_event(actor_id,action_code,object_type,object_id,operation_detail)
      SELECT id,'Changed Sai Connect choice lists','SAI_CONNECT_CHOICE_LISTS',?,? FROM app_user WHERE external_subject=?`,
      [choiceListSetting, describe(current, value), actor],
    )
  })
  return readChoiceLists()
}
