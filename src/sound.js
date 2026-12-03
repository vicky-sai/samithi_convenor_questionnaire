// A quiet, original pentatonic bell phrase over a tanpura-like fifth.
export async function startSound() {
  const Audio = window.AudioContext || window.webkitAudioContext
  if (!Audio) throw Error('Audio is unavailable in this browser.')
  const ctx = new Audio()
  try {
    await ctx.resume()
  } catch (e) {
    await ctx.close()
    throw e
  }
  const output = ctx.createGain()
  output.gain.value = 0.28
  output.connect(ctx.destination)
  const tone = (hz, time, duration, volume) => {
    const osc = ctx.createOscillator(),
      env = ctx.createGain()
    osc.frequency.value = hz
    env.gain.setValueAtTime(0.0001, time)
    env.gain.exponentialRampToValueAtTime(volume, time + 0.12)
    env.gain.exponentialRampToValueAtTime(0.0001, time + duration)
    osc.connect(env).connect(output)
    osc.start(time)
    osc.stop(time + duration + 0.02)
  }
  const phrase = () => {
    const start = ctx.currentTime + 0.05
    for (const [n, hz] of [130.81, 196, 130.81, 261.63].entries())
      tone(hz, start + n * 2, 3, 0.12)
    for (const [n, hz] of [392, 440, 523.25, 440, 392, 329.63].entries()) {
      tone(hz, start + n * 1.2, 1.9, 0.09)
      tone(hz * 2, start + n * 1.2, 1, 0.025)
    }
  }
  phrase()
  const timer = setInterval(phrase, 9000)
  return () => {
    clearInterval(timer)
    void ctx.close()
  }
}
