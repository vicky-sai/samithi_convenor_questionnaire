import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import test from 'node:test'
import { isolatedDatabase, seedPortal } from './mysql.js'
import { query } from '../server/database.js'
import { reviewMember, saiWorkspace } from '../server/sai-workspace.js'

await isolatedDatabase()
await seedPortal()

test('sample cycles separate locales, retain progress across rounds and preserve edits on reseed', async () => {
  const seed = () =>
    execFileSync(process.execPath, ['scripts/seed-access-review.js'], {
      stdio: 'pipe',
    })
  const review = (id, body = {}) =>
    saiWorkspace(
      reviewMember('DEMO' + id),
      { action: 'state', ...body },
      { review: true },
    )
  await query(
    "UPDATE organisation_service SET source_mode='sample' WHERE service_code='hierarchy'",
  )
  seed()
  const national = await review(106)
  assert.equal(national.submissions.length, 7)
  assert.equal(new Set(national.submissions.map((r) => r.state.id)).size, 2)
  assert.equal((await review(105)).submissions.length, 5)
  const kolkata = await review(104)
  assert.equal(kolkata.submissions.length, 4)
  const bengaluru = await review(102, { accessMode: 'viewer' })
  assert.deepEqual(
    bengaluru.submissions.map((r) => r.cycleName),
    ['Access review · 2025', 'Access review · 2024'],
  )
  const counts = []
  for (const r of bengaluru.submissions) {
    const detail = await review(102, {
      accessMode: 'viewer',
      action: 'submissionDetail',
      assessmentId: r.assessmentId,
    })
    counts.push(detail.record.answers['MP-01'])
  }
  assert.deepEqual(counts, [53, 41])
  await assert.rejects(
    review(104, {
      action: 'submissionDetail',
      assessmentId: bengaluru.submissions[0].assessmentId,
    }),
    { status: 404 },
  )
  const cycleId = 'sai-access-review-2025'
  const draft = await review(103, { cycleId })
  assert.equal(draft.assessment.has_submitted, false)
  await review(103, {
    action: 'answer',
    cycleId,
    id: 'MP-02',
    value: 17,
    revision: draft.assessment.revision,
  })
  seed()
  const retained = await review(103, { cycleId })
  assert.equal(retained.assessment.answers['MP-02'], 17)
  assert.equal((await review(106)).submissions.length, 7)
})
