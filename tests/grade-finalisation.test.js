// Draft and final grades, without a database: a finalisation holds only while the level's
// runs are the ones it finalised, and overall grades are final only while pillar grades are.
import assert from 'node:assert/strict'
import test from 'node:test'
import { gradeFinality } from '../server/grade-finalisation.js'

const at = '2027-02-02 20:00:00.000000'
// A query stand-in: runs of each level by cycle, and the stored finalisations.
const database = (runs, rows) => async (sql) => {
  if (sql.includes('FROM evaluation_run')) return runs
  if (sql.includes('FROM grade_finalisation')) {
    if (rows instanceof Error) throw rows
    return rows
  }
  throw new Error('Unexpected query')
}
const runs = (cycle, pillar, overall) => [
  { cycle_id: cycle, engine: 'pillar-gradation-v1', n: pillar[0], last: pillar[1] },
  { cycle_id: cycle, engine: 'overall-gradation-v1', n: overall[0], last: overall[1] },
]
const row = (cycle, level, count, last) => ({ cycle_id: cycle, level, run_count: count, last_run_id: last, finalised_at: at })

test('grades are drafts until finalised, and stay final while their runs are unchanged', async () => {
  assert.deepEqual(await gradeFinality(database([], []), []), new Map())
  const draft = (await gradeFinality(database(runs(1, [3, 40], [3, 52]), []), [1])).get(1)
  assert.deepEqual(draft, { pillar: { token: '3.40', finalisedAt: null }, overall: { token: '3.52', finalisedAt: null } })

  const both = [row(1, 'PILLAR', 3, 40), row(1, 'OVERALL', 3, 52)]
  const final = (await gradeFinality(database(runs(1, [3, 40], [3, 52]), both), [1])).get(1)
  assert.deepEqual([final.pillar.finalisedAt, final.overall.finalisedAt], ['2027-02-02T20:00:00Z', '2027-02-02T20:00:00Z'])

  // A rerun (newer run) or superseded runs (fewer runs) put the level back to draft.
  const rerun = (await gradeFinality(database(runs(1, [3, 40], [3, 60]), both), [1])).get(1)
  assert.deepEqual([rerun.pillar.finalisedAt !== null, rerun.overall.finalisedAt], [true, null])
  const superseded = (await gradeFinality(database(runs(1, [2, 40], [3, 52]), both), [1])).get(1)
  assert.deepEqual([superseded.pillar.finalisedAt, superseded.overall.finalisedAt], [null, null])
  // Overall grades are final only while pillar grades are.
  const overallOnly = (await gradeFinality(database(runs(1, [3, 40], [3, 52]), [row(1, 'OVERALL', 3, 52)]), [1])).get(1)
  assert.equal(overallOnly.overall.finalisedAt, null)
  // Each cycle has its own state; a cycle with no runs has nothing final.
  const two = await gradeFinality(database([...runs(1, [3, 40], [3, 52]), ...runs(2, [1, 70], [1, 71])], [...both, row(2, 'PILLAR', 0, 0)]), [1, 2, 3])
  assert.deepEqual([...two.keys()], [1, 2, 3])
  assert.equal(two.get(2).pillar.finalisedAt, null)
  assert.deepEqual(two.get(3), { pillar: { token: '0.0', finalisedAt: null }, overall: { token: '0.0', finalisedAt: null } })
})

test('before migration 028 every grade reads as a draft', async () => {
  const missing = Object.assign(new Error("Table 'grade_finalisation' doesn't exist"), { code: 'ER_NO_SUCH_TABLE' })
  const state = (await gradeFinality(database(runs(1, [3, 40], [3, 52]), missing), [1])).get(1)
  assert.deepEqual([state.pillar.finalisedAt, state.overall.finalisedAt], [null, null])
  await assert.rejects(gradeFinality(database(runs(1, [3, 40], [3, 52]), new Error('Lost connection')), [1]), /Lost connection/)
})
