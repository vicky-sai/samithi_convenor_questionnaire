import {readQuestionRules, writeQuestionRule} from './question-assessment-store.js'
import { transaction } from './database.js'
import { clearDraft } from './catalog-store.js'
import { copyVersionGradeConfigs, deleteVersionGradeConfigs } from './gradation-store.js'
import { masterFrameworkId } from '../src/data/cycle-questionnaire.js'
import { levelLabel, levelMaster, levelOf } from '../src/data/admin-levels.js'

// A stale failure tells the editor to reload the editions it chose from.
function fail(status, message, stale = false) {
  throw Object.assign(new Error(message), { status, ...(stale && { stale: true }) })
}

// Copy the stored definitions directly so source bindings, rules and translation
// keys retain their exact values even for editions imported before the portal.
async function copyContents(q, source, target) {
  await q(
    `INSERT INTO version_definition(version_id,entity_id,active,display_order,definition,applicable)
    SELECT ?,entity_id,active,display_order,definition,applicable FROM version_definition WHERE version_id=?`,
    [target, source],
  )
  await q(
    `UPDATE version_definition dest JOIN version_definition src ON src.entity_id=dest.entity_id
    SET dest.parent_entity_id=src.parent_entity_id WHERE dest.version_id=? AND src.version_id=?
    AND src.parent_entity_id IS NOT NULL`,
    [target, source],
  )
  for (const [table, columns] of [
    ['question_assessment_calculation','point_id,source_question_id,operation,value_field,filter_field,filter_option'],
    ['definition_source', 'entity_id,binding_kind,data_point_id'],
    [
      'indicator_setting',
      'indicator_id,pillar_id,classification_code,critical,assess_indicator,include_in_pillar,include_in_overall,include_in_findings',
    ],
    [
      'indicator_input',
      'indicator_id,input_entity_id,active,source_selection,display_order,field_code',
    ],
    [
      'rule_definition',
      'stable_code,stage,target_code,priority,active,condition_ast,outcome',
    ],
  ]) {
    await q(
      `INSERT INTO ${table}(version_id,${columns})
      SELECT ?,${columns} FROM ${table} WHERE version_id=?`,
      [target, source],
    )
  }
  for (const {entity,rule} of await readQuestionRules(q,source)) await writeQuestionRule(q,target,entity,rule)
}

// A district, state or national framework is created with its first draft. Its
// category and framework take the level as their code.
async function startLevel(q, level) {
  const code = levelMaster(level)
  const labelKey = 'category/' + code + '/label'
  if ((await q('SELECT id FROM category WHERE code=?', [code])).length)
    fail(409, 'The category code ' + code + ' is already in use, so this framework cannot be started.')
  try {
    await q('INSERT INTO translation_key(code) VALUES (?) ON DUPLICATE KEY UPDATE id=id', [labelKey])
    const category = await q('INSERT INTO category(code,label_key) VALUES (?,?)', [code, labelKey])
    const framework = await q('INSERT INTO framework(category_id,code,portal_label) VALUES (?,?,?)',
      [category.insertId, code, levelLabel(level)])
    return { id: framework.insertId }
  } catch (error) {
    if (error?.code === 'ER_DUP_ENTRY') fail(409, 'This framework was started in another session. Reload and try again.', true)
    throw error
  }
}

