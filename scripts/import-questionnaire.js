// Imports Questionnaire V1.3 into a working draft of the master framework of
// Samithis and Bhajan Mandalis:
//   npm run db:import-questionnaire -- --to <database> [--reference <database>] [--check]
// The questionnaire is the structured form of
// CONTEXT_SDF_Codex_Handover/questionnaire/SDF_Questionnaire_V1_3.docx kept in
// src/data/v13-profile.json and src/data/v13-pillars.json: the unit profile, the
// nine pillars and the reflections, with their questions, answer types and
// choices. The Sai Connect profile data points come with it, mapped as
// scripts/map-sai-connect.js maps them, so the profile fields that Sai Connect
// fills stay linked.
// Every phrase is translated into each regional language: first with the
// reference database's wording for the same phrase (its master's working draft,
// or its published version), then with the V1.3 translation set
// (tests/fixtures/question-languages.json.gz). The translations stay drafts for
// translators to review in the Translation tab.
// The draft is the target's working draft when it has no pillars or questions
// yet, keeping its data points, or a new working draft named "Questionnaire
// V1.3". Nothing is published. --check reports what would be imported, compares
// it with the reference's master, and changes nothing.
import { gunzipSync } from 'node:zlib'
import { readFileSync } from 'node:fs'
import mysql from 'mysql2/promise'
import { mysqlConfig } from '../server/config.js'
import { clearDraft, readCatalog, writeCatalog } from '../server/catalog-store.js'
import { validateCatalog } from '../server/definitions.js'
import { baseline } from '../server/fixtures.js'
import { questionLanguages, translationGroups, wordingFields } from '../server/question-languages.js'
import { syncProfileCatalog } from '../server/sai-connect-catalog.js'
import { masterFrameworkId } from '../src/data/cycle-questionnaire.js'
import { levelLabel, levelOf } from '../src/data/admin-levels.js'

// Translations are cached by release id, which the two databases share, so the
// reference is read through its own instance of the catalogue store.
const referenceStore = await import('../server/catalog-store.js?reference')

const args = process.argv.slice(2)
const check = args.includes('--check')
const option = (flag) => (args.includes(flag) ? args[args.indexOf(flag) + 1] : undefined)
const target = option('--to')
const reference = option('--reference')
const name = /^\w{1,64}$/
const draftName = 'Questionnaire V1.3'
const actor = 'db:import-questionnaire'
const stop = (message) => {
  console.error('Import failed: ' + message)
  process.exit(1)
}
if (!name.test(target ?? ''))
  stop('name the target database: npm run db:import-questionnaire -- --to <database> [--reference <database>]')
if (reference !== undefined && !name.test(reference)) stop('name the reference database after --reference.')
if (reference === target) stop('the reference must be a different database from the target.')
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`
const list = (ids) => (ids.length > 12 ? ids.slice(0, 12).join(', ') + ` and ${ids.length - 12} more` : ids.join(', '))

// The questionnaire, with the Sai Connect profile data points.
function questionnaire() {
  const { sections, questions } = structuredClone(baseline)
  const { draft } = syncProfileCatalog({ sections, questions, indicators: [], dataPoints: structuredClone(baseline.dataPoints) })
  return draft
}

// A draft that already has data points keeps them; the questionnaire's fields
// link to the one with the same Sai Connect path.
function mergePoints(existing, built, questions) {
  if (!existing.length) return built
  const byPath = new Map(existing.map((p) => [p.path, p]))
  const ids = new Set(existing.map((p) => p.id))
  const renamed = new Map()
  const added = []
  for (const point of built) {
    const same = byPath.get(point.path)
    if (same) {
      if (same.id !== point.id) renamed.set(point.id, same.id)
    } else if (ids.has(point.id)) throw new Error(`the draft's data point ${point.id} has a different Sai Connect path.`)
    else added.push(point)
  }
  const relink = (node) => {
    if (renamed.has(node.dataPoint)) node.dataPoint = renamed.get(node.dataPoint)
    node.fields?.forEach(relink)
  }
  questions.forEach(relink)
  return [...existing, ...added]
}

// Each phrase takes the reference's wording for the same phrase, then the
// reference's wording for the same English, then the V1.3 translation set.
function translate(catalog, sources) {
  const counts = { reference: 0, v13: 0, missing: 0, phrases: 0 }
  for (const group of ['sections', 'questions'])
    for (const item of catalog[group]) {
      const known = sources.items.get(group + ':' + item.id)
      const theirs = new Map(known ? wordingFields(known).map((f) => [f.key, f]) : [])
      for (const field of wordingFields(item)) {
        counts.phrases++
        const value =
          typeof field.node[field.prop] === 'string' ? { en: field.node[field.prop] } : { ...field.node[field.prop] }
        const same = theirs.get(field.key)
        for (const { id } of questionLanguages) {
          const text = [
            same?.english === field.english ? same.node[same.prop]?.[id] : undefined,
            sources.reference[id]?.[field.english],
          ].find((t) => typeof t === 'string' && t.trim())
          if (text) {
            value[id] = text
            counts.reference++
          } else if (sources.v13[id]?.[field.english]?.trim()) {
            value[id] = sources.v13[id][field.english]
            counts.v13++
          } else counts.missing++
        }
        field.node[field.prop] = value
      }
    }
  return counts
}

