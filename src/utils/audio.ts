import { experienceState, getPhaseIndex } from './experienceState'

export interface CalibreAudioEngine {
  getIsPlaying: () => boolean
  toggle: () => void
  subscribe: (listener: (isPlaying: boolean) => void) => () => void
  initAutoUnlock: () => void
  playClick: () => void
  playMorphWhoosh: () => void
  updateParticleSweep: (swipePower: number) => void
  updateHeroSparkShimmer: (power: number) => void
  updateCrystalSmoke: (speed: number) => void
  updatePortalScroll: (scrollIntensity: number, visibility: number) => void
  updateScrollGears: (scrollDelta: number, velocity: number, portalAudioGate: number) => void
  destroy: () => void
}

type WindowWithCalibreAudio = Window & {
  __CALIBRE_AUDIO__?: CalibreAudioEngine
  webkitAudioContext?: typeof AudioContext
}

const UNLOCK_EVENTS: readonly (keyof WindowEventMap)[] = [
  'pointerdown',
  'mousedown',
  'touchstart',
  'click',
  'keydown',
]

const GEAR_ACCUM_THRESHOLD = 0.0038
const GEAR_MIN_INTERVAL_MS = 28

/**
 * Deterministic, HMR- & StrictMode-safe Web Audio API singleton:
 * - Single AudioContext stored on window.__CALIBRE_AUDIO__
 * - Single UI source of truth: `isPlaying` (starts false until audio actually runs)
 * - Strictly 1-click toggle() between startAndResume() and stopAndSuspend()
 */