// A blank draft starts with no pillars, questions, indicators, data points or
// rules. It shares only the languages and indicator classes of every edition.
// A copy takes a published version of another level's framework as its start.
export function manageMasterDraft(b, actor, master = masterFrameworkId) {
  const level = levelOf(master)
  const name = typeof b.name === 'string' ? b.name.trim() : ''
  const blank = b.mode === 'blank'
  const copy = b.mode === 'copy'
  if (
    (b.mode === 'create' || b.mode === 'rename' || blank || copy) &&
    (!name || name.length > 100)
  )
    fail(400, 'Enter a draft name of up to 100 characters.')
  if (!['create', 'blank', 'copy', 'replace', 'rename', 'discard'].includes(b.mode))
    fail(400, 'Choose a draft action.')
  const from = copy ? levelMaster(b.fromLevel) : null
  if (copy && (!from || from === master || !Number.isSafeInteger(b.fromVersion)))
    fail(400, 'Choose a published version of another level’s framework to copy.')
  return transaction(async (q) => {
    let [frame] = await q(
      'SELECT id FROM framework WHERE code=? FOR UPDATE',
      [master],
    )
    if (!frame && (blank || copy) && level !== 'unit') frame = await startLevel(q, level)
    if (!frame) fail(404, 'The master framework is unavailable.')
    const versions = await q(
      'SELECT * FROM framework_version WHERE framework_id=?',
      [frame.id],
    )
    const [copied] = copy
      ? await q(
          `SELECT v.* FROM framework_version v JOIN framework f ON f.id=v.framework_id
          WHERE f.code=? AND v.version_no=? AND v.status IN ('PUBLISHED','ARCHIVED')`,
          [from, b.fromVersion],
        )
      : []
    if (copy && !copied) fail(404, 'The version to copy is unavailable.')
    const source = blank ? null : copy ? copied : versions.find((v) => v.id === b.sourceId)
    if (!blank && (!source || !['PUBLISHED', 'ARCHIVED', 'DRAFT'].includes(source.status)))
      fail(404, 'The source edition is unavailable.')
    if (!blank && !copy && source.lock_version !== b.sourceRevision)
      fail(
        409,
        'The source edition changed. Reload the versions and try again.',
        true,
      )
    const target = b.mode === 'replace'
      ? versions.find((v) => v.id === b.targetId)
      : source
    if (b.mode === 'discard' && source.status !== 'DRAFT')
      fail(409, 'Only a working draft can be discarded.', true)
    if (
      b.mode !== 'create' && !blank && !copy &&
      (target?.status !== 'DRAFT' ||
        (b.mode === 'replace' &&
          (source.id === target.id ||
            target.lock_version !== b.targetRevision)))
    )
      fail(
        409,
        'Choose a different working draft and check its latest revision.',
        true,
      )
    if (
      (b.mode === 'rename' || b.mode === 'create' || blank || copy) &&
      versions.some(
        (v) =>
          v.status === 'DRAFT' &&
          (b.mode !== 'rename' || v.id !== source.id) &&
          (v.edition_name || 'Working draft').toLowerCase() ===
            name.toLowerCase(),
      )
    )
      fail(409, 'A working draft already has that name.')
    let id = target?.id
    if (b.mode === 'rename') {
      await q(
        'UPDATE framework_version SET edition_name=?,lock_version=lock_version+1 WHERE id=?',
        [name, id],
      )
    } else if (b.mode === 'discard') {
      await clearDraft(q, id)
      await q('DELETE FROM rule_definition WHERE version_id=?', [id])
      await deleteVersionGradeConfigs(q, id)
      await q("DELETE FROM framework_version WHERE id=? AND status='DRAFT'", [id])
    } else if (blank) {
      // Use the release a first-ever draft gets, so every language is available.
      const [release] = await q(
        "SELECT MAX(id) AS id FROM translation_release WHERE status='PUBLISHED'",
      )
      if (release?.id == null)
        fail(409, 'No published translation release is available for a new draft.')
      id = (
        await q(
          `INSERT INTO framework_version(framework_id,version_no,edition_name,status,translation_release_id)
          VALUES (?,?,?,'DRAFT',?)`,
          [frame.id, versions.some((v) => v.version_no === 0) ? null : 0, name, release.id],
        )
      ).insertId
    } else {
      if (b.mode === 'create' || copy) {
        // The new draft belongs to this framework, also when it copies another level's.
        id = (
          await q(
            `INSERT INTO framework_version(framework_id,version_no,edition_name,status,translation_release_id,portal_metadata)
          SELECT ?,?,?, 'DRAFT',translation_release_id,portal_metadata FROM framework_version WHERE id=?`,
            [
              frame.id,
              versions.some((v) => v.version_no === 0) ? null : 0,
              name,
              source.id,
            ],
          )
        ).insertId
      } else {
        await clearDraft(q, id)
        await q('DELETE FROM rule_definition WHERE version_id=?', [id])
        await deleteVersionGradeConfigs(q, id)
        await q(
          `UPDATE framework_version dest JOIN framework_version src ON src.id=?
          SET dest.translation_release_id=src.translation_release_id,dest.portal_metadata=src.portal_metadata,
          dest.lock_version=dest.lock_version+1 WHERE dest.id=?`,
          [source.id, id],
        )
      }
      await copyContents(q, source.id, id)
      // Gradation defaults are kept per category, so only a draft of the same framework takes them.
      if (source.framework_id === frame.id) await copyVersionGradeConfigs(q, source.id, id)
    }
    await q(
      'UPDATE framework SET portal_revision=portal_revision+1 WHERE id=?',
      [frame.id],
    )
    const action = b.mode + 'MasterDraft'
    await q(
      `INSERT INTO audit_event(actor_id,action_code,object_type,object_id,details)
      VALUES ((SELECT id FROM app_user WHERE external_subject=?),?,'FRAMEWORK',?,?)`,
      [
        actor,
        action,
        String(frame.id),
        JSON.stringify({
          actor,
          action,
          created_at: new Date().toISOString(),
          detail: {
            name:
              b.mode === 'replace' || b.mode === 'discard'
                ? target.edition_name || 'Working draft'
                : name,
            sourceId: source?.id ?? null,
            draftId: id,
          },
        }),
      ],
    )
    if (b.mode === 'discard') {
      const active = versions.find((v) => v.status === 'PUBLISHED')
      const other = versions.find((v) => v.status === 'DRAFT' && v.id !== id)
      return { editionId: active?.id ?? other?.id ?? null }
    }
    return { editionId: id }
  })
}
