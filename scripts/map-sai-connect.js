import { isDeepStrictEqual } from 'node:util'
import { masterFrameworkId } from '../src/data/cycle-questionnaire.js'
import { close } from '../server/database.js'
import { validateCatalog } from '../server/definitions.js'
import { syncProfileCatalog } from '../server/sai-connect-catalog.js'
import { get, saveDrafts, versionCatalog } from '../server/store.js'

// Stage the profile contract through the normal revision-checked draft workflow.
try {
  const frame = await get('framework', masterFrameworkId)
  if (!frame)
    throw Error('Set up the master framework before importing its data points.')
  const catalog =
    frame.draft || (await versionCatalog(frame.id, frame.published))
  const { draft, removed } = syncProfileCatalog(catalog)
  if (isDeepStrictEqual(draft, catalog)) {
    console.log('The master draft already contains the profile mappings.')
  } else {
    const removedIds = new Set(removed.map((p) => p.id))
    validateCatalog(draft, {
      ...catalog,
      dataPoints: catalog.dataPoints.filter((p) => !removedIds.has(p.id)),
    })
    const audit = [
      {
        action: 'Mapped Sai Connect data points',
        detail:
          'Profile schema 1.0 · ' + draft.dataPoints.length + ' data points',
        created_at: new Date().toISOString(),
        actor: 'System',
      },
    ]
    await saveDrafts([{ ...frame, draft, audit }])
    console.log(
      'Master draft updated.',
      draft.dataPoints.length,
      'profile data points retained.',
      removed.length,
      'removed.',
    )
  }
} finally {
  await close()
}
