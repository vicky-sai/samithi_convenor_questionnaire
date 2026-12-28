import { useEffect, useRef, useState } from 'react'
import { api } from './api.js'
import { applyCardEdit } from './framework.js'
import { displayCode } from './data/definition-codes.js'
import { NOTICE_AFTER, dueNow, holdFor, readUnsaved, retryDelay, saveStep, unsavedKey, writeUnsaved } from './save-recovery.js'

const deviceStorage = () => {
  try {
    return window.localStorage
  } catch {
    return null
  }
}
const kept = 'Your answers are kept on this device.'

// Writes share one revision counter per assessment, so only send the head of
// the queue. The view includes all later edits while that request is in flight.
// Unsaved edits are kept on the device until the server has them, and restored after a reload,
// a closed tab or a new sign-in. A save that fails is sent again (see save-recovery.js); only
// the respondent can leave an answer out.
// `reload` returns the latest copy of the open form, or null.
export function useAnswerQueue(record, catalog, onSaved, reload) {
  const [queue, setQueue] = useState([])
  const [problem, setProblem] = useState(null)
  const [attempts, setAttempts] = useState(0)
  const [wake, setWake] = useState(0)
  const sending = useRef(null)
  const rebases = useRef(0)
  const hurry = useRef(false)
  const leaving = useRef(false)
  const restored = useRef(null)
  const latest = useRef(reload)
  latest.current = reload
  const questions = useRef(null)
  questions.current = catalog?.questions
  const head = queue[0]
  const revision = record?.revision
  const cycleId = record?.cycleId
  const phone = record?.unit.phone
  const submitted = Boolean(record?.has_submitted)
  const key = unsavedKey(record)
  // A lost connection keeps trying; anything else waits for the respondent.
  const blocked = Boolean(problem) && problem.kind !== 'offline'

  // Keep the unsaved edits on the device; restore them once when the form opens.
  useEffect(() => {
    const storage = deviceStorage()
    if (!key || !storage) return
    if (submitted) return writeUnsaved(storage, key, [])
    if (restored.current !== key) {
      restored.current = key
      const saved = readUnsaved(storage, key)
      if (saved.length) return setQueue((pending) => [...saved, ...pending])
    }
    writeUnsaved(storage, key, queue)
  }, [key, queue, submitted])

  // Signing in again loads the form afresh: carry on saving.
  useEffect(() => {
    if (problem?.kind === 'signin') retry()
  }, [record])

  // Leaving with unsaved edits asks first. They are restored on return either way.
  const unsaved = Boolean(head)
  useEffect(() => {
    if (!unsaved) return
    const warn = (event) => {
      if (leaving.current) return
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [unsaved])

  // A waiting answer is sent once the respondent moves on: a tap or focus outside the question
  // card (a panel, a menu, another control), or the page hidden or closed. The form screen also
  // calls sendNow when it moves to another question, record or part.
  useEffect(() => {
    const send = () => setQueue((pending) => dueNow(pending, Date.now(), sending.current))
    const outside = (event) => {
      if (!event.target?.closest?.('.sdf-question')) send()
    }
    const hidden = () => {
      if (document.visibilityState === 'hidden') send()
    }
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('focusin', outside, true)
    document.addEventListener('visibilitychange', hidden)
    window.addEventListener('pagehide', send)
    return () => {
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('focusin', outside, true)
      document.removeEventListener('visibilitychange', hidden)
      window.removeEventListener('pagehide', send)
    }
  }, [])

  // A connection that returns, or a page shown again, sends at once.
  useEffect(() => {
    if (!attempts) return
    const resume = () => {
      if (document.visibilityState === 'hidden') return
      hurry.current = true
      setWake((n) => n + 1)
    }
    window.addEventListener('online', resume)
    document.addEventListener('visibilitychange', resume)
    return () => {
      window.removeEventListener('online', resume)
      document.removeEventListener('visibilitychange', resume)
    }
  }, [attempts])

  useEffect(() => {
    if (!head || blocked || sending.current) return
    const wait = hurry.current ? 0 : attempts ? retryDelay(attempts) : Math.max(0, head.due - Date.now())
    hurry.current = false
    const timer = setTimeout(async () => {
      sending.current = head
      try {
        const { assessment } = await api(head.action, {
          unit: phone, cycleId, revision, value: head.value,
          ...(head.action === 'confirm' ? { field: head.id } : { id: head.id }),
        })
        sending.current = null
        rebases.current = 0
        setAttempts(0)
        setProblem(null)
        onSaved(assessment)
        setQueue((pending) => pending.filter((entry) => entry !== head))
      } catch (error) {
        const step = saveStep(error, rebases.current)
        if (step === 'reload') {
          // Often this page's own save landed and only the reply was lost. Load the latest
          // form; the queued edits are then sent again on top of it.
          rebases.current++
          const form = await Promise.resolve(latest.current?.()).catch(() => null)
          sending.current = null
          if (form) {
            onSaved(form)
            hurry.current = true
            setWake((n) => n + 1)
          } else setAttempts((n) => n + 1)
          return
        }
        sending.current = null
        if (step === 'retry') {
          setAttempts((n) => n + 1)
          if (attempts + 1 >= NOTICE_AFTER)
            setProblem({ kind: 'offline', message: 'Not saved yet: the connection was lost. ' + kept +
              ' They are saved as soon as the connection returns.' })
        } else if (step === 'signin') {
          setProblem({ kind: 'signin', message: 'Your session has ended. ' + kept +
            ' Sign in again and they are saved.' })
        } else {
          const q = step === 'refused' && questions.current?.find((x) => x.id === head.id)
          setProblem({
            kind: step, status: error.status,
            message: (step === 'refused' ? `An answer${q ? ' to ' + displayCode(q) : ''} was not saved: ` : '') +
              error.message + ' ' + kept,
          })
        }
      } finally {
        sending.current = null
      }
    }, wait)
    return () => clearTimeout(timer)
  }, [head, blocked, revision, cycleId, phone, onSaved, attempts, wake])

  function enqueue(action, id, value) {
    const entry = { action, id, value, due: Date.now() + holdFor(action) }
    setQueue((pending) => {
      const last = pending.at(-1)
      if (last?.action === action && last.id === id && last !== sending.current)
        return [...pending.slice(0, -1), entry]
      return [...pending, entry]
    })
  }
  function retry() {
    rebases.current = 0
    hurry.current = true
    setAttempts(0)
    setProblem(null)
    setWake((n) => n + 1)
  }
  // The respondent moved on: send what is waiting.
  function sendNow() {
    setQueue((pending) => dueNow(pending, Date.now(), sending.current))
  }
  // Only the respondent leaves out an answer the server refused.
  function leaveOut() {
    if (sending.current) return
    setQueue((pending) => pending.slice(1))
    retry()
  }
  // Reload or sign in again: the unsaved edits are on the device and restored after.
  function reloadPage() {
    leaving.current = true
    window.location.reload()
  }

  let view = record
  if (queue.length) {
    view = { ...record, answers: { ...record.answers }, edits: { ...record.edits }, confirmations: { ...record.confirmations } }
    for (const entry of queue) {
      if (entry.action === 'confirm') {
        view.confirmations[entry.id] = entry.value
        continue
      }
      const question = catalog?.questions.find((q) => q.id === entry.id)
      if (question) applyCardEdit(view, catalog, question, entry, true)
    }
  }
  return { view, enqueue, sendNow, pending: !!head, problem, retry, leaveOut, reloadPage }
}
