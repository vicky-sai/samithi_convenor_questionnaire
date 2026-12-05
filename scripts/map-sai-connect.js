import { isDeepStrictEqual } from 'node:util'
import { masterFrameworkId } from '../src/data/cycle-questionnaire.js'
import { close } from '../server/database.js'
import { validateCatalog } from '../server/definitions.js'
import { mapProfilePoints } from '../server/sai-connect-catalog.js'
import { get, saveDrafts, versionCatalog } from '../server/store.js'

// Stage the profile contract through the normal revision-checked draft workflow.
try {
  const frame = await get('framework', masterFrameworkId)
  if (!frame)
    throw Error('Set up the master framework before importing its data points.')
  const catalog =
    frame.draft || (await versionCatalog(frame.id, frame.published))
  const dataPoints = mapProfilePoints(catalog.dataPoints)
  if (isDeepStrictEqual(dataPoints, catalog.dataPoints)) {
    console.log('The master draft already contains the profile mappings.')
  } else {
    const draft = { ...catalog, dataPoints }
    validateCatalog(draft, catalog)
    const audit = [
      {
        action: 'Mapped Sai Connect data points',
        detail: 'Profile schema 1.0',
        created_at: new Date().toISOString(),
        actor: 'System',
      },
    ]
    await saveDrafts([{ ...frame, draft, audit }])
    console.log(
      'Master draft updated. Added',
      dataPoints.length - catalog.dataPoints.length,
      'data points.',
    )
  }
} finally {
  await close()
}