// What differs from the reference's master, by question code.
function compare(ours, theirs) {
  const shape = (q) =>
    JSON.stringify([
      q.type,
      q.label?.en,
      (q.options || []).map((o) => [o.id, o.label?.en]),
      (q.fields || []).map((f) => [f.id, f.type, f.label?.en, (f.options || []).map((o) => o.id)]),
    ])
  const mine = new Map(ours.questions.map((q) => [q.id, q]))
  const known = new Map(theirs.questions.map((q) => [q.id, q]))
  const differ = [...mine.keys()].filter((id) => known.has(id) && shape(mine.get(id)) !== shape(known.get(id)))
  return {
    same: [...mine.keys()].filter((id) => known.has(id)).length - differ.length,
    differ,
    theirsOnly: [...known.keys()].filter((id) => !mine.has(id)),
    oursOnly: [...mine.keys()].filter((id) => !known.has(id)),
  }
}

const connectTo = (database) => mysql.createConnection(mysqlConfig({ ...process.env, MYSQL_DATABASE: database }))
const dst = await connectTo(target)
const ref = reference ? await connectTo(reference) : null
const q = async (sql, values = []) => (await dst.execute(sql, values))[0]
q.text = (sql) => dst.query(sql)
const rq = async (sql, values = []) => (await ref.execute(sql, values))[0]
try {
  const catalog = questionnaire()
  const lines = []

  // The reference: its master's working draft, or its published version.
  const sources = {
    items: new Map(),
    reference: {},
    v13: JSON.parse(
      gunzipSync(readFileSync(new URL('../tests/fixtures/question-languages.json.gz', import.meta.url))).toString('utf8'),
    ),
  }
  let comparison = null
  if (ref) {
    const [version] = await rq(
      `SELECT v.* FROM framework_version v JOIN framework f ON f.id=v.framework_id
       WHERE f.code=? AND (v.status='PUBLISHED' OR (v.status='DRAFT' AND v.version_no=0))
       ORDER BY v.status='DRAFT' DESC LIMIT 1`,
      [masterFrameworkId],
    )
    if (version) {
      const theirs = await referenceStore.readCatalog(rq, version)
      const packs = await referenceStore.languagePacks(rq, null, version.translation_release_id)
      for (const [locale, pack] of Object.entries(packs)) sources.reference[locale] = { ...pack }
      for (const group of translationGroups)
        for (const item of theirs[group] || []) {
          sources.items.set(group + ':' + item.id, item)
          for (const field of wordingFields(item))
            for (const { id } of questionLanguages) {
              const text = field.node[field.prop]?.[id]
              if (typeof text === 'string' && text.trim()) (sources.reference[id] ??= {})[field.english] = text
            }
        }
      comparison = {
        ...compare(catalog, theirs),
        from: version.status === 'DRAFT' ? 'working draft' : `version ${version.version_no}`,
      }
    }
  }
  const counts = translate(catalog, sources)

  if (!check) await dst.beginTransaction()
  const lock = check ? '' : ' FOR UPDATE'
  const [frame] = await q(`SELECT id FROM framework WHERE code=?${lock}`, [masterFrameworkId])
  if (!frame)
    throw new Error(
      `${target} has no ${masterFrameworkId} framework. Copy the frameworks first: npm run db:copy-configuration -- --to ${target} --frameworks`,
    )
  const drafts = await q(`SELECT * FROM framework_version WHERE framework_id=? AND status='DRAFT'${lock}`, [frame.id])
  let draft = drafts.find((v) => v.version_no === 0)
  const empty = { sections: [], questions: [], indicators: [], dataPoints: [] }
  const before = draft ? await readCatalog(q, draft) : empty
  if (before.sections.length || before.questions.length || before.indicators.length)
    throw new Error(
      `the working draft "${draft.edition_name || 'Working draft'}" already has ${plural(before.sections.length, 'section')} ` +
        `and ${plural(before.questions.length, 'question')}. Nothing was imported.`,
    )
  if (!draft && drafts.some((v) => (v.edition_name || 'Working draft').toLowerCase() === draftName.toLowerCase()))
    throw new Error(`another working draft is already named "${draftName}". Nothing was imported.`)
  const [release] = await q("SELECT MAX(id) AS id FROM translation_release WHERE status='PUBLISHED'")
  if (!draft && release?.id == null) throw new Error(`${target} has no published translation release. Run npm run db:setup on it first.`)

  const keptPoints = before.dataPoints.length
  const next = {
    ...before,
    sections: catalog.sections,
    questions: catalog.questions,
    indicators: [],
    dataPoints: mergePoints(before.dataPoints, catalog.dataPoints, catalog.questions),
  }
  try {
    validateCatalog(next, before)
  } catch (error) {
    throw new Error('the questionnaire did not pass validation: ' + error.message)
  }

  const pillars = next.sections.filter((s) => s.kind === 'pillar')
  const others = next.sections.filter((s) => s.kind !== 'pillar')
  const choices = (nodes) => nodes.reduce((n, x) => n + (x.options?.length || 0) + choices(x.fields || []), 0)
  const linked = (nodes) => nodes.reduce((n, x) => n + (x.dataPoint ? 1 : 0) + linked(x.fields || []), 0)
  const label = (s) => s.label?.en || s.id
  lines.push(
    `Framework: ${masterFrameworkId} (${levelLabel(levelOf(masterFrameworkId))}), ` +
      (draft ? `into the working draft "${draft.edition_name || 'Working draft'}"` : `a new working draft "${draftName}"`) +
      '.',
    `Sections: ${plural(pillars.length, 'pillar')} and ${others.map(label).join(', ')}.`,
    `Questions: ${next.questions.length}, with ${plural(choices(next.questions), 'answer choice')}; ` +
      next.sections.map((s) => `${label(s)} ${next.questions.filter((x) => x.section === s.id).length}`).join(', ') +
      '.',
    `Sai Connect data points: ${next.dataPoints.length}` +
      (keptPoints ? `, ${keptPoints} of them already in the draft` : '') +
      `; ${plural(linked(next.questions), 'question field')} filled from them.`,
    `Translations: ${counts.phrases} phrases in ${questionLanguages.length} languages (${questionLanguages.map((l) => l.english).join(', ')}): ` +
      `${counts.reference} from ${reference ?? 'the reference'}, ${counts.v13} from the V1.3 translation set, ${counts.missing} missing. ` +
      'They stay drafts for review in the Translation tab.',
  )
  if (comparison)
    lines.push(
      `Compared with the master in ${reference} (${comparison.from}): ${comparison.same} questions the same` +
        (comparison.differ.length ? `; ${comparison.differ.length} differ: ${list(comparison.differ)}` : '') +
        (comparison.theirsOnly.length ? `; only in ${reference}, not imported: ${list(comparison.theirsOnly)}` : '') +
        (comparison.oursOnly.length ? `; only in V1.3: ${list(comparison.oursOnly)}` : '') +
        '.',
    )
  else if (reference) lines.push(`${reference} has no master framework version to compare with.`)

  if (!check) {
    const event = (action, detail) =>
      q(
        `INSERT INTO audit_event(actor_id,action_code,object_type,object_id,details) VALUES (NULL,?,'FRAMEWORK',?,?)`,
        [action, String(frame.id), JSON.stringify({ actor, action, created_at: new Date().toISOString(), detail })],
      )
    if (!draft) {
      const { insertId } = await q(
        `INSERT INTO framework_version(framework_id,version_no,edition_name,status,translation_release_id)
         VALUES (?,0,?,'DRAFT',?)`,
        [frame.id, draftName, release.id],
      )
      ;[draft] = await q('SELECT * FROM framework_version WHERE id=?', [insertId])
      await event('blankMasterDraft', { name: draftName, sourceId: null, draftId: insertId })
      next.translationReleaseId = draft.translation_release_id
    }
    await clearDraft(q, draft.id)
    await writeCatalog(q, draft.id, next)
    await q('UPDATE framework_version SET lock_version=lock_version+1 WHERE id=?', [draft.id])
    await q('UPDATE framework SET portal_revision=portal_revision+1 WHERE id=?', [frame.id])
    await event(
      'saveConfig',
      `Imported Questionnaire V1.3: ${plural(pillars.length, 'pillar')}, ${plural(next.questions.length, 'question')}, ` +
        `translations in ${questionLanguages.length} languages`,
    )
    await dst.commit()
  }
  console.log(check ? `Questionnaire V1.3 for ${target}, would import:` : `Imported Questionnaire V1.3 into ${target}:`)
  for (const line of lines) console.log('  ' + line)
  console.log(
    check
      ? 'Nothing was changed.'
      : 'The framework stays a draft: review it and its translations, then publish it from Frameworks.',
  )
} catch (error) {
  if (!check) await dst.rollback().catch(() => {})
  console.error('Import failed: ' + error.message)
  process.exitCode = 1
} finally {
  await ref?.end()
  await dst.end()
}
