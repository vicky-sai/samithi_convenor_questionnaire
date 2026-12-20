import React, { useEffect, useRef, useState } from 'react'
import {
  CircleAlert,
  History,
  Pencil,
  Check,
  CircleCheck,
  ChevronRight,
} from 'lucide-react'
import { api } from './api.js'
import { useConfirmation } from './Confirmation.jsx'
import { languages } from './data/catalog.js'
import { keepUnsavedWork } from './data/translation-conflicts.js'

const groups = {
  sections: 'Sections and pillars',
  questions: 'Questions / Indicators',
  indicators: 'Evidence-only indicators',
  dataPoints: 'Sai Connect Data Points',
}
const captions = {
  label: 'Name or wording',
  description: 'Description',
  help: 'Explanatory notes',
  instructions: 'Answer instructions',
  subsection: 'Subheading',
  detailLabel: 'Follow-up prompt',
  unknownLabel: 'Unknown answer',
  totalLabel: 'Total',
}
const statuses = {
  changed: 'English changed',
  draft: 'Draft',
  reviewed: 'Reviewed',
  approved: 'Approved',
}
const itemKey = (item) => item.group + ':' + item.id

const statusIcons = {
  missing: CircleAlert,
  changed: History,
  draft: Pencil,
  reviewed: Check,
  approved: CircleCheck,
}

function PhraseStatus({ status, count }) {
  const Icon = statusIcons[status]
  const label = status === 'missing' ? 'Missing' : statuses[status]
  return (
    <span className="translation-status" data-status={status}>
      <Icon size={13} aria-hidden="true" />
      {label}
      {count != null && ' · ' + count}
    </span>
  )
}

function TranslationQueue({ groups, item, filter, choose, locked, searchBox }) {
  return (
    <aside className="translation-queue" aria-label="Items to translate">
      {searchBox}
      <div className="translation-groups">
        {groups.map(({ id, name, items }) => (
          <details key={id} open={items.includes(item) || undefined}>
            <summary>
              <ChevronRight size={16} aria-hidden="true" />
              <span>{name}</span>
              <small>{items.length}</small>
            </summary>
            <ul>
              {items.map((entry) => {
                const counts = {
                  missing: 0,
                  changed: 0,
                  draft: 0,
                  reviewed: 0,
                  approved: 0,
                }
                for (const field of entry.fields) {
                  if (!field.text.trim()) counts.missing++
                  counts[field.status]++
                }
                const shown = Object.hasOwn(counts, filter)
                  ? [filter]
                  : counts.missing || counts.changed
                    ? ['missing', 'changed']
                    : ['draft', 'reviewed', 'approved']
                return (
                  <li key={itemKey(entry)}>
                    <button
                      type="button"
                      aria-current={item === entry ? 'true' : undefined}
                      disabled={locked}
                      onClick={() => choose(entry)}
                    >
                      <span className="translation-item-name">
                        {entry.name}
                      </span>
                      <span className="translation-item-meta">
                        <small>
                          {entry.group === 'sections'
                            ? 'Section wording'
                            : entry.code}
                        </small>
                        {shown
                          .filter((status) => counts[status])
                          .map((status) => (
                            <PhraseStatus
                              key={status}
                              status={status}
                              count={counts[status]}
                            />
                          ))}
                      </span>
                    </button>
                  </li>
                )
              })}
            </ul>
          </details>
        ))}
      </div>
    </aside>
  )
}

