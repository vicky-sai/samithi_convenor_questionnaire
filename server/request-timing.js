import { AsyncLocalStorage } from 'node:async_hooks'

const timings = new AsyncLocalStorage()

export async function withRequestTiming(work, res) {
  const stages = []
  const start = performance.now()
  try {
    return await timings.run(stages, work)
  } finally {
    stages.unshift('app;dur=' + (performance.now() - start).toFixed(1))
    res.setHeader('Server-Timing', stages.join(', '))
  }
}

export async function timeStage(name, work) {
  const stages = timings.getStore()
  if (!stages) return work()
  const start = performance.now()
  try {
    return await work()
  } finally {
    stages.push(name + ';dur=' + (performance.now() - start).toFixed(1))
  }
}
