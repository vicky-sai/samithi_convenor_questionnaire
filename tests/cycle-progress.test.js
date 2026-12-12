// The order of the assessment levels, without a database.
import assert from 'node:assert/strict'
import test from 'node:test'
import { prerequisiteIssue } from '../server/cycle-progress.js'

const level = (total, done, failed = 0) => ({ total, done, failed, queued: 0, unruled: 0 })

test('a level runs once the level before it is complete, set-aside submissions included', () => {
  const progress = (question, pillar) => ({ submitted: 3, question, pillar, overall: level(3, 0) })
  assert.equal(prerequisiteIssue(undefined, 'PILLAR'), '')
  assert.equal(prerequisiteIssue(progress(level(0, 0), level(0, 0)), 'PILLAR'), '')
  assert.equal(prerequisiteIssue(progress(level(3, 3), level(3, 0)), 'PILLAR'), '')
  assert.equal(
    prerequisiteIssue(progress(level(3, 1), level(3, 0)), 'PILLAR'),
    'Finish question assessment first: 2 of 3 submitted revisions still need it.',
  )
  assert.equal(
    prerequisiteIssue(progress(level(3, 1, 2), level(3, 0)), 'PILLAR'),
    'Finish question assessment first: 2 of 3 submitted revisions still need it, including 2 set aside after failing. Retry them once the cause is fixed.',
  )
  // Overall gradation follows pillar gradation, whatever question assessment shows.
  assert.equal(
    prerequisiteIssue(progress(level(3, 3), level(3, 2)), 'OVERALL'),
    'Finish pillar gradation first: 1 of 3 submitted revisions still needs it.',
  )
  assert.equal(prerequisiteIssue(progress(level(3, 3), level(3, 3)), 'OVERALL'), '')
})
