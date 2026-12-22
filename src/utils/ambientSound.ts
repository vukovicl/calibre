export interface AmbientSoundController {
  setEnabled: (enabled: boolean) => Promise<void>
  isEnabled: () => boolean
  dispose: () => void
}

/**
 * Lightweight procedural horological soundscape (warm low harmonic drone +
 * subtle 2.5 Hz mechanical escapement micro-tick) using Web Audio API.
 */
export function createAmbientSound(): AmbientSoundController {
  let ctx: AudioContext | null = null
  let masterGain: GainNode | null = null
  let droneOscA: OscillatorNode | null = null
  let droneOscB: OscillatorNode | null = null
  let tickTimer: number | null = null
  let noiseBuffer: AudioBuffer | null = null
  let enabled = false
  let disposed = false

  const ensureContext = (): AudioContext => {
    if (ctx) return ctx

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
    ctx = new AudioCtx()

    masterGain = ctx.createGain()
    masterGain.gain.setValueAtTime(0.0001, ctx.currentTime)
    masterGain.connect(ctx.destination)

    const droneFilter = ctx.createBiquadFilter()
    droneFilter.type = 'lowpass'
    droneFilter.frequency.setValueAtTime(180, ctx.currentTime)
    droneFilter.Q.setValueAtTime(0.7, ctx.currentTime)

    const droneGain = ctx.createGain()
    droneGain.gain.setValueAtTime(0.025, ctx.currentTime)

    droneOscA = ctx.createOscillator()
    droneOscA.type = 'sine'
    droneOscA.frequency.setValueAtTime(55, ctx.currentTime)

    droneOscB = ctx.createOscillator()
    droneOscB.type = 'triangle'
    droneOscB.frequency.setValueAtTime(110, ctx.currentTime)

    droneOscA.connect(droneFilter)
    droneOscB.connect(droneFilter)
    droneFilter.connect(droneGain)
    droneGain.connect(masterGain)

    droneOscA.start()
    droneOscB.start()

    // Pre-generate a short white noise burst for mechanical escapement ticks
    const length = Math.floor(ctx.sampleRate * 0.028)
    noiseBuffer = ctx.createBuffer(1, length, ctx.sampleRate)
    const data = noiseBuffer.getChannelData(0)
    for (let i = 0; i < length; i++) {
      const env = Math.exp((-i / length) * 14)
      data[i] = (Math.random() * 2 - 1) * env
    }

    return ctx
  }

  let tickAlternate = false
  const scheduleTick = () => {
    if (!enabled || disposed || !ctx || !masterGain || !noiseBuffer) return
    const now = ctx.currentTime

    const source = ctx.createBufferSource()
    source.buffer = noiseBuffer

    const filter = ctx.createBiquadFilter()
    filter.type = 'bandpass'
    filter.frequency.setValueAtTime(tickAlternate ? 2950 : 2680, now)
    filter.Q.setValueAtTime(4.2, now)

    const gain = ctx.createGain()
    gain.gain.setValueAtTime(tickAlternate ? 0.018 : 0.014, now)
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.026)

    source.connect(filter)
    filter.connect(gain)
    gain.connect(masterGain)
    source.start(now)
    source.stop(now + 0.03)
    tickAlternate = !tickAlternate
  }

  const startTicks = () => {
    if (tickTimer !== null) return
    scheduleTick()
    tickTimer = window.setInterval(scheduleTick, 400) // 2.5 Hz (18,000 vph half-beat cadence)
  }

  const stopTicks = () => {
    if (tickTimer !== null) {
      window.clearInterval(tickTimer)
      tickTimer = null
    }
  }

  return {
    async setEnabled(next: boolean): Promise<void> {
      if (disposed) return
      enabled = next

      if (next) {
        const audioCtx = ensureContext()
        if (audioCtx.state === 'suspended') {
          await audioCtx.resume()
        }
        if (masterGain && ctx) {
          masterGain.gain.cancelScheduledValues(ctx.currentTime)
          masterGain.gain.setTargetAtTime(1.0, ctx.currentTime, 0.25)
        }
        startTicks()
      } else {
        stopTicks()
        if (masterGain && ctx) {
          masterGain.gain.cancelScheduledValues(ctx.currentTime)
          masterGain.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.14)
        }
      }
    },

    isEnabled: () => enabled,

    dispose(): void {
      disposed = true
      enabled = false
      stopTicks()
      try {
        droneOscA?.stop()
        droneOscB?.stop()
      } catch {
        // Ignore already stopped oscillators
      }
      if (ctx) {
        void ctx.close()
        ctx = null
      }
      masterGain = null
      droneOscA = null
      droneOscB = null
      noiseBuffer = null
    },
  }
}
