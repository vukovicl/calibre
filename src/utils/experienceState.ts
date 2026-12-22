import type Lenis from 'lenis'

export interface ExperiencePhase {
  readonly code: string
  readonly label: string
  readonly subtitle: string
  readonly start: number
  readonly end: number
}

export const EXPERIENCE_PHASES: readonly ExperiencePhase[] = [
  {
    code: '01',
    label: 'INTRO',
    subtitle: 'Blueprint Gallery',
    start: 0.0,
    end: 0.25,
  },
  {
    code: '02',
    label: 'MECHANISM',
    subtitle: 'Crystal Calibre',
    start: 0.25,
    end: 0.5,
  },
  {
    code: '03',
    label: 'PORTAL',
    subtitle: 'Escapement Core',
    start: 0.5,
    end: 0.75,
  },
  {
    code: '04',
    label: 'ANATOMY',
    subtitle: 'Disassembled Precision',
    start: 0.75,
    end: 1.0,
  },
] as const

export interface ExperienceState {
  targetScrollProgress: number
  scrollProgress: number
  scrollVelocity: number
  pointer: { x: number; y: number }
  dampedPointer: { x: number; y: number }
  pointerActive: boolean
  reducedMotion: boolean
  lenis: Lenis | null
}

/**
 * Shared mutable store read directly inside R3F useFrame loops
 * and rAF HUD updaters to keep scrolling and parallax free of React re-renders.
 */
export const experienceState: ExperienceState = {
  targetScrollProgress: 0,
  scrollProgress: 0,
  scrollVelocity: 0,
  pointer: { x: 0, y: 0 },
  dampedPointer: { x: 0, y: 0 },
  pointerActive: false,
  reducedMotion: false,
  lenis: null,
}

export function clamp01(value: number): number {
  if (value <= 0) return 0
  if (value >= 1) return 1
  return value
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  if (edge0 === edge1) return x < edge0 ? 0 : 1
  const t = clamp01((x - edge0) / (edge1 - edge0))
  return t * t * (3 - 2 * t)
}

export function getPhaseIndex(progress: number): 0 | 1 | 2 | 3 {
  const clamped = clamp01(progress)
  if (clamped < 0.25) return 0
  if (clamped < 0.5) return 1
  if (clamped < 0.75) return 2
  return 3
}

export function getPhaseLocalProgress(progress: number, phaseIndex: number): number {
  const start = phaseIndex * 0.25
  return clamp01((progress - start) / 0.25)
}

export function scrollToPhase(phaseIndex: number): void {
  const maxScroll = Math.max(
    0,
    document.documentElement.scrollHeight - window.innerHeight,
  )
  const clampedIndex = Math.min(Math.max(Math.round(phaseIndex), 0), EXPERIENCE_PHASES.length - 1)
  const targetProgress =
    clampedIndex === 0
      ? 0
      : clampedIndex === EXPERIENCE_PHASES.length - 1
        ? 1
        : clampedIndex * 0.25 + 0.01
  const targetY = maxScroll * targetProgress

  if (experienceState.lenis) {
    experienceState.lenis.scrollTo(targetY, {
      immediate: experienceState.reducedMotion,
      duration: experienceState.reducedMotion ? 0 : 1.35,
    })
    return
  }

  window.scrollTo({
    top: targetY,
    behavior: experienceState.reducedMotion ? 'auto' : 'smooth',
  })
}
