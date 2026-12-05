import { useEffect, useRef, useState } from 'react'
import trackUrl from './Madurapuri_Nilaye_Meenakshi_Instrumental.mp3'

const fadeSeconds = 1.5
const volume = 0.63
const preference = 'samithi-sound'

function initialPreference() {
  try {
    return localStorage.getItem(preference) !== 'off'
  } catch {
    return true
  }
}

export function useBackgroundMusic(onError) {
  const [enabled, setEnabled] = useState(initialPreference)
  const toggle = useRef(null)

  useEffect(() => {
    const track = new Audio()
    track.preload = 'none'
    track.loop = true
    let wanted = initialPreference()
    let context, gain, pauseTimer

    function updateVolume() {
      if (!gain || !wanted) return
      const remaining = Number.isFinite(track.duration)
        ? track.duration - track.currentTime
        : fadeSeconds
      const edge = Math.max(
        0,
        Math.min(1, track.currentTime / fadeSeconds, remaining / fadeSeconds),
      )
      gain.gain.setTargetAtTime(
        volume * edge,
        context.currentTime,
        fadeSeconds / 5,
      )
    }

    function listenForGesture(listen) {
      const method = listen ? 'addEventListener' : 'removeEventListener'
      document[method]('click', play)
      document[method]('keydown', play)
    }

    async function play() {
      if (!wanted) return
      clearTimeout(pauseTimer)
      try {
        if (!context) {
          const AudioContext = window.AudioContext || window.webkitAudioContext
          context = new AudioContext()
          gain = context.createGain()
          gain.gain.value = 0
          context
            .createMediaElementSource(track)
            .connect(gain)
            .connect(context.destination)
          track.src = trackUrl
        }
        // Call both inside the gesture so mobile browsers can unlock playback.
        await Promise.all([context.resume(), track.play()])
        if (wanted) {
          listenForGesture(false)
          updateVolume()
        }
      } catch (error) {
        if (!wanted || error.name === 'AbortError') return
        if (error.name === 'NotAllowedError') return
        wanted = false
        setEnabled(false)
        listenForGesture(false)
        track.pause()
        onError('The background music could not play. Use Sound to try again.')
      }
    }

    function start() {
      listenForGesture(true)
      void play()
    }

    toggle.current = () => {
      wanted = !wanted
      setEnabled(wanted)
      try {
        localStorage.setItem(preference, wanted ? 'on' : 'off')
      } catch {}
      if (wanted) start()
      else {
        listenForGesture(false)
        if (gain)
          gain.gain.setTargetAtTime(0, context.currentTime, fadeSeconds / 5)
        pauseTimer = setTimeout(() => track.pause(), fadeSeconds * 1000)
      }
    }

    track.ontimeupdate = updateVolume
    if (wanted) start()
    return () => {
      wanted = false
      toggle.current = null
      clearTimeout(pauseTimer)
      listenForGesture(false)
      track.ontimeupdate = null
      track.pause()
      track.removeAttribute('src')
      track.load()
      if (context) void context.close()
    }
  }, [onError])

  return [enabled, () => toggle.current?.()]
}
