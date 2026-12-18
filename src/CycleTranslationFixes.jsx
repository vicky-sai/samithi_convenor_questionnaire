import React, { useEffect, useRef, useState } from 'react'
import { useConfirmation } from './Confirmation.jsx'
import { SidePanel } from './SidePanel.jsx'
import { languages } from './data/catalog.js'

const fixId = (p) => JSON.stringify([p.group, p.itemId, p.key, p.locale])
const count = (n, word, plural = word + 's') => n + ' ' + (n === 1 ? word : plural)
const languageName = (id) => languages.find((l) => l.id === id)?.english || id
const parts = {
  label: 'Text',
  help: 'Help text',
  instructions: 'Instructions',
  subsection: 'Subsection heading',
  unknownLabel: '“Not known” label',
  detailLabel: 'Detail label',
  totalLabel: 'Total label',
  description: 'Description',
}
const part = (p) => {
  const prop = JSON.parse(p.key).at(-1)
  return [p.context, parts[prop] || prop].filter(Boolean).join(' · ')
}
const effectNames = {
  none: 'Keep the answers',
  clear: 'Clear answers not yet submitted',
  reopen: 'Also reopen submitted questionnaires and clear the answer',
}

// Copies translation fixes approved in a working draft into the published version an
// in-progress cycle uses. Only the regional wording of phrases whose English is the same
// changes; the cycle stays on its version. For each corrected question, the answers in this
// cycle can stay, be cleared where not submitted, or be cleared in submitted questionnaires too.
export function CycleTranslationFixes({ cycle, frameworks, api, refresh, onClose, onDone }) {
  const ask = useConfirmation()
  const [request, setRequest] = useState({ category: null, draftId: null })
  const [data, setData] = useState(null)
  const [picked, setPicked] = useState(() => new Set())
  const [effects, setEffects] = useState({})
  const [locale, setLocale] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(true)
  const sending = useRef(false)
  // Why the list was reloaded after a refused apply, kept on show with the new list.
  const reloaded = useRef('')
  useEffect(() => {
    let live = true
    setBusy(true)
    setError(reloaded.current)
    reloaded.current = ''
    api('translationFixes', { cycleId: cycle.id, ...request })
      .then((d) => {
        if (!live) return
        setData(d)
        setPicked(new Set())
        setEffects({})
        setLocale('')
      })
      .catch((e) => live && setError(e.message))
      .finally(() => live && setBusy(false))
    return () => {
      live = false
    }
  }, [cycle.id, request])
  const fixes = data?.fixes || []
  const shown = fixes.filter((p) => !locale || p.locale === locale)
  const locales = [...new Set(fixes.map((p) => p.locale))]
  const items = []
  for (const p of shown) {
    const last = items.at(-1)
    if (last && last.group === p.group && last.itemId === p.itemId) last.fixes.push(p)
    else items.push({ group: p.group, itemId: p.itemId, code: p.code, item: p.item, fixes: [p] })
  }
  const chosen = fixes.filter((p) => picked.has(fixId(p)))
  // Questions with a chosen fix, in list order.
  const questions = [...new Map(chosen.filter((p) => p.group === 'questions').map((p) => [p.itemId, p])).values()]
  const answered = questions.filter((p) => data.answers[p.itemId])
  const effectOf = (id) => effects[id] || 'none'
  function toggle(p, on) {
    const next = new Set(picked)
    if (on) next.add(fixId(p))
    else next.delete(fixId(p))
    setPicked(next)
  }
  function toggleShown(on) {
    const next = new Set(picked)
    for (const p of shown) {
      if (on) next.add(fixId(p))
      else next.delete(fixId(p))
    }
    setPicked(next)
  }
  async function submit(e) {
    e.preventDefault()
    if (sending.current || busy || !chosen.length) return
    const codes = (effect) => questions.filter((p) => effectOf(p.itemId) === effect).map((p) => p.code).join(', ')
    const [clearing, reopening] = [codes('clear'), codes('reopen')]
    const others = data.others.length
      ? 'These cycles also use version ' + data.version + ' and will show the new wording too: ' + data.others.join(', ') + '. '
      : 'No other cycle uses version ' + data.version + '. '
    const answers = clearing || reopening
      ? (clearing ? 'Answers to ' + clearing + ' are cleared in ' + cycle.name + ' where the questionnaire is not yet submitted. ' : '') +
        (reopening ? 'Answers to ' + reopening + ' are cleared in ' + cycle.name + ', and submitted questionnaires with such an answer are reopened so the convenor answers again. ' : '') +
        'Other cycles keep their answers. '
      : 'Answers already given stay as they are. '
    const confirmed = await ask(
      'Apply ' + count(chosen.length, 'translation fix', 'translation fixes') + ' to version ' + data.version + '?',
      'The new wording becomes part of published version ' + data.version + '. The English text and everything else in the version stay as they are. ' +
        others + answers + 'Convenors see the new wording when they next open the questionnaire.',
      'Apply fixes',
    )
    if (!confirmed) return
    sending.current = true
    setBusy(true)
    setError('')
    try {
      const result = await api('applyTranslationFixes', {
        cycleId: cycle.id,
        category: data.category,
        draftId: data.draftId,
        revision: data.revision,
        fixes: chosen.map(({ group, itemId, key, locale }) => ({ group, itemId, key, locale })),
        effects: Object.fromEntries(questions.map((p) => [p.itemId, effectOf(p.itemId)])),
      })
      onDone(result)
    } catch (err) {
      setError(err.message)
      if (err.status === 409) {
        await refresh().catch(() => {})
        reloaded.current = err.message
        setRequest((r) => ({ ...r }))
      }
    } finally {
      sending.current = false
      setBusy(false)
    }
  }
  const categoryName = (id) => frameworks.find((f) => f.id === id)?.label || id
  const allShown = shown.length > 0 && shown.every((p) => picked.has(fixId(p)))
  return (
    <SidePanel title="Apply translation fixes from draft" onClose={() => !sending.current && onClose()}>
      <form className="fa-dialog-body fa-stack" onSubmit={submit}>
        <p>
          Translations corrected and approved in a draft of the framework can be copied into the version{' '}
          <strong>{cycle.name}</strong> uses. Only the regional wording changes; the cycle stays on its version.
        </p>
        {data && (
          <div className="fa-cols">
            {data.categories.length > 1 && (
              <label className="fa-field">
                Unit category
                <select value={data.category} disabled={busy}
                  onChange={(e) => setRequest({ category: e.target.value, draftId: null })}>
                  {data.categories.map((c) => <option key={c} value={c}>{categoryName(c)}</option>)}
                </select>
              </label>
            )}
            <label className="fa-field">
              Fixes from
              <select value={data.draftId} disabled={busy || data.drafts.length < 2}
                onChange={(e) => setRequest({ category: data.category, draftId: Number(e.target.value) })}>
                {data.drafts.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
            </label>
            {locales.length > 1 && (
              <label className="fa-field">
                Language
                <select value={locale} disabled={busy} onChange={(e) => setLocale(e.target.value)}>
                  <option value="">All languages</option>
                  {locales.map((id) => <option key={id} value={id}>{languageName(id)}</option>)}
                </select>
              </label>
            )}
          </div>
        )}
        {data && <small>{categoryName(data.category)} · Version {data.version}</small>}
        {busy && !data && <p role="status">Loading…</p>}
        {data && !fixes.length && (
          <p role="status">
            This draft has no approved translations that differ from version {data.version}. Correct the phrase in the draft’s
            Translation tab, and approve it after review.
          </p>
        )}
        {shown.length > 0 && (
          <fieldset className="fa-checks" disabled={busy}>
            <legend>Translation fixes</legend>
            <label className="fa-tick">
              <input type="checkbox" checked={allShown} onChange={(e) => toggleShown(e.target.checked)} />
              {locale ? 'All ' + languageName(locale) + ' fixes' : 'All fixes'}
            </label>
            {items.map((x) => (
              <div key={x.group + '|' + x.itemId} className="fa-stack">
                <strong>{x.code} · {x.item}</strong>
                {x.fixes.map((p) => (
                  <div key={fixId(p)} className="fa-stack">
                    <label className="fa-tick">
                      <input type="checkbox" checked={picked.has(fixId(p))} onChange={(e) => toggle(p, e.target.checked)} />
                      {languageName(p.locale)} · {part(p)}
                    </label>
                    <small>English: {p.english}</small>
                    <small>Now: {p.from || '(no wording yet — English is shown)'}</small>
                    <small>Fix: {p.to}</small>
                  </div>
                ))}
              </div>
            ))}
          </fieldset>
        )}
        {answered.length > 0 && (
          <fieldset className="fa-checks" disabled={busy}>
            <legend>Answers already given in this cycle</legend>
            {!data.writable && (
              <p className="fa-note">The cycle is not taking answers now, so answers can only be kept.</p>
            )}
            {answered.map((p) => {
              const n = data.answers[p.itemId]
              return (
                <label key={p.itemId} className="fa-field">
                  {p.code} · {count(n.unsubmitted, 'answer')} not yet submitted · {count(n.submitted, 'submitted answer')}
                  <select value={effectOf(p.itemId)} disabled={!data.writable}
                    onChange={(e) => setEffects({ ...effects, [p.itemId]: e.target.value })}>
                    {Object.entries(effectNames).map(([id, name]) => (
                      <option key={id} value={id} disabled={id === 'reopen' && !n.submitted}>{name}</option>
                    ))}
                  </select>
                </label>
              )
            })}
          </fieldset>
        )}
        {error && <p className="fa-error" role="alert">{error}</p>}
        <div className="fa-line">
          <button type="button" className="fa-action" disabled={sending.current} onClick={onClose}>Cancel</button>
          {fixes.length > 0 && (
            <button type="submit" className="fa-action accent" disabled={busy || !chosen.length}>
              {busy && sending.current ? 'Applying…' : 'Apply to version ' + data.version}
            </button>
          )}
        </div>
      </form>
    </SidePanel>
  )
}
