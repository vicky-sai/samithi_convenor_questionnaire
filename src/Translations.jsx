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
import { languages } from './data/catalog.js'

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
  beta = false,
  assignedLanguages,
  frame,
  editable = false,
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
  const editorHeading = useRef(null)
  const [selected, setSelected] = useState('')
  const [search, setSearch] = useState('')
  const [data, setData] = useState(null)
  const [changes, setChanges] = useState({})
  const [reviews, setReviews] = useState({})
  const [filter, setFilter] = useState(beta ? '' : 'all')
  const [reload, setReload] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  useEffect(() => {
    let current = true
    setData(null)
    setError('')
    if (frame && locale)
      api('translationList', { id: frame, locale }).then(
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
  }, [frame, locale, reload])
  const matches = (f) =>
    filter === 'all' ||
    (filter === 'attention' && (!f.text.trim() || f.status === 'changed')) ||
    (filter === 'missing' ? !f.text.trim() : f.status === filter)
  const term = search.trim().toLowerCase()
  const sectionNames = new Map(data?.sections?.map((s) => [s.id, s.name]))
  function visibleFields(entry) {
    const fields = entry.fields.filter(matches)
    const title = [
      entry.name,
      entry.code || entry.id,
      beta && sectionNames.get(entry.section),
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase()
    if (title.includes(term)) return fields
    if (!beta) return []
    return fields.filter((f) =>
      [f.english, f.text, f.context, captions[f.prop]].some((value) =>
        value?.toLowerCase().includes(term),
      ),
    )
  }
  const items = (data?.items || []).filter((i) => visibleFields(i).length)
  const item = items.find((i) => itemKey(i) === selected) || items[0]
  const buckets = new Map()
  if (beta) {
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
  }
  const dirty =
    Object.keys(changes).length > 0 || Object.keys(reviews).length > 0
  const savingApprovals = canApprove && Object.keys(changes).length === 0 &&
    Object.values(reviews).every((status) => status === 'approved') &&
    (dirty || !editable)
  const reset = () => {
    setChanges({})
    setReviews({})
    setError('')
    setNotice('')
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
        id: frame,
        locale,
        group: item.group,
        itemId: item.id,
        revision: data.revision,
        reviews: Object.entries(reviews).map(([key, status]) => ({
          key,
          status,
        })),
        changes: Object.entries(changes).map(([key, text]) => ({ key, text })),
      })
      reset()
      setSelected(itemKey(item))
      setNotice('Translation saved to the draft.')
      setReload((v) => v + 1)
      await onSaved?.()
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }
  if (!language)
    return (
      <section className="fa-panel fa-stack">
        <h2>{beta ? 'Translation Beta' : 'Translations'}</h2>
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
        placeholder={beta ? 'Search wording, code or pillar' : undefined}
        onChange={(e) => {
          reset()
          setSearch(e.target.value)
        }}
      />
    </label>
  )
  return (
    <section className="fa-panel fa-stack">
      <h2>{beta ? 'Translation Beta' : 'Translations'}</h2>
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
        {!beta && searchBox}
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
              ...(beta && { attention: 'Needs attention' }),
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
        {!beta && items.length > 0 && (
          <label className="fa-field">
            Item to translate
            <select
              value={itemKey(item)}
              onChange={(e) => {
                reset()
                setSelected(e.target.value)
              }}
            >
              {Object.entries(groups).map(([g, label]) => (
                <optgroup key={g} label={label}>
                  {items
                    .filter((i) => i.group === g)
                    .map((i) => (
                      <option key={i.id} value={itemKey(i)}>
                        {i.name}
                      </option>
                    ))}
                </optgroup>
              ))}
            </select>
          </label>
        )}
      </fieldset>
      {error && (
        <p className="fa-error" role="alert">
          {error}
        </p>
      )}
      {notice && <p role="status">{notice}</p>}
      {!data && !error && frame && <p role="status">Loading wording…</p>}
      {!beta && (!frame || (data && !item)) && <p>No matching items.</p>}
      {error && !dirty && (
        <button className="fa-action" onClick={() => setReload((v) => v + 1)}>
          Reload wording
        </button>
      )}
      <div className={beta ? 'translation-workspace' : undefined}>
        {beta && (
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
        )}
        {beta && data && !item && (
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
              {beta && (
                <small>
                  {[sectionNames.get(item.section), groups[item.group]]
                    .filter(Boolean)
                    .join(' · ')}
                </small>
              )}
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
                <div
                  key={f.key}
                  className={beta ? 'translation-phrase' : 'fa-child'}
                >
                  {beta ? (
                    <>
                      <div className="translation-phrase-heading">
                        <h4>{context}</h4>
                        <span className="translation-phrase-status">
                          {!text.trim() && <PhraseStatus status="missing" />}
                          {(text.trim() || status !== 'draft') && (
                            <PhraseStatus status={status} />
                          )}
                        </span>
                      </div>
                      <div className="translation-source">
                        <small>English original</small>
                        <p lang="en">{f.english}</p>
                      </div>
                    </>
                  ) : (
                    <>
                      <small>{context}</small>
                      <p lang="en">{f.english}</p>
                    </>
                  )}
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
                  {!beta && (
                    <p>
                      Review status · <strong>{statuses[status]}</strong>
                    </p>
                  )}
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
              <div
                className={beta ? 'fa-actions translation-save' : 'fa-actions'}
              >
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
