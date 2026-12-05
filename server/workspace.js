import { get, list, put, versionCatalog, publish, saveDrafts } from './store.js'
import { formView, formCatalog } from './presentation.js'
import { newForm, grants, publicNumbers } from './fixtures.js'
import { validId, validateCatalog } from './definitions.js'
import {
  bindSources,
  issue,
  materialize,
  progress,
  visible,
  matches,
} from '../src/framework.js'

export function reject(status, message) {
  throw Object.assign(new Error(message), { status })
}
const now = () => new Date().toISOString()
const conflict = () =>
  reject(
    409,
    'Another session saved a change. Refresh the latest version and try again.',
  )
const event = (actor, action, detail) => ({
  actor: actor.phone,
  action,
  detail,
  created_at: now(),
})
const permits = (p, right) => p.rights.includes(right)
function requireRight(p, right) {
  if (!permits(p, right))
    reject(403, 'This action needs ' + right + ' permission.')
}
async function write(kind, id, data, revision) {
  if (!(await put(kind, id, data, revision))) conflict()
}
function scoped(p, unit) {
  if (publicNumbers.has(p.phone) && !publicNumbers.has(unit.phone)) return false
  if (p.role === 'dp')
    return p.state === unit.state && p.district === unit.district
  if (p.role === 'state') return p.state === unit.state
  if (p.role === 'convenor')
    return p.phone === unit.phone || p.unitIds?.includes(unit.phone)
  return true
}
function summary(f) {
  return {
    ...f.unit,
    revision: f.revision,
    version: f.version,
    percent: f.percent,
    corrections: Object.keys(f.confirmations).filter(
      (k) => f.confirmations[k] === false,
    ),
    has_submitted: f.has_submitted,
    updated_at: f.updated_at,
    submitted_at: f.submitted_at,
  }
}
async function unitForm(unit) {
  let form = await get('form', unit.phone)
  const framework = await get('framework', form?.unit.category || unit.category)
  if (!framework?.published)
    reject(409, 'This unit needs a published framework.')
  if (!form) {
    const v = framework.published
    await put(
      'form',
      unit.phone,
      newForm(unit, v, bindSources(await versionCatalog(framework.id, v))),
      null,
    )
    form = await get('form', unit.phone)
  }
  return {
    form,
    catalog: bindSources(
      await versionCatalog(framework.id, form.version),
      form.source,
    ),
  }
}
function publicAccount(a) {
  const { audit, ...rest } = a
  return rest
}
async function reviewerState(p) {
  const result = { profile: publicAccount(p), rights: p.rights }
  const configure = permits(p, 'configure') || permits(p, 'publish')
  const audit = permits(p, 'audit')
  const frames = configure || audit ? await list('framework') : []
  if (configure)
    result.frameworks = await Promise.all(
      frames.map(async (f) => ({
        id: f.id,
        label: f.label,
        published: f.published,
        live: await versionCatalog(f.id, f.published),
        draft: f.draft,
        draftRevision: f.revision,
        versions: Array.from({ length: f.published }, (_, i) => i + 1),
      })),
    )
  const accounts =
    permits(p, 'users') || permits(p, 'dashboard') || audit
      ? (await list('account')).filter((a) => scoped(p, a))
      : []
  if (permits(p, 'users')) result.accounts = accounts.map(publicAccount)
  const forms =
    permits(p, 'reopen') || permits(p, 'dashboard') || audit
      ? (await list('form')).filter((f) => scoped(p, f.unit))
      : []
  if (permits(p, 'reopen')) result.submissions = forms.map(summary)
  if (permits(p, 'dashboard'))
    result.report = accounts
      .filter((a) => a.role === 'convenor')
      .map((a) => {
        const f = forms.find((f) => f.id === a.phone)
        return f
          ? summary(f)
          : {
              ...Object.fromEntries(
                [
                  'phone',
                  'state',
                  'district',
                  'samithi',
                  'name',
                  'category',
                ].map((k) => [k, a[k]]),
              ),
              revision: null,
              has_submitted: false,
            }
      })
  if (audit)
    result.audit = [...frames, ...forms, ...accounts]
      .flatMap((r) => r.audit || [])
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
  return result
}
async function manage(p, b) {
  const { action, id } = b
  if (action === 'saveDefinition' || action === 'deleteQuestion') {
    requireRight(p, 'configure')
    if (!validId(b.item?.id) || !['question', 'section'].includes(b.kind))
      reject(400, 'Choose a question or section.')
    const key = b.kind === 'question' ? 'questions' : 'sections'
    const all = await list('framework')
    const origin = all.find((f) => f.id === id)
    if (!origin) reject(404, 'Framework was not found.')
    if (action === 'deleteQuestion' && key !== 'questions')
      reject(400, 'Choose a question to delete.')
    if (
      action === 'saveDefinition' &&
      (!Array.isArray(b.categories) ||
        !b.categories.every((id) => all.some((f) => f.id === id)))
    )
      reject(400, 'Choose valid categories.')
    const changed = []
    for (const f of all) {
      if (action === 'deleteQuestion' && f.id !== id) continue
      const c = f.draft || (await versionCatalog(f.id, f.published))
      const prior = c[key].find((item) => item.id === b.item.id)
      const belongs = Boolean(prior && prior.categoryEnabled !== false)
      const wanted = b.categories?.includes(f.id)
      if (f.id !== id && wanted === belongs) continue
      if (f.revision !== b.revisions?.[f.id]) conflict()
      let draft
      if (action === 'deleteQuestion') {
        if (!prior) reject(404, 'Question was not found.')
        if (c.indicators.some((i) => i.questions.includes(prior.id)))
          reject(
            400,
            'Remove the indicator link before deleting ' + prior.id + '.',
          )
        const dependent = c.questions.find(
          (q) =>
            q.id !== prior.id &&
            [...(q.maxFields || []), q.maxField, ...(q.totalOf || [])].includes(
              prior.id,
            ),
        )
        if (dependent)
          reject(
            400,
            'Remove the reference from ' +
              dependent.id +
              ' before deleting ' +
              prior.id +
              '.',
          )
        draft = {
          ...c,
          questions: c.questions.filter((q) => q.id !== prior.id),
        }
        validateCatalog(draft, { ...c, questions: draft.questions })
      } else {
        if (f.id === id && b.isNew && prior)
          reject(409, 'A definition already has that ID.')
        if (f.id === id && !b.isNew && !prior)
          reject(404, 'Definition was not found.')
        const entry = {
          ...(f.id === id || !prior ? b.item : prior),
          categoryEnabled: wanted,
        }
        if (
          key === 'questions' &&
          !c.sections.some((s) => s.id === entry.section)
        )
          reject(400, 'Add the parent section to ' + f.label + ' first.')
        draft = {
          ...c,
          [key]: prior
            ? c[key].map((v) => (v.id === entry.id ? entry : v))
            : [...c[key], entry],
        }
        validateCatalog(draft, c)
      }
      f.draft = draft
      f.audit.push(event(p, action, f.id + ' · ' + b.item.id))
      changed.push(f)
    }
    await saveDrafts(changed)
    return { ok: true }
  }
  if (
    ['saveConfig', 'restoreConfig', 'publishConfig', 'cloneFramework'].includes(
      action,
    )
  ) {
    requireRight(p, action === 'publishConfig' ? 'publish' : 'configure')
    const f = await get('framework', id)
    if (!f) reject(404, 'Framework was not found.')
    if (action === 'cloneFramework') {
      if (!validId(b.newId) || typeof b.label !== 'string' || !b.label.trim())
        reject(400, 'Choose a valid category ID and name.')
      await write(
        'framework',
        b.newId,
        {
          label: b.label,
          published: 0,
          draft: f.draft || (await versionCatalog(f.id, f.published)),
          audit: [event(p, action, 'Cloned ' + id + ' into ' + b.newId)],
        },
        null,
      )
      return { ok: true }
    }
    if (f.revision !== b.revision) conflict()
    if (action === 'saveConfig') {
      validateCatalog(
        b.catalog,
        f.draft || (await versionCatalog(f.id, f.published)),
      )
      f.draft = b.catalog
    } else if (action === 'restoreConfig') {
      const restored =
        Number.isSafeInteger(b.version) &&
        (await versionCatalog(f.id, b.version))
      if (!restored) reject(400, 'Select a published version.')
      f.draft = restored
    } else {
      if (!f.draft) reject(400, 'Save a draft before publishing.')
      validateCatalog(f.draft, null, true)
      const approved = f.draft
      f.published++
      f.draft = null
      f.audit.push(event(p, action, id + ' · version ' + f.published))
      if (!(await publish(f, approved))) conflict()
      return { ok: true }
    }
    f.audit.push(
      event(
        p,
        action,
        id +
          ' · ' +
          (action === 'restoreConfig'
            ? 'version ' + b.version
            : 'revision ' + (f.revision + 1)),
      ),
    )
    await write('framework', id, f, f.revision)
    return { ok: true }
  }
  if (action === 'saveAccount') {
    requireRight(p, 'users')
    const a = b.account || {}
    if (
      !/^\d{10}$/.test(a.phone) ||
      typeof a.name !== 'string' ||
      !a.name.trim() ||
      !Object.hasOwn(grants, a.role) ||
      !Array.isArray(a.rights)
    )
      reject(400, 'Check the account details.')
    if (a.phone === p.phone || publicNumbers.has(a.phone))
      reject(
        403,
        'Built-in demonstration accounts and your own administrator account are protected.',
      )
    const old = await get('account', a.phone)
    if (old && old.revision !== a.revision) conflict()
    const rights = a.rights
    const allowed = ['dp', 'state', 'national'].includes(a.role)
      ? ['dashboard', 'export', 'responses']
      : grants[a.role]
    if (rights.some((r) => !allowed.includes(r)))
      reject(400, 'Choose permissions available to this role.')
    if (
      (!a.state && ['dp', 'state', 'convenor'].includes(a.role)) ||
      (!a.district && ['dp', 'convenor'].includes(a.role))
    )
      reject(400, 'Enter the jurisdiction for this account.')
    if (
      a.role === 'convenor' &&
      (!a.samithi || !(await get('framework', a.category))?.published)
    )
      reject(400, 'Assign a unit and a published category.')
    const existing = await get('form', a.phone)
    if (
      existing &&
      ['category', 'state', 'district', 'samithi', 'role'].some(
        (k) => old[k] !== a[k],
      )
    )
      reject(400, 'An existing form is bound to this unit and jurisdiction.')
    const unitIds = Array.isArray(a.unitIds) ? [...new Set(a.unitIds)] : []
    for (const id of unitIds)
      if ((await get('account', id))?.role !== 'convenor')
        reject(400, 'Select a registered unit convenor.')
    const account = Object.fromEntries(
      ['phone', 'name', 'role', 'state', 'district', 'samithi', 'category'].map(
        (k) => [k, String(a[k] || '').slice(0, 180)],
      ),
    )
    Object.assign(account, {
      rights,
      unitIds,
      active: a.active !== false,
      audit: [
        ...(old?.audit || []),
        event(p, action, a.phone + ' · ' + a.role),
      ],
    })
    await write('account', a.phone, account, old?.revision)
    return { ok: true }
  }
  if (action === 'reopenForm') {
    requireRight(p, 'reopen')
    const f = await get('form', b.phone)
    if (!f || !scoped(p, f.unit)) reject(404, 'Submission was not found.')
    if (f.revision !== b.revision) conflict()
    if (
      !f.has_submitted ||
      typeof b.reason !== 'string' ||
      !b.reason.trim() ||
      b.reason.length > 2000
    )
      reject(400, 'Choose a submitted form and enter the reason for reopening.')
    f.history.push({
      revision: f.revision,
      submitted_at: f.submitted_at,
      version: f.version,
      answers: f.answers,
      source: f.source,
      confirmations: f.confirmations,
      edits: f.edits,
    })
    f.audit.push(event(p, 'Reopened ' + f.unit.samithi, b.reason))
    f.has_submitted = false
    f.submitted_at = null
    f.updated_at = now()
    await write('form', f.id, f, f.revision)
    return { ok: true }
  }
  if (action === 'exportReport') {
    requireRight(p, 'export')
    return {
      records: (await list('form'))
        .filter((f) => scoped(p, f.unit))
        .map(summary),
    }
  }
  if (action === 'viewResponse') {
    requireRight(p, 'responses')
    const f = await get('form', b.phone)
    if (!f || !scoped(p, f.unit)) reject(404, 'Response was not found.')
    const historical =
      b.versionRevision != null
        ? f.history.find((h) => h.revision === b.versionRevision)
        : f
    if (!historical) reject(404, 'Revision was not found.')
    const frame = await get('framework', f.unit.category)
    const catalog = bindSources(
      await versionCatalog(frame.id, historical.version),
      historical.source,
    )
    return {
      record: formView({ ...historical, unit: f.unit }, catalog),
      catalog: formCatalog(catalog),
      history: f.history.map((h) => ({
        revision: h.revision,
        submitted_at: h.submitted_at,
      })),
    }
  }
  reject(403, 'This action is unavailable for your role.')
}
export async function workspace(p, b) {
  if (p.role !== 'convenor')
    return b.action === 'state' ? reviewerState(p) : manage(p, b)
  const unit = b.unit && b.unit !== p.phone ? await get('account', b.unit) : p
  if (!unit || !scoped(p, unit) || unit.role !== 'convenor' || !unit.active)
    reject(403, 'This unit is outside your access.')
  const { form: f, catalog } = await unitForm(unit)
  if (b.action === 'state') {
    const units = [{ phone: p.phone, samithi: p.samithi }]
    for (const id of p.unitIds || []) {
      const u = await get('account', id)
      if (u?.active && scoped(p, u))
        units.push({ phone: id, samithi: u.samithi })
    }
    return {
      profile: { ...publicAccount(p), ...f.unit, role: 'convenor' },
      assessment: formView(f, catalog),
      catalog: formCatalog(catalog),
      units,
      rights: p.rights,
    }
  }
  if (f.has_submitted && b.action === 'submit')
    return { assessment: formView(f, catalog) }
  if (f.has_submitted) reject(409, 'This form has been submitted.')
  if (b.revision !== f.revision) conflict()
  if (b.action === 'confirm') {
    if (
      !['state', 'district', 'samithi'].includes(b.field) ||
      typeof b.value !== 'boolean'
    )
      reject(400, 'Select a listed detail and confirm Yes or No.')
    f.confirmations[b.field] = b.value
  } else {
    if (
      !['state', 'district', 'samithi'].every(
        (k) => typeof f.confirmations[k] === 'boolean',
      )
    )
      reject(400, 'Verify all three unit details first.')
    if (b.action === 'answer') {
      const q = visible(catalog, f.answers, f.source).find((q) => q.id === b.id)
      if (!q) reject(400, 'This question is unavailable.')
      const value = materialize(q, b.value, f.source)
      const problem = issue(q, value, f.source, f.answers, false)
      if (problem) reject(400, problem)
      f.answers[q.id] = value ?? null
      // Dependencies follow configured display order. Recompute after each parent changes.
      for (const section of catalog.sections)
        for (const item of catalog.questions.filter(
          (q) => q.section === section.id,
        )) {
          if (
            section.active === false ||
            item.active === false ||
            item.sourceMode === 'backend' ||
            !matches(item.when, f.answers, f.source)
          ) {
            delete f.answers[item.id]
            delete f.edits[item.id]
          } else if (!Object.hasOwn(f.answers, item.id)) {
            const initial = materialize(item, undefined, f.source)
            if (initial != null) f.answers[item.id] = initial
          }
        }
      f.percent = progress(catalog, f.answers, f.source).percent
      f.cursor = q.id
      f.edits[q.id] = { actor: p.phone, at: now() }
    } else if (b.action === 'submit') {
      const check = progress(catalog, f.answers, f.source)
      if (check.done.length !== check.items.length)
        reject(400, 'Complete the applicable questions before submitting.')
      f.has_submitted = true
      f.submitted_at = now()
      f.audit.push(event(p, 'Submitted', f.unit.samithi + ' · v' + f.version))
    } else reject(400, 'Unknown action.')
  }
  f.updated_at = now()
  await write('form', f.id, f, f.revision)
  f.revision++
  return { assessment: formView(f, catalog) }
}