export function Translations({
  assignedLanguages,
  editionId,
  onEditingChange,
  frame,
  editable: canEdit = false,
  editableLanguages,
  canApprove = false,
  onSaved,
}) {
  const available = languages.filter(
    (l) =>
      l.id !== 'en' && (!assignedLanguages || assignedLanguages.includes(l.id)),
  )
  const [preferred, setLocale] = useState('')
  const language = available.find((l) => l.id === preferred) || available[0]
  const locale = language?.id
  const editable = canEdit && (!editableLanguages || editableLanguages.includes(locale))
  const editorHeading = useRef(null)
  const [selected, setSelected] = useState('')
  const [search, setSearch] = useState('')
  const [data, setData] = useState(null)
  const [changes, setChanges] = useState({})
  const [reviews, setReviews] = useState({})
  // Phrases another session saved while this translator had unsaved work.
  const [conflicts, setConflicts] = useState({})
  const [filter, setFilter] = useState('')
  const [reload, setReload] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const ask = useConfirmation()
  useEffect(() => {
    let current = true
    setData(null)
    setError('')
    if (frame && locale)
      api('translationList', { id: frame, locale, editionId }).then(
        (result) => {
          if (current) {
            setData(result)
            setFilter(
              (prior) =>
                prior ||
                (result.items.some((i) =>
                  i.fields.some(
                    (f) => !f.text.trim() || f.status === 'changed',
                  ),
                )
                  ? 'attention'
                  : 'all'),
            )
          }
        },
        (err) => {
          if (current) setError(err.message)
        },
      )
    return () => {
      current = false
    }
  }, [frame, locale, editionId, reload])
  const matches = (f) =>
    filter === 'all' ||
    // Unsaved and conflicting phrases stay visible whichever filter is chosen.
    Object.hasOwn(changes, f.key) ||
    Object.hasOwn(conflicts, f.key) ||
    (filter === 'attention' && (!f.text.trim() || f.status === 'changed')) ||
    (filter === 'missing' ? !f.text.trim() : f.status === filter)
  const term = search.trim().toLowerCase()
  const sectionNames = new Map(data?.sections?.map((s) => [s.id, s.name]))
  function visibleFields(entry) {
    const fields = entry.fields.filter(matches)
    const title = [
      entry.name,
      entry.code || entry.id,
      sectionNames.get(entry.section),
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase()
    if (title.includes(term)) return fields
    return fields.filter((f) =>
      [f.english, f.text, f.context, captions[f.prop]].some((value) =>
        value?.toLowerCase().includes(term),
      ),
    )
  }
  const items = (data?.items || []).filter((i) => visibleFields(i).length)
  const item = items.find((i) => itemKey(i) === selected) || items[0]
  const buckets = new Map()
  for (const [id, name] of sectionNames)
    buckets.set('section:' + id, { id, name, items: [] })
  for (const entry of items) {
    const id = sectionNames.has(entry.section)
      ? 'section:' + entry.section
      : 'group:' + entry.group
    if (!buckets.has(id))
      buckets.set(id, { id, name: groups[entry.group], items: [] })
    buckets.get(id).items.push(entry)
  }
  const dirty =
    Object.keys(changes).length > 0 || Object.keys(reviews).length > 0
  // Reviewed phrases with wording can be approved together, one language at a time.
  const approvableField = (f) => f.status === 'reviewed' && f.text.trim()
  const approvable = items.flatMap((entry) =>
    visibleFields(entry)
      .filter(approvableField)
      .map((f) => ({
        group: entry.group,
        itemId: entry.id,
        key: f.key,
        // The phrase as shown, so approval still applies after other saves.
        base: { english: f.english, text: f.text, status: f.status },
      })),
  )
  const allReviewed = (data?.items || []).reduce(
    (total, entry) => total + entry.fields.filter(approvableField).length,
    0,
  )
  // Draft phrases with wording can be marked reviewed together, one language at a time.
  // Missing phrases and phrases whose English changed are left for a translator to check.
  const reviewableField = (f) => f.status === 'draft' && f.text.trim()
  const reviewable = items.flatMap((entry) =>
    visibleFields(entry)
      .filter(reviewableField)
      .map((f) => ({
        group: entry.group,
        itemId: entry.id,
        key: f.key,
        // The phrase as shown, so marking still applies after other saves.
        base: { english: f.english, text: f.text, status: f.status },
      })),
  )
  const allDrafts = (data?.items || []).reduce(
    (total, entry) => total + entry.fields.filter(reviewableField).length,
    0,
  )
  useEffect(() => {
    onEditingChange?.(dirty || busy)
    return () => onEditingChange?.(false)
  }, [dirty, busy, onEditingChange])
  const savingApprovals = canApprove && Object.keys(changes).length === 0 &&
    Object.values(reviews).every((status) => status === 'approved') &&
    (dirty || !editable)
  const reset = () => {
    setChanges({})
    setReviews({})
    setConflicts({})
    setError('')
    setNotice('')
  }
  // Another session saved this edition. Load its latest wording and keep this
  // translator's unsaved work, marking each phrase the other session changed.
  async function keepWorkAfterConflict(error) {
    const latest = await api('translationList', { id: frame, locale, editionId })
    // An unchanged revision means the conflict has another cause, such as publication.
    if (latest.revision === data.revision) return setError(error.message)
    const kept = keepUnsavedWork({ before: data, after: latest, changes, reviews })
    const marked = kept.conflicts,
      removed = kept.removed
    setData(latest)
    setChanges(kept.changes)
    setReviews(kept.reviews)
    setConflicts(marked)
    const gone = !removed
      ? ''
      : removed === 1
        ? ' One edited phrase no longer exists in this edition.'
        : ' ' + removed + ' edited phrases no longer exist in this edition.'
    const count = Object.keys(marked).length
    const remaining =
      Object.keys(kept.changes).length + Object.keys(kept.reviews).length
    if (count)
      setError(
        'Another session saved changes while you were editing. ' +
          (count === 1 ? 'One phrase you worked on was' : count + ' phrases you worked on were') +
          ' also changed and ' + (count === 1 ? 'is' : 'are') +
          ' marked below. Your unsaved wording is kept, and review marks on changed phrases were cleared. ' +
          'Check the marked phrases, then save again.' +
          gone,
      )
    else
      setNotice(
        'Another session saved changes to this edition. The latest wording is shown. ' +
          (remaining
            ? 'Your unsaved changes are kept. Save again to apply them.'
            : removed
              ? 'Nothing remains to save.'
              : 'It already includes your changes, so nothing remains to save.') +
          gone,
      )
  }
  function setReview(key, status) {
    setReviews((previous) => {
      const next = { ...previous }
      if (status) next[key] = status
      else delete next[key]
      return next
    })
  }
  function editTranslation(field, value) {
    setChanges((previous) => {
      const next = { ...previous }
      if (value === field.text) delete next[field.key]
      else next[field.key] = value
      return next
    })
    setReview(field.key, null)
    setNotice('')
  }
  async function save(e) {
    e.preventDefault()
    if (!dirty || busy || !item) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await api('saveTranslation', {
        id: frame, editionId,
        locale,
        group: item.group,
        itemId: item.id,
        revision: data.revision,
        reviews: Object.entries(reviews).map(([key, status]) => ({
          key,
          status,
        })),
        changes: Object.entries(changes).map(([key, text]) => ({ key, text })),
        // The phrases as shown. They are saved after other sessions' saves
        // unless one of these phrases was changed meanwhile.
        base: Object.fromEntries(
          item.fields
            .filter(
              (f) => Object.hasOwn(changes, f.key) || Object.hasOwn(reviews, f.key),
            )
            .map((f) => [
              f.key,
              { english: f.english, text: f.text, status: f.status },
            ]),
        ),
      })
      reset()
      setSelected(itemKey(item))
      setNotice('Translation saved to the draft.')
      setReload((v) => v + 1)
      await onSaved?.()
    } catch (e) {
      if (e?.stale) await keepWorkAfterConflict(e).catch(() => setError(e.message))
      else setError(e.message)
    } finally {
      setBusy(false)
    }
  }
  function bulkNote() {
    const phrases = (n) => n + ' reviewed ' + language.english + (n === 1 ? ' phrase is' : ' phrases are')
    const hidden = allReviewed - approvable.length
    if (!allReviewed) return `No ${language.english} phrases are waiting for approval.`
    if (!approvable.length)
      return `${phrases(allReviewed)} hidden by the filter or search. Show Reviewed or All phrases to approve them.`
    return (
      `${phrases(approvable.length)} shown and can be approved together.` +
      (hidden ? ` ${hidden} more ${hidden === 1 ? 'is' : 'are'} hidden by the filter or search.` : '') +
      (dirty ? ' Save or discard your changes first.' : '')
    )
  }
  function reviewNote() {
    const phrases = (n) => n + ' draft ' + language.english + (n === 1 ? ' phrase is' : ' phrases are')
    const hidden = allDrafts - reviewable.length
    if (!allDrafts) return `No ${language.english} phrases with wording are waiting for review.`
    if (!reviewable.length)
      return `${phrases(allDrafts)} hidden by the filter or search. Show Draft or All phrases to mark them reviewed.`
    return (
      `${phrases(reviewable.length)} shown and can be marked reviewed together.` +
      (hidden ? ` ${hidden} more ${hidden === 1 ? 'is' : 'are'} hidden by the filter or search.` : '') +
      (dirty ? ' Save or discard your changes first.' : '')
    )
  }
  async function reviewAll() {
    if (!reviewable.length || busy || dirty) return
    const count = reviewable.length
    const phrases = count === 1 ? 'phrase' : 'phrases'
    const confirmed = await ask(
      `Mark ${count} ${language.english} ${phrases} reviewed?`,
      `This marks the ${count} draft ${language.english} ${phrases} shown by the current filter and search as reviewed, ready for approval. Mark them only after checking their wording. Missing phrases and phrases whose English changed are left as they are.`,
      `Mark ${count} reviewed`,
    )
    if (!confirmed) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const result = await api('reviewTranslations', {
        id: frame,
        editionId,
        locale,
        revision: data.revision,
        phrases: reviewable,
      })
      reset()
      setNotice(
        `${result.reviewed} ${language.english} ${result.reviewed === 1 ? 'translation' : 'translations'} marked reviewed.`,
      )
      setReload((v) => v + 1)
      await onSaved?.()
    } catch (e) {
      if (!e?.stale) return setError(e.message)
      // Another session saved first. Show its wording and mark nothing.
      const latest = await api('translationList', { id: frame, locale, editionId }).catch(() => null)
      if (!latest || latest.revision === data.revision) return setError(e.message)
      setData(latest)
      setError(
        'Another session saved changes to this edition, so nothing was marked reviewed. ' +
          'The latest wording is shown. Check the draft phrases and mark them again.',
      )
    } finally {
      setBusy(false)
    }
  }
  async function approveAll() {
    if (!approvable.length || busy || dirty) return
    const count = approvable.length
    const phrases = count === 1 ? 'phrase' : 'phrases'
    const confirmed = await ask(
      `Approve ${count} ${language.english} ${phrases}?`,
      `This approves the ${count} reviewed ${language.english} ${phrases} shown by the current filter and search. Other phrases are left as they are.`,
      `Approve ${count}`,
    )
    if (!confirmed) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const result = await api('approveTranslations', {
        id: frame,
        editionId,
        locale,
        revision: data.revision,
        phrases: approvable,
      })
      reset()
      setNotice(
        `${result.approved} ${language.english} ${result.approved === 1 ? 'translation' : 'translations'} approved.`,
      )
      setReload((v) => v + 1)
      await onSaved?.()
    } catch (e) {
      if (!e?.stale) return setError(e.message)
      // Another session saved first. Show its wording and approve nothing.
      const latest = await api('translationList', { id: frame, locale, editionId }).catch(() => null)
      if (!latest || latest.revision === data.revision) return setError(e.message)
      setData(latest)
      setError(
        'Another session saved changes to this edition, so nothing was approved. ' +
          'The latest wording is shown. Check the reviewed phrases and approve again.',
      )
    } finally {
      setBusy(false)
    }
  }
  if (!language)
    return (
      <section className="fa-panel fa-stack">
        <h2>Translation</h2>
        <p>
          No translation languages are assigned to your account. Ask an
          administrator to assign your languages under Accounts.
        </p>
      </section>
    )
  const searchBox = (
    <label className="fa-field">
      Find an item
      <input
        type="search"
        value={search}
        disabled={busy || dirty}
        placeholder="Search wording, code or pillar"
        onChange={(e) => {
          reset()
          setSearch(e.target.value)
        }}
      />
    </label>
  )
  return (
    <section className="fa-panel fa-stack">
      <h2>Translation</h2>
      {!editable && (
        <p>
          {canApprove
            ? 'You can approve reviewed translations here.'
            : 'You have view-only access to regional wording.'}
        </p>
      )}
      <fieldset className="fa-unset fa-cols" disabled={busy || dirty}>
        <label className="fa-field">
          Translation language
          <select
            value={locale}
            onChange={(e) => {
              reset()
              setLocale(e.target.value)
            }}
          >
            {available.map((l) => (
              <option key={l.id} value={l.id}>
                {l.english} · {l.name}
              </option>
            ))}
          </select>
        </label>
        <label className="fa-field">
          Show phrases
          <select
            value={filter || 'all'}
            onChange={(e) => {
              reset()
              setFilter(e.target.value)
            }}
          >
            {Object.entries({
              attention: 'Needs attention',
              all: 'All phrases',
              missing: 'Missing translation',
              ...statuses,
            }).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </fieldset>
      {error && (
        <p className="fa-error" role="alert">
          {error}
        </p>
      )}
      {notice && <p role="status">{notice}</p>}
      {editable && data && (
        <div className="fa-note translation-bulk">
          <p>{reviewNote()}</p>
          <button
            type="button"
            className="fa-action accent"
            disabled={!reviewable.length || busy || dirty}
            onClick={reviewAll}
          >
            Mark all drafts reviewed{reviewable.length ? ' · ' + reviewable.length : ''}
          </button>
        </div>
      )}
      {canApprove && data && (
        <div className="fa-note translation-bulk">
          <p>{bulkNote()}</p>
          <button
            type="button"
            className="fa-action accent"
            disabled={!approvable.length || busy || dirty}
            onClick={approveAll}
          >
            Approve all reviewed{approvable.length ? ' · ' + approvable.length : ''}
          </button>
        </div>
      )}
      {!data && !error && frame && <p role="status">Loading wording…</p>}
      {error && !dirty && (
        <button
          className="fa-action"
          onClick={() => {
            setConflicts({})
            setReload((v) => v + 1)
          }}
        >
          Reload wording
        </button>
      )}
      <div className="translation-workspace">
        <TranslationQueue
          groups={[...buckets.values()].filter((g) => g.items.length)}
          item={item}
          filter={filter}
          searchBox={searchBox}
          locked={busy || dirty}
          choose={(entry) => {
            reset()
            setSelected(itemKey(entry))
            if (window.matchMedia('(max-width: 760px)').matches)
              requestAnimationFrame(() => editorHeading.current?.focus())
          }}
        />
        {data && !item && (
          <div className="fa-stack translation-empty">
            <h3>
              {filter === 'attention' && !term
                ? 'No missing or changed phrases'
                : 'No matching items'}
            </h3>
            {(term || filter !== 'all') && (
              <button
                type="button"
                className="fa-action"
                onClick={() => {
                  reset()
                  setSearch('')
                  setFilter('all')
                }}
              >
                Show all phrases
              </button>
            )}
          </div>
        )}
        {item && (
          <form onSubmit={save} className="fa-stack">
            <header>
              <small>
                {[sectionNames.get(item.section), groups[item.group]]
                  .filter(Boolean)
                  .join(' · ')}
              </small>
              <h3 ref={editorHeading} tabIndex={-1}>
                {item.name}
              </h3>
            </header>
            {visibleFields(item).map((f, index) => {
              const text = changes[f.key] ?? f.text
              const inputId = 'translation-input-' + index
              const status =
                reviews[f.key] ||
                (Object.hasOwn(changes, f.key) ? 'draft' : f.status)
              const context = [f.context, captions[f.prop]]
                .filter(Boolean)
                .join(' · ')
              return (
                <div key={f.key} className="translation-phrase">
                  <div className="translation-phrase-heading">
                    <h4>{context}</h4>
                    <span className="translation-phrase-status">
                      {!text.trim() && <PhraseStatus status="missing" />}
                      {(text.trim() || status !== 'draft') && (
                        <PhraseStatus status={status} />
                      )}
                    </span>
                  </div>
                  {conflicts[f.key] && (
                    <div className="translation-conflict" role="note">
                      <p>
                        Another session saved this phrase while you were
                        editing. Check your wording before saving.
                      </p>
                      <dl>
                        <div>
                          <dt>Saved {language.english} translation</dt>
                          <dd lang={locale} dir="auto">
                            {conflicts[f.key].text.trim() || 'No translation'}
                          </dd>
                        </div>
                        <div>
                          <dt>Saved status</dt>
                          <dd>
                            <PhraseStatus status={conflicts[f.key].status} />
                          </dd>
                        </div>
                      </dl>
                    </div>
                  )}
                  <div className="translation-source">
                    <small>English original</small>
                    <p lang="en">{f.english}</p>
                  </div>
                  {f.previousEnglish && (
                    <details className="translation-history">
                      <summary>Previous wording</summary>
                      <dl>
                        <div>
                          <dt>Previous English</dt>
                          <dd lang="en">{f.previousEnglish}</dd>
                        </div>
                        {f.previousText?.trim() && (
                          <div>
                            <dt>Previous {language.english} translation</dt>
                            <dd lang={locale} dir="auto">{f.previousText}</dd>
                          </div>
                        )}
                      </dl>
                    </details>
                  )}
                  <div className="fa-field translation-entry">
                    <div className="translation-entry-heading">
                      <label htmlFor={inputId}>{language.english} translation</label>
                      {editable && f.previousText?.trim() && (
                        <button
                          type="button"
                          className="translation-reuse"
                          aria-controls={inputId}
                          disabled={busy}
                          onClick={(event) => {
                            if (text !== f.previousText) editTranslation(f, f.previousText)
                            event.currentTarget.form.elements.namedItem(inputId)?.focus()
                          }}
                        >
                          Use previous translation
                        </button>
                      )}
                    </div>
                    <textarea
                      id={inputId}
                      lang={locale}
                      dir="auto"
                      readOnly={!editable}
                      disabled={busy}
                      value={text}
                      maxLength={6000}
                      onChange={(e) => editTranslation(f, e.target.value)}
                    />
                  </div>
                  {editable &&
                    (reviews[f.key] === 'reviewed' ||
                      !['reviewed', 'approved'].includes(f.status) ||
                      Object.hasOwn(changes, f.key)) && (
                      <label className="fa-tick">
                        <input
                          type="checkbox"
                          checked={reviews[f.key] === 'reviewed'}
                          disabled={busy || !(changes[f.key] ?? f.text).trim()}
                          onChange={(e) =>
                            setReview(
                              f.key,
                              e.target.checked ? 'reviewed' : null,
                            )
                          }
                        />
                        Mark reviewed
                      </label>
                    )}
                  {canApprove && f.status === 'reviewed' && text === f.text && (
                    <label className="fa-tick">
                      <input
                        type="checkbox"
                        disabled={busy}
                        checked={reviews[f.key] === 'approved'}
                        onChange={(e) =>
                          setReview(f.key, e.target.checked ? 'approved' : null)
                        }
                      />
                      Approve translation
                    </label>
                  )}
                </div>
              )
            })}
            {(editable || canApprove) && (
              <div className="fa-actions translation-save">
                {/* The result is also shown here, out of view of the notice above. */}
                {(error || notice) && (
                  <p className="translation-save-note" aria-hidden="true">
                    {error || notice}
                  </p>
                )}
                <button className="fa-action accent" disabled={!dirty || busy}>
                  {savingApprovals ? 'Save approval' : 'Save translation'}
                </button>
                {dirty && (
                  <button
                    className="fa-action"
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      reset()
                      setReload((v) => v + 1)
                    }}
                  >
                    Discard changes and reload
                  </button>
                )}
              </div>
            )}
          </form>
        )}
      </div>
    </section>
  )
}
