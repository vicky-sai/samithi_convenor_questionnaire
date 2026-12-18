// Master default gradation rules: storage, drafts, copies and publishing.
import test from 'node:test'
import assert from 'node:assert/strict'
import { isolatedDatabase, seedPortal } from './mysql.js'
import { query, transaction } from '../server/database.js'
import { clearDraft, readCatalog, writeCatalog } from '../server/catalog-store.js'
import { workspace } from '../server/workspace.js'
import { cleanConfig } from '../src/data/gradation.js'
import { defaultIndicatorSettings } from '../src/data/cycle-questionnaire.js'

await isolatedDatabase()
await seedPortal()

const admin = { role: 'admin', rights: ['frameworks', 'assessment', 'publish'], phone: '9000000109' }
const act = (action, body = {}, user = admin) => workspace(user, { action, level: 'unit', ...body })
const rejects = (promise, status, pattern) =>
  assert.rejects(promise, (e) => e.status === status && (!pattern || pattern.test(e.message)))
const lockOf = async (id) => (await query('SELECT lock_version FROM framework_version WHERE id=?', [id]))[0].lock_version

const condition = (key, parameter, extra = {}) => ({
  key,
  parameter,
  scope: 'pillar',
  classification: null,
  critical: false,
  subject: null,
  members: ['F'],
  operator: 'ge',
  value: 80,
  empty: 'unknown',
  ...extra,
})
const rule = (grade, priority, conditions, join = 'all', min = null) => ({ grade, priority, join, min, conditions })

