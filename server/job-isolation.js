// One queued job's writes are undone on their own when it fails, also inside a larger
// operation such as an idempotent batch, so a failing job is set aside and the rest go on.
export async function isolated(q, work) {
  if (!q.text) return { value: await work() }
  await q.text('SAVEPOINT queued_job')
  try {
    const value = await work()
    await q.text('RELEASE SAVEPOINT queued_job')
    return { value }
  } catch (error) {
    // Without the savepoint, as after a deadlock, the whole operation must fail.
    try {
      await q.text('ROLLBACK TO SAVEPOINT queued_job')
    } catch {
      throw error
    }
    return { error }
  }
}

// A failed job stops blocking the queue. Its run keeps the reason, and a retry queues it again.
export async function setAside(q, job, error) {
  await q("UPDATE evaluation_job SET status='ERROR',attempts=attempts+1 WHERE id=?", [job.id])
  await q("UPDATE evaluation_run SET status='ERROR',authoritative=0,reason=? WHERE id=?", [
    ('Processing failed: ' + (error?.message || 'unknown error')).slice(0, 1000),
    job.run_id,
  ])
}
