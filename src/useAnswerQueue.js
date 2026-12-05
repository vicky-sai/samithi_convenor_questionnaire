import { useEffect, useRef, useState } from 'react'
import { api } from './api.js'
import { applyCardEdit } from './framework.js'

// Writes share one revision counter per assessment, so only send the head of
// the queue. The view includes all later edits while that request is in flight.
export function useAnswerQueue(record, catalog, onSaved) {
  const [queue, setQueue] = useState([])
  const [failure, setFailure] = useState(null)
  const sending = useRef(null)
  const head = queue[0]
  const revision = record?.revision
  const cycleId = record?.cycleId
  const phone = record?.unit.phone

  useEffect(() => {
    if (!head || failure || sending.current) return
    const timer = setTimeout(async () => {
      sending.current = head
      try {
        const { assessment } = await api(head.action, {
          unit: phone, cycleId, revision, value: head.value,
          ...(head.action === 'confirm' ? { field: head.id } : { id: head.id }),
        })
        onSaved(assessment)
        setQueue((pending) => pending.filter((entry) => entry !== head))
      } catch (error) {
        setFailure(error)
      } finally {
        sending.current = null
      }
    }, Math.max(0, head.due - Date.now()))
    return () => clearTimeout(timer)
  }, [head, failure, revision, cycleId, phone, onSaved])

  function enqueue(action, id, value) {
    const entry = { action, id, value, due: Date.now() + (action === 'answer' ? 250 : 0) }
    setQueue((pending) => {
      const last = pending.at(-1)
      if (last?.action === action && last.id === id && last !== sending.current)
        return [...pending.slice(0, -1), entry]
      return [...pending, entry]
    })
  }

  let view = record
  if (queue.length) {
    view = { ...record, answers: { ...record.answers }, edits: { ...record.edits }, confirmations: { ...record.confirmations } }
    for (const entry of queue) {
      if (entry.action === 'confirm') {
        view.confirmations[entry.id] = entry.value
        continue
      }
      const question = catalog.questions.find((q) => q.id === entry.id)
      if (question) applyCardEdit(view, catalog, question, entry, true)
    }
  }
  return { view, enqueue, pending: !!head, failure, retry: () => setFailure(null) }
}