test('master gradation rules are kept per category on working drafts and checked before publishing', async () => {
  const [live] = await query(
    "SELECT v.id,v.lock_version FROM framework_version v JOIN framework f ON f.id=v.framework_id WHERE f.code='samithi' AND v.status='PUBLISHED'",
  )
  const first = await act('gradation', { editionId: live.id })
  assert.deepEqual(first.categories.map((c) => c.id), ['bhajan-mandali', 'samithi'])
  assert.equal(first.editable, true)
  assert.equal(first.published, true)
  assert.deepEqual(first.configs, { 'bhajan-mandali': null, samithi: null })
  await rejects(act('gradation', { editionId: live.id }, { role: 'admin', rights: ['responses'], phone: '9000000109' }), 403)

  const { editionId: draft } = await act('manageMasterDraft', {
    mode: 'create', sourceId: live.id, sourceRevision: live.lock_version, name: 'Gradation draft',
  })
  // Assess three indicators in each of two pillars.
  await transaction(async (q) => {
    const [version] = await q('SELECT * FROM framework_version WHERE id=?', [draft])
    const catalog = await readCatalog(q, version)
    for (const pillar of ['FV', 'MP'])
      catalog.questions
        .filter((x) => x.section === pillar)
        .slice(0, 3)
        .forEach((x, i) => {
          x.indicator = {
            ...defaultIndicatorSettings,
            classification: i === 0 ? 'E' : 'C',
            critical: i === 0,
            questions: [],
            dataPoints: [],
            inputLinks: {},
          }
        })
    await clearDraft(q, draft)
    await writeCatalog(q, draft, catalog)
  })
  const config = {
    pillars: { MP: { graded: true, includeInOverall: false } },
    sets: [
      {
        level: 'PILLAR', pillar: null, fallback: 'C',
        rules: [
          rule('A', 1, [condition('a1', 'percentMeet')]),
          rule('B', 2, [condition('b1', 'percentMeet', { value: 50 }), condition('b2', 'percentMeet', { value: 33.33, classification: 'E', critical: true })], 'minimum', 1),
        ],
        guidance: [{ result: 'C', condition: null, expected: null, finding: 'Strengthen the pillar', recommendation: 'Plan activities', responsibility: 'Convenor' }],
      },
      {
        level: 'PILLAR', pillar: 'FV', fallback: 'NONE',
        rules: [
          rule('C', 1, [condition('c1', 'countMeet', { members: ['NF', 'UA'], value: 2, empty: 'false' })]),
          rule('A', 2, [condition('fv', 'indicatorOutcome', { subject: 'FV-01a', members: [], operator: 'eq', value: 'F' })], 'any'),
        ],
        guidance: [{ result: null, condition: 'fv', expected: false, finding: 'Indicator not fulfilled', recommendation: '', responsibility: '' }],
      },
      {
        level: 'OVERALL', pillar: null, fallback: 'NONE',
        rules: [
          // (o1 AND o2) OR o3: AND and OR combined are stored with a join per condition.
          rule('A', 1, [
            condition('o1', 'pillarGrade', { scope: null, subject: 'FV', members: [], operator: 'eq', value: 'A' }),
            { ...condition('o2', 'allMeet', { scope: 'all', classification: 'E', members: ['F', 'PF'], operator: 'eq', value: true, empty: 'true' }), connector: 'and' },
            { ...condition('o3', 'completeness', { scope: 'all', members: [], value: 100 }), connector: 'or' },
          ], 'mixed'),
        ],
        guidance: [],
      },
    ],
  }
  const save = (body, user) => act('saveGradation', { editionId: draft, category: 'samithi', revision: null, config, ...body }, user)
  // A published version's defaults also need publishing permission (see gradation-run.test.js).
  await rejects(save({ editionId: live.id }, { role: 'admin', rights: ['frameworks', 'assessment'], phone: '9000000109' }), 403, /publishing permission/)
  await rejects(save({}, { role: 'admin', rights: ['frameworks'], phone: '9000000109' }), 403)
  await rejects(save({ category: 'district' }), 400)
  const broken = structuredClone(config)
  broken.sets[0].rules[0].priority = 4
  await rejects(save({ config: broken }), 400, /Default pillar rules/)

  const saved = await save()
  assert.equal(saved.revision, 1)
  assert.deepEqual(cleanConfig(saved.config), cleanConfig(config))
  const overallRule = saved.config.sets.find((s) => s.level === 'OVERALL').rules[0]
  assert.deepEqual([overallRule.join, overallRule.conditions.map((c) => c.connector)], ['mixed', [null, 'and', 'or']])
  await rejects(save(), 409)
  const view = await act('gradation', { editionId: draft })
  assert.equal(view.editable, true)
  assert.equal(view.configs['bhajan-mandali'], null)
  assert.deepEqual(cleanConfig(view.configs.samithi), cleanConfig(config))

  // Saving again keeps the rule sets, so results that name them stay linked.
  const setIds = async () => (await query('SELECT id FROM grade_rule_set ORDER BY id')).map((r) => r.id)
  const before = await setIds()
  const changed = structuredClone(config)
  changed.sets[2].fallback = 'C'
  const second = await save({ revision: 1, config: changed })
  assert.equal(second.revision, 2)
  assert.deepEqual(await setIds(), before)
  assert.equal(second.config.sets[2].fallback, 'C')
  assert.equal((await query("SELECT COUNT(*) AS n FROM audit_event WHERE action_code='saveGradation'"))[0].n, 2)

  // A new draft of the same framework takes the rules; discarding it removes them.
  const { editionId: copy } = await act('manageMasterDraft', {
    mode: 'create', sourceId: draft, sourceRevision: await lockOf(draft), name: 'Copy',
  })
  const copied = await act('gradation', { editionId: copy })
  assert.equal(copied.configs.samithi.revision, 1)
  assert.deepEqual(cleanConfig(copied.configs.samithi), cleanConfig(changed))
  await act('manageMasterDraft', { mode: 'discard', sourceId: copy, sourceRevision: await lockOf(copy) })
  assert.equal((await query('SELECT COUNT(*) AS n FROM grade_config WHERE version_id=?', [copy]))[0].n, 0)

  // A rule that names an indicator no longer assessed blocks publishing until it is fixed.
  await query(
    `UPDATE indicator_setting s JOIN master_entity m ON m.id=s.indicator_id SET s.assess_indicator=0
    WHERE s.version_id=? AND m.entity_type='QUESTION' AND m.code='FV-01a'`,
    [draft],
  )
  const publish = async () => act('publishConfig', { id: 'samithi', editionId: draft, revision: await lockOf(draft) })
  await rejects(publish(), 400, /^Gradation for Samithi · Rules for .*FV-01a/)
  const fixed = structuredClone(changed)
  fixed.sets[1].rules = fixed.sets[1].rules.filter((r) => r.grade !== 'A')
  fixed.sets[1].guidance = []
  assert.equal((await save({ revision: 2, config: fixed })).revision, 3)
  await publish()
  assert.equal((await query('SELECT status FROM framework_version WHERE id=?', [draft]))[0].status, 'PUBLISHED')
  await rejects(save({ revision: 3, config: fixed }), 409, /published/)
  const published = await act('gradation', { editionId: draft })
  assert.equal(published.editable, false)
  assert.deepEqual(cleanConfig(published.configs.samithi), cleanConfig(fixed))
})

