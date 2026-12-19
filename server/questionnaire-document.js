// The questionnaire of a framework version, read for a printable document with no
// responses: a version as stored (draft, published or archived), or a published
// version as one cycle shows it to a category. Nothing is written.
import { query, transaction } from './database.js'
import { readCatalog } from './catalog-store.js'
import { versionCatalog } from './store.js'
import { readChoiceLists } from './choice-lists.js'
import { choiceListPath } from '../src/data/choice-lists.js'
import { levelOf } from '../src/data/admin-levels.js'

function reject(status, message) {
  throw Object.assign(Error(message), { status })
}

const frameworkName = `COALESCE(f.portal_label,(SELECT e.content FROM translation_key k JOIN translation_entry e ON e.key_id=k.id
    WHERE k.code=c.label_key AND e.locale_code='en' ORDER BY e.release_id DESC LIMIT 1),c.code)`
const publishedOn = "DATE_FORMAT(v.published_at + INTERVAL 330 MINUTE,'%Y-%m-%d')"

const versionView = (v) => ({
  id: v.id,
  number: v.version_no,
  name: v.edition_name || '',
  status: v.status,
  revision: v.lock_version,
  publishedOn: v.publishedOn || null,
})

// The names of the Sai Connect activity lists, by the path a question reads them from.
async function listNames() {
  try {
    const { lists } = await readChoiceLists()
    return Object.fromEntries((lists || []).map((l) => [choiceListPath(l.code), l.name || l.code]))
  } catch {
    return {}
  }
}

async function versionDocument(master, versionId) {
  if (!Number.isSafeInteger(versionId) || versionId <= 0)
    reject(400, 'Choose a framework version.')
  return transaction(async (q) => {
    const [v] = await q(
      `SELECT v.*,f.code AS frameworkCode,${frameworkName} AS frameworkName,${publishedOn} AS publishedOn
       FROM framework_version v JOIN framework f ON f.id=v.framework_id JOIN category c ON c.id=f.category_id
       WHERE v.id=? AND f.code=? AND v.status IN ('DRAFT','PUBLISHED','ARCHIVED')`,
      [versionId, master],
    )
    if (!v) reject(404, 'Framework version was not found.')
    return {
      view: 'version',
      framework: { code: v.frameworkCode, name: v.frameworkName, level: levelOf(v.frameworkCode) },
      version: versionView(v),
      catalog: await readCatalog(q, v),
    }
  }, true)
}

async function cycleDocument(master, cycleCode, category) {
  if (typeof cycleCode !== 'string' || !cycleCode || typeof category !== 'string' || !category)
    reject(400, 'Choose a cycle and a category.')
  const [binding] = await query(
    `SELECT a.name AS cycleName,LOWER(a.status) AS cycleStatus,
       DATE_FORMAT(a.reference_start,'%Y-%m-%d') AS periodFrom,DATE_FORMAT(a.reference_end,'%Y-%m-%d') AS periodTo,
       c.code AS category,COALESCE((SELECT x.portal_label FROM framework x WHERE x.category_id=c.id ORDER BY x.id LIMIT 1),c.code) AS categoryName,
       f.code AS frameworkCode,v.*,${publishedOn} AS publishedOn,
       (SELECT ${frameworkName} FROM framework f JOIN category c ON c.id=f.category_id WHERE f.code=?) AS frameworkName
     FROM assessment_cycle a JOIN cycle_framework b ON b.cycle_id=a.AssessmentCycleID
     JOIN category c ON c.id=b.category_id JOIN framework f ON f.id=b.framework_id
     JOIN framework_version v ON v.id=b.version_id
     WHERE a.source_code=? AND c.code=? AND f.code=?`,
    [master, cycleCode, category, master],
  )
  if (!binding) reject(404, 'This cycle does not use the framework for that category.')
  const catalog = await versionCatalog(master, binding.version_no, cycleCode, category)
  if (!catalog) reject(404, 'Published framework version was not found.')
  return {
    view: 'cycle',
    framework: { code: master, name: binding.frameworkName, level: levelOf(master) },
    version: versionView(binding),
    cycle: {
      id: cycleCode,
      name: binding.cycleName,
      status: binding.cycleStatus,
      from: binding.periodFrom,
      to: binding.periodTo,
    },
    category: { code: binding.category, name: binding.categoryName },
    catalog,
  }
}

// `master` is the framework of the level being viewed; only its versions are read.
export async function questionnaireDocument(master, b) {
  const document = b.documentView === 'cycle'
    ? await cycleDocument(master, b.documentCycle, b.documentCategory)
    : await versionDocument(master, b.documentVersion)
  return { ...document, listNames: await listNames() }
}