function createCalibreAudioEngine(): CalibreAudioEngine {
  let ctx: AudioContext | null = null
  let masterGain: GainNode | null = null
  let droneOscA: OscillatorNode | null = null
  let droneOscB: OscillatorNode | null = null
  let tickTimer: number | null = null
  let muteSuspendTimer: number | null = null
  let tickNoiseBuffer: AudioBuffer | null = null
  let loopNoiseBuffer: AudioBuffer | null = null

  // Continuous zero-click dynamic channels
  let particleSource: AudioBufferSourceNode | null = null
  let particleFilter: BiquadFilterNode | null = null
  let particleGain: GainNode | null = null
  let lastShimmerTime = 0

  let smokeSource: AudioBufferSourceNode | null = null
  let smokeFilter: BiquadFilterNode | null = null
  let smokeGain: GainNode | null = null

  let portalSource: AudioBufferSourceNode | null = null
  let portalFilter: BiquadFilterNode | null = null
  let portalGain: GainNode | null = null

  // Scroll gear whir & deep portal resonance channels
  let gearWhirSource: AudioBufferSourceNode | null = null
  let gearWhirFilter: BiquadFilterNode | null = null
  let gearWhirGain: GainNode | null = null
  let gearResSource: AudioBufferSourceNode | null = null
  let gearResFilter: BiquadFilterNode | null = null
  let gearResGain: GainNode | null = null

  let gearAccum = 0
  let lastGearToothMs = 0

  // Two internal flags + single UI truth (`isPlaying`)
  let userMuted = false
  let isPlaying = false
  let isGraphBuilt = false
  let resuming = false
  let destroyed = false
  let unlockListenersAttached = false
  const listeners = new Set<(playing: boolean) => void>()

  const notify = () => {
    for (const listener of listeners) {
      listener(isPlaying)
    }
  }

  const setPlaying = (next: boolean) => {
    if (isPlaying === next) return
    isPlaying = next
    notify()
  }

  const clearMuteSuspendTimer = () => {
    if (muteSuspendTimer !== null) {
      window.clearTimeout(muteSuspendTimer)
      muteSuspendTimer = null
    }
  }

  const stopTicks = () => {
    if (tickTimer !== null) {
      window.clearInterval(tickTimer)
      tickTimer = null
    }
  }

  const detachUnlockListeners = () => {
    if (!unlockListenersAttached || typeof window === 'undefined') return
    unlockListenersAttached = false
    for (const eventName of UNLOCK_EVENTS) {
      window.removeEventListener(eventName, handleUnlockGesture, true)
    }
  }

  const isInsideSoundToggle = (target: EventTarget | null): boolean => {
    if (!(target instanceof Element)) return false
    return Boolean(target.closest('[data-sound-toggle="true"]'))
  }

  const silenceDynamicChannels = () => {
    if (!ctx || ctx.state === 'closed') return
    const now = ctx.currentTime
    particleGain?.gain.setTargetAtTime(0, now, 0.03)
    smokeGain?.gain.setTargetAtTime(0, now, 0.04)
    portalGain?.gain.setTargetAtTime(0, now, 0.04)
    gearWhirGain?.gain.setTargetAtTime(0, now, 0.04)
    gearResGain?.gain.setTargetAtTime(0, now, 0.05)
  }

  let tickAlternate = false
  const scheduleTick = () => {
    if (!isPlaying || userMuted || destroyed || !ctx || !masterGain || !tickNoiseBuffer) return
    if (ctx.state !== 'running') return

    // Play mechanical tick-tock subtly only inside Scene 2 (Crystal) and Scene 4 (Anatomy)
    const phase = getPhaseIndex(experienceState.scrollProgress)
    if (phase !== 1 && phase !== 3) return

    const now = ctx.currentTime
    const source = ctx.createBufferSource()
    source.buffer = tickNoiseBuffer

    const hp = ctx.createBiquadFilter()
    hp.type = 'highpass'
    hp.frequency.setValueAtTime(tickAlternate ? 3400 : 3000, now)
    hp.Q.setValueAtTime(1.8, now)

    const peak = ctx.createBiquadFilter()
    peak.type = 'peaking'
    peak.frequency.setValueAtTime(tickAlternate ? 4100 : 3750, now)
    peak.gain.setValueAtTime(5, now)

    const gain = ctx.createGain()
    const level = phase === 3 ? (tickAlternate ? 0.02 : 0.015) : tickAlternate ? 0.016 : 0.012
    gain.gain.setValueAtTime(level, now)
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.022)

    source.connect(hp)
    hp.connect(peak)
    peak.connect(gain)
    gain.connect(masterGain)
    source.start(now)
    source.stop(now + 0.028)
    tickAlternate = !tickAlternate
  }

  const startTicks = () => {
    if (tickTimer !== null || destroyed) return
    scheduleTick()
    tickTimer = window.setInterval(scheduleTick, 250) // 4 Hz mechanical tick-tock cadence
  }

  const rampMasterUp = () => {
    if (!ctx || !masterGain || userMuted || destroyed || ctx.state !== 'running') return
    clearMuteSuspendTimer()
    const now = ctx.currentTime
    masterGain.gain.cancelScheduledValues(now)
    masterGain.gain.setTargetAtTime(1.0, now, 0.12)
    startTicks()
  }

  const stopAndSuspend = () => {
    setPlaying(false)
    resuming = false
    stopTicks()
    silenceDynamicChannels()
    clearMuteSuspendTimer()
    if (!ctx || ctx.state === 'closed') return

    if (masterGain) {
      masterGain.gain.cancelScheduledValues(ctx.currentTime)
      masterGain.gain.setTargetAtTime(0, ctx.currentTime, 0.025)
    }

    // Hardware-level suspend for guaranteed silence after fade-out
    muteSuspendTimer = window.setTimeout(() => {
      muteSuspendTimer = null
      if (userMuted && !destroyed && ctx && ctx.state === 'running') {
        void ctx.suspend().catch(() => {
          // Ignore suspend failure if context already closing
        })
      }
    }, 100)
  }

  const handleStateChange = () => {
    if (!ctx || destroyed) return

    if (ctx.state === 'running') {
      resuming = false
      if (userMuted) {
        stopAndSuspend()
        return
      }
      detachUnlockListeners()
      rampMasterUp()
      setPlaying(true)
    } else if (!resuming) {
      stopTicks()
      setPlaying(false)
    }
  }

  const handleUnlockGesture = (event: Event) => {
    if (destroyed || userMuted || isPlaying) return
    if (isInsideSoundToggle(event.target)) return
    startAndResume(false)
  }

  const attachUnlockListeners = () => {
    if (unlockListenersAttached || typeof window === 'undefined' || destroyed) return
    unlockListenersAttached = true
    for (const eventName of UNLOCK_EVENTS) {
      window.addEventListener(eventName, handleUnlockGesture, {
        passive: true,
        capture: true,
      })
    }
  }

  const createLoopedNoiseChannel = (
    audioCtx: AudioContext,
    buffer: AudioBuffer,
    filterType: BiquadFilterType,
    freq: number,
    q: number,
    dest: AudioNode,
  ): { source: AudioBufferSourceNode; filter: BiquadFilterNode; gain: GainNode } => {
    const source = audioCtx.createBufferSource()
    source.buffer = buffer
    source.loop = true

    const filter = audioCtx.createBiquadFilter()
    filter.type = filterType
    filter.frequency.setValueAtTime(freq, audioCtx.currentTime)
    filter.Q.setValueAtTime(q, audioCtx.currentTime)

    const gain = audioCtx.createGain()
    gain.gain.setValueAtTime(0, audioCtx.currentTime)

    source.connect(filter)
    filter.connect(gain)
    gain.connect(dest)
    source.start()

    return { source, filter, gain }
  }

  const ensureContextAndGraph = (): AudioContext | null => {
    if (destroyed || typeof window === 'undefined') return null
    if (ctx && ctx.state === 'closed') {
      ctx = null
      isGraphBuilt = false
    }
    if (ctx && isGraphBuilt) return ctx

    const AudioCtx = window.AudioContext || (window as WindowWithCalibreAudio).webkitAudioContext
    if (!AudioCtx) return null

    if (!ctx) {
      try {
        ctx = new AudioCtx()
        ctx.onstatechange = handleStateChange
      } catch {
        return null
      }
    }

    const audioCtx = ctx
    if (isGraphBuilt) return audioCtx

    masterGain = audioCtx.createGain()
    masterGain.gain.setValueAtTime(0, audioCtx.currentTime)
    masterGain.connect(audioCtx.destination)

    // Warm low harmonic ambient drone
    const droneFilter = audioCtx.createBiquadFilter()
    droneFilter.type = 'lowpass'
    droneFilter.frequency.setValueAtTime(170, audioCtx.currentTime)
    droneFilter.Q.setValueAtTime(0.7, audioCtx.currentTime)

    const droneGain = audioCtx.createGain()
    droneGain.gain.setValueAtTime(0.022, audioCtx.currentTime)

    droneOscA = audioCtx.createOscillator()
    droneOscA.type = 'sine'
    droneOscA.frequency.setValueAtTime(55, audioCtx.currentTime)

    droneOscB = audioCtx.createOscillator()
    droneOscB.type = 'triangle'
    droneOscB.frequency.setValueAtTime(110, audioCtx.currentTime)

    droneOscA.connect(droneFilter)
    droneOscB.connect(droneFilter)
    droneFilter.connect(droneGain)
    droneGain.connect(masterGain)

    droneOscA.start()
    droneOscB.start()

    // Short noise burst for high-pass escapement ticks, gear teeth & metallic clicks
    const tickLen = Math.floor(audioCtx.sampleRate * 0.026)
    tickNoiseBuffer = audioCtx.createBuffer(1, tickLen, audioCtx.sampleRate)
    const tickData = tickNoiseBuffer.getChannelData(0)
    for (let i = 0; i < tickLen; i++) {
      const env = Math.exp((-i / tickLen) * 16)
      tickData[i] = (Math.random() * 2 - 1) * env
    }

    // 2.0s looped pink-ish noise buffer for smooth granular dust, smoke, whir & morph sweeps
    const loopLen = Math.floor(audioCtx.sampleRate * 2.0)
    loopNoiseBuffer = audioCtx.createBuffer(1, loopLen, audioCtx.sampleRate)
    const loopData = loopNoiseBuffer.getChannelData(0)
    let prev = 0
    for (let i = 0; i < loopLen; i++) {
      const white = Math.random() * 2 - 1
      prev = prev * 0.35 + white * 0.65
      loopData[i] = prev
    }

    const particleCh = createLoopedNoiseChannel(
      audioCtx,
      loopNoiseBuffer,
      'bandpass',
      1300,
      2.4,
      masterGain,
    )
    particleSource = particleCh.source
    particleFilter = particleCh.filter
    particleGain = particleCh.gain

    const smokeCh = createLoopedNoiseChannel(
      audioCtx,
      loopNoiseBuffer,
      'bandpass',
      780,
      1.1,
      masterGain,
    )
    smokeSource = smokeCh.source
    smokeFilter = smokeCh.filter
    smokeGain = smokeCh.gain

    const portalCh = createLoopedNoiseChannel(
      audioCtx,
      loopNoiseBuffer,
      'lowpass',
      220,
      3.2,
      masterGain,
    )
    portalSource = portalCh.source
    portalFilter = portalCh.filter
    portalGain = portalCh.gain

    const gearWhirCh = createLoopedNoiseChannel(
      audioCtx,
      loopNoiseBuffer,
      'bandpass',
      620,
      3.2,
      masterGain,
    )
    gearWhirSource = gearWhirCh.source
    gearWhirFilter = gearWhirCh.filter
    gearWhirGain = gearWhirCh.gain

    const gearResCh = createLoopedNoiseChannel(
      audioCtx,
      loopNoiseBuffer,
      'lowpass',
      210,
      4.5,
      masterGain,
    )
    gearResSource = gearResCh.source
    gearResFilter = gearResCh.filter
    gearResGain = gearResCh.gain

    isGraphBuilt = true
    return audioCtx
  }

  function playClickInternal(): void {
    if (!isPlaying || userMuted || destroyed || !ctx || !masterGain || !tickNoiseBuffer) return
    if (ctx.state !== 'running') return

    const now = ctx.currentTime

    const osc = ctx.createOscillator()
    osc.type = 'sine'
    osc.frequency.setValueAtTime(2150, now)
    osc.frequency.exponentialRampToValueAtTime(1380, now + 0.024)

    const oscGain = ctx.createGain()
    oscGain.gain.setValueAtTime(0.042, now)
    oscGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.028)

    osc.connect(oscGain)
    oscGain.connect(masterGain)
    osc.start(now)
    osc.stop(now + 0.032)

    const src = ctx.createBufferSource()
    src.buffer = tickNoiseBuffer
    const hp = ctx.createBiquadFilter()
    hp.type = 'highpass'
    hp.frequency.setValueAtTime(3800, now)

    const nGain = ctx.createGain()
    nGain.gain.setValueAtTime(0.028, now)
    nGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.018)

    src.connect(hp)
    hp.connect(nGain)
    nGain.connect(masterGain)
    src.start(now)
    src.stop(now + 0.022)
  }

  const startAndResume = (withClick = true) => {
    if (destroyed || userMuted) return
    clearMuteSuspendTimer()
    const audioCtx = ensureContextAndGraph()
    if (!audioCtx) return

    if (audioCtx.state === 'running') {
      detachUnlockListeners()
      rampMasterUp()
      setPlaying(true)
      if (withClick) playClickInternal()
      return
    }

    resuming = true
    if (withClick) {
      // Optimistically reflect active state during manual toggle click (reverted on rejection)
      setPlaying(true)
    }

    // Call resume() synchronously inside the real user gesture
    void audioCtx
      .resume()
      .then(() => {
        resuming = false
        if (destroyed || !ctx || userMuted) {
          if (userMuted) stopAndSuspend()
          return
        }
        if (ctx.state === 'running') {
          detachUnlockListeners()
          rampMasterUp()
          setPlaying(true)
          if (withClick) playClickInternal()
        } else {
          setPlaying(false)
        }
      })
      .catch(() => {
        resuming = false
        setPlaying(false)
        attachUnlockListeners()
      })
  }

  const spawnShimmerGrain = (power: number, levelScale = 1.0) => {
    if (!ctx || !masterGain || ctx.state !== 'running') return
    const now = ctx.currentTime
    const grainCount = power > 0.52 && levelScale > 0.5 ? 2 : 1

    for (let i = 0; i < grainCount; i++) {
      const start = now + i * (0.012 + Math.random() * 0.018)
      const duration = 0.045 + Math.random() * 0.065
      const baseFreq = 2400 + Math.random() * 3400

      const osc = ctx.createOscillator()
      osc.type = Math.random() < 0.65 ? 'sine' : 'triangle'
      osc.frequency.setValueAtTime(baseFreq, start)
      osc.frequency.exponentialRampToValueAtTime(
        baseFreq * (0.94 + Math.random() * 0.14),
        start + duration,
      )

      const gain = ctx.createGain()
      const peak = (0.006 + power * 0.014) * (0.75 + Math.random() * 0.45) * levelScale
      gain.gain.setValueAtTime(0.0001, start)
      gain.gain.linearRampToValueAtTime(Math.max(0.0002, peak), start + 0.005)
      gain.gain.exponentialRampToValueAtTime(0.0001, start + duration)

      osc.connect(gain)
      gain.connect(masterGain)
      osc.start(start)
      osc.stop(start + duration + 0.01)
    }
  }

  const playGearTooth = (velocity: number, portalFactor: number) => {
    if (!ctx || !masterGain || !tickNoiseBuffer || ctx.state !== 'running') return
    const now = ctx.currentTime
    const v = Math.min(1, Math.max(0, velocity))
    const pf = Math.min(1, Math.max(0, portalFactor))

    const pitchJitter = 0.93 + Math.random() * 0.14
    const speedLift = 1.0 + v * 0.18
    const portalBoost = 1.0 + pf * 0.35

    const noiseDur = 0.014 + Math.random() * 0.008
    const noiseSrc = ctx.createBufferSource()
    noiseSrc.buffer = tickNoiseBuffer
    const bp = ctx.createBiquadFilter()
    bp.type = 'bandpass'
    bp.frequency.setValueAtTime(
      Math.min(5400, (2800 + Math.random() * 1400) * pitchJitter * speedLift),
      now,
    )
    bp.Q.setValueAtTime(5.5, now)

    const nGain = ctx.createGain()
    const nPeak = (0.018 + v * 0.014) * portalBoost
    nGain.gain.setValueAtTime(nPeak, now)
    nGain.gain.exponentialRampToValueAtTime(0.0001, now + noiseDur)

    noiseSrc.connect(bp)
    bp.connect(nGain)
    nGain.connect(masterGain)
    noiseSrc.start(now)
    noiseSrc.stop(now + noiseDur + 0.006)

    const osc = ctx.createOscillator()
    osc.type = Math.random() < 0.55 ? 'sine' : 'triangle'
    const baseFreq = (1200 + Math.random() * 500) * pitchJitter * speedLift
    osc.frequency.setValueAtTime(baseFreq, now)
    osc.frequency.exponentialRampToValueAtTime(baseFreq * 0.72, now + 0.018)

    const oGain = ctx.createGain()
    const oPeak = (0.009 + v * 0.008) * portalBoost
    oGain.gain.setValueAtTime(oPeak, now)
    oGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.02)

    osc.connect(oGain)
    oGain.connect(masterGain)
    osc.start(now)
    osc.stop(now + 0.024)

    if (pf > 0.06) {
      const subOsc = ctx.createOscillator()
      subOsc.type = 'sine'
      const subFreq = (180 + Math.random() * 80) * (1 + v * 0.08)
      subOsc.frequency.setValueAtTime(subFreq, now)
      subOsc.frequency.exponentialRampToValueAtTime(subFreq * 0.82, now + 0.045)

      const sGain = ctx.createGain()
      sGain.gain.setValueAtTime(0.016 * pf * (0.65 + v * 0.35), now)
      sGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.05)

      subOsc.connect(sGain)
      sGain.connect(masterGain)
      subOsc.start(now)
      subOsc.stop(now + 0.055)
    }
  }

  const initAutoUnlock = () => {
    if (destroyed || typeof window === 'undefined') return
    const audioCtx = ensureContextAndGraph()
    if (!audioCtx) return

    if (audioCtx.state === 'running' && !userMuted) {
      detachUnlockListeners()
      rampMasterUp()
      setPlaying(true)
      return
    }

    // Autoplay blocked: stay strictly isPlaying = false until first permitted gesture
    setPlaying(false)
    if (!userMuted) {
      attachUnlockListeners()
    }
  }

  const isActive = (): boolean =>
    isPlaying && !userMuted && !destroyed && ctx !== null && ctx.state === 'running'

  const engine: CalibreAudioEngine = {
    getIsPlaying: () => isPlaying,

    toggle(): void {
      if (destroyed) return
      if (isPlaying) {
        userMuted = true
        stopAndSuspend()
      } else {
        userMuted = false
        startAndResume(true)
      }
    },

    subscribe(listener: (playing: boolean) => void): () => void {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },

    initAutoUnlock,

    playClick: playClickInternal,

    playMorphWhoosh(): void {
      if (!isActive() || !ctx || !masterGain || !loopNoiseBuffer) return

      const now = ctx.currentTime
      const duration = 1.2

      const src = ctx.createBufferSource()
      src.buffer = loopNoiseBuffer
      src.loop = true

      const lp = ctx.createBiquadFilter()
      lp.type = 'lowpass'
      lp.Q.setValueAtTime(1.6, now)
      lp.frequency.setValueAtTime(260, now)
      lp.frequency.exponentialRampToValueAtTime(1450, now + duration * 0.42)
      lp.frequency.exponentialRampToValueAtTime(240, now + duration)

      const gain = ctx.createGain()
      gain.gain.setValueAtTime(0.0001, now)
      gain.gain.linearRampToValueAtTime(0.045, now + duration * 0.28)
      gain.gain.exponentialRampToValueAtTime(0.0001, now + duration)

      src.connect(lp)
      lp.connect(gain)
      gain.connect(masterGain)
      src.start(now)
      src.stop(now + duration + 0.04)
    },

    updateParticleSweep(swipePower: number): void {
      if (!ctx || !particleFilter || !particleGain) return
      if (swipePower < 0.006 && getPhaseIndex(experienceState.scrollProgress) === 0) return

      const now = ctx.currentTime
      if (!isActive() || swipePower < 0.006) {
        particleGain.gain.setTargetAtTime(0, now, 0.09)
        particleFilter.frequency.setTargetAtTime(1300, now, 0.14)
        return
      }

      const p = Math.min(1, Math.max(0, swipePower))
      particleFilter.frequency.setTargetAtTime(1300 + p * 3500, now, 0.045)
      particleGain.gain.setTargetAtTime(Math.pow(p, 1.15) * 0.075, now, 0.04)

      const msNow = performance.now()
      const minInterval = p > 0.55 ? 50 : 78
      if (p > 0.14 && msNow - lastShimmerTime >= minInterval) {
        lastShimmerTime = msNow
        spawnShimmerGrain(p, 1.0)
      }
    },

    updateHeroSparkShimmer(power: number): void {
      if (!ctx || !particleFilter || !particleGain) return
      if (getPhaseIndex(experienceState.scrollProgress) !== 0) return

      const now = ctx.currentTime
      if (!isActive() || power < 0.008) {
        particleGain.gain.setTargetAtTime(0, now, 0.09)
        particleFilter.frequency.setTargetAtTime(1300, now, 0.14)
        return
      }

      const p = Math.min(1, Math.max(0, power))
      particleFilter.frequency.setTargetAtTime(1300 + p * 3500, now, 0.045)
      particleGain.gain.setTargetAtTime(Math.pow(p, 1.15) * 0.075 * 0.75, now, 0.04)

      const msNow = performance.now()
      const minInterval = p > 0.55 ? 52 : 78
      if (p > 0.14 && msNow - lastShimmerTime >= minInterval) {
        lastShimmerTime = msNow
        spawnShimmerGrain(p, 0.75)
      }
    },

    updateCrystalSmoke(speed: number): void {
      if (!ctx || !smokeFilter || !smokeGain) return
      const now = ctx.currentTime

      if (!isActive() || speed < 0.008) {
        smokeGain.gain.setTargetAtTime(0, now, 0.12)
        return
      }

      const p = Math.min(1, Math.max(0, speed))
      smokeFilter.frequency.setTargetAtTime(650 + p * 950, now, 0.09)
      smokeGain.gain.setTargetAtTime(p * 0.022, now, 0.08)
    },

    updatePortalScroll(scrollIntensity: number, visibility: number): void {
      if (!ctx || !portalFilter || !portalGain) return
      const now = ctx.currentTime

      if (!isActive() || visibility < 0.02 || scrollIntensity < 0.01) {
        portalGain.gain.setTargetAtTime(0, now, 0.12)
        return
      }

      const p = Math.min(1, Math.max(0, scrollIntensity))
      portalFilter.frequency.setTargetAtTime(180 + p * 970, now, 0.08)
      portalGain.gain.setTargetAtTime(p * visibility * 0.028, now, 0.08)
    },

    updateScrollGears(scrollDelta: number, velocity: number, portalAudioGate: number): void {
      if (!ctx || !gearWhirFilter || !gearWhirGain || !gearResFilter || !gearResGain) return
      const now = ctx.currentTime

      // Strictly silent outside Section 3 (Portal)
      const gate = Math.min(1, Math.max(0, portalAudioGate))
      if (!isActive() || gate <= 0.001) {
        gearAccum = 0
        gearWhirGain.gain.setTargetAtTime(0, now, 0.07)
        gearResGain.gain.setTargetAtTime(0, now, 0.08)
        return
      }

      const v = Math.min(1, Math.max(0, velocity))

      if (v < 0.01) {
        gearWhirGain.gain.setTargetAtTime(0, now, 0.09)
        gearResGain.gain.setTargetAtTime(0, now, 0.11)
      } else {
        gearWhirFilter.frequency.setTargetAtTime(500 + v * 650, now, 0.05)
        gearWhirGain.gain.setTargetAtTime(v * 0.024 * gate, now, 0.05)

        gearResFilter.frequency.setTargetAtTime(180 + v * 80, now, 0.06)
        gearResGain.gain.setTargetAtTime(v * 0.026 * gate, now, 0.07)
      }

      gearAccum += Math.abs(scrollDelta)
      if (gearAccum >= GEAR_ACCUM_THRESHOLD) {
        gearAccum = 0
        const msNow = performance.now()
        if (msNow - lastGearToothMs >= GEAR_MIN_INTERVAL_MS) {
          lastGearToothMs = msNow
          playGearTooth(v, gate)
        }
      }
    },

    destroy(): void {
      if (destroyed) return
      destroyed = true
      userMuted = true
      isPlaying = false
      isGraphBuilt = false
      resuming = false
      detachUnlockListeners()
      stopTicks()
      clearMuteSuspendTimer()
      listeners.clear()

      const stopAndDisconnect = (node: AudioScheduledSourceNode | null) => {
        if (!node) return
        try {
          node.stop()
        } catch {
          // Ignore already stopped sources
        }
        try {
          node.disconnect()
        } catch {
          // Ignore already disconnected sources
        }
      }

      stopAndDisconnect(droneOscA)
      stopAndDisconnect(droneOscB)
      stopAndDisconnect(particleSource)
      stopAndDisconnect(smokeSource)
      stopAndDisconnect(portalSource)
      stopAndDisconnect(gearWhirSource)
      stopAndDisconnect(gearResSource)

      try {
        masterGain?.disconnect()
      } catch {
        // Ignore
      }

      if (ctx) {
        ctx.onstatechange = null
        if (ctx.state !== 'closed') {
          void ctx.close().catch(() => {
            // Ignore close failure
          })
        }
        ctx = null
      }

      masterGain = null
      droneOscA = null
      droneOscB = null
      tickNoiseBuffer = null
      loopNoiseBuffer = null
      particleSource = null
      particleFilter = null
      particleGain = null
      smokeSource = null
      smokeFilter = null
      smokeGain = null
      portalSource = null
      portalFilter = null
      portalGain = null
      gearWhirSource = null
      gearWhirFilter = null
      gearWhirGain = null
      gearResSource = null
      gearResFilter = null
      gearResGain = null

      if (typeof window !== 'undefined') {
        const win = window as WindowWithCalibreAudio
        if (win.__CALIBRE_AUDIO__ === engine) {
          delete win.__CALIBRE_AUDIO__
        }
      }
    },
  }

  return engine
}

function getOrCreateAudioEngine(): CalibreAudioEngine {
  if (typeof window === 'undefined') {
    return createCalibreAudioEngine()
  }

  const win = window as WindowWithCalibreAudio
  if (win.__CALIBRE_AUDIO__) {
    win.__CALIBRE_AUDIO__.destroy()
  }

  const instance = createCalibreAudioEngine()
  win.__CALIBRE_AUDIO__ = instance
  instance.initAutoUnlock()
  return instance
}

export const audioEngine = getOrCreateAudioEngine()

if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    audioEngine.destroy()
  })
}