test('a cycle category uses its own rules once given them, and can return to the master defaults', async () => {
  const view = await act('cycleGradation', { cycleId: 'initial' })
  assert.deepEqual(view.categories.map((c) => [c.id, c.version, c.own, c.master]), [
    ['bhajan-mandali', 1, null, null],
    ['samithi', 1, null, null],
  ])
  assert.equal(view.editable, true)
  const config = {
    pillars: { FV: { graded: false, includeInOverall: false } },
    sets: [{ level: 'PILLAR', pillar: null, fallback: 'C', rules: [rule('A', 1, [condition('a', 'completeness', { members: [], value: 100 })])], guidance: [] }],
  }
  const save = (body, user) => act('saveCycleGradation', { cycleId: 'initial', category: 'samithi', revision: null, config, ...body }, user)
  // Version 1 assesses no indicators, so a rule cannot name one.
  const named = structuredClone(config)
  named.sets.push({ level: 'PILLAR', pillar: 'MP', fallback: 'NONE', guidance: [],
    rules: [rule('A', 1, [condition('m', 'indicatorOutcome', { subject: 'MP-01', members: [], operator: 'eq', value: 'F' })])] })
  await rejects(save({ config: named }), 400, /MP-01 is not assessed/)
  await rejects(save({ category: 'district' }), 400)
  await rejects(save({}, { role: 'admin', rights: ['cycles'], phone: '9000000109' }), 403)
  const saved = await save()
  assert.equal(saved.revision, 1)
  assert.deepEqual(cleanConfig(saved.config), cleanConfig(config))
  await rejects(save(), 409)
  const own = (await act('cycleGradation', { cycleId: 'initial' })).categories.find((c) => c.id === 'samithi').own
  assert.deepEqual(cleanConfig(own), cleanConfig(config))
  await rejects(save({ config: null }), 409)
  assert.deepEqual(await save({ config: null, revision: 1 }), { revision: null, config: null, superseded: 0 })
  assert.equal((await act('cycleGradation', { cycleId: 'initial' })).categories.find((c) => c.id === 'samithi').own, null)
  assert.deepEqual(
    (await query("SELECT action_code AS a FROM audit_event WHERE object_type='CYCLE' AND object_id='initial' AND action_code LIKE '%gradation%' ORDER BY id")).map((r) => r.a),
    ['Saved gradation rules', 'Returned to the master gradation rules'],
  )
})

test('a unit profile section is graded as a pillar once switched on, and the overall rules can name it', async () => {
  const [live] = await query(
    "SELECT v.id,v.lock_version FROM framework_version v JOIN framework f ON f.id=v.framework_id WHERE f.code='samithi' AND v.status='PUBLISHED'",
  )
  const { editionId: draft } = await act('manageMasterDraft', {
    mode: 'create', sourceId: live.id, sourceRevision: live.lock_version, name: 'Profile gradation',
  })
  // Assess two unit profile questions and use them in the profile's grade.
  await transaction(async (q) => {
    const [version] = await q('SELECT * FROM framework_version WHERE id=?', [draft])
    const catalog = await readCatalog(q, version)
    for (const id of ['PR-ESTABLISHED', 'PR-GEOGRAPHY'])
      catalog.questions.find((x) => x.id === id).indicator = {
        ...defaultIndicatorSettings, classification: 'E', pillarIncluded: true, questions: [], dataPoints: [], inputLinks: {},
      }
    await clearDraft(q, draft)
    await writeCatalog(q, draft, catalog)
  })
  const config = {
    pillars: { profile: { graded: true, includeInOverall: true } },
    sets: [
      { level: 'PILLAR', pillar: 'profile', fallback: 'C', rules: [rule('A', 1, [condition('p1', 'percentMeet')])], guidance: [] },
      {
        level: 'OVERALL', pillar: null, fallback: 'NONE',
        rules: [rule('A', 1, [condition('o1', 'pillarGrade', { scope: null, subject: 'profile', members: [], operator: 'eq', value: 'A' })])],
        guidance: [],
      },
    ],
  }
  const save = (body) => act('saveGradation', { editionId: draft, category: 'samithi', revision: null, config, ...body })
  // Until it is switched on, the profile is neither graded nor counted, so the overall rules cannot name it.
  await rejects(save({ config: { ...config, pillars: {} } }), 400, /profile/)
  const saved = await save()
  assert.deepEqual(cleanConfig(saved.config), cleanConfig(config))
  const [{ type }] = await query(
    'SELECT m.entity_type AS type FROM grade_pillar_setting p JOIN grade_config g ON g.id=p.config_id JOIN master_entity m ON m.id=p.pillar_id WHERE g.version_id=?',
    [draft],
  )
  assert.equal(type, 'SECTION')
  assert.deepEqual(cleanConfig((await act('gradation', { editionId: draft })).configs.samithi), cleanConfig(config))
  await act('manageMasterDraft', { mode: 'discard', sourceId: draft, sourceRevision: await lockOf(draft) })
})
