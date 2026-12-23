export const HERO_CLOCK_TEX_SIZE_DESKTOP = 80 // 80×80 = 6,400 particles
export const HERO_CLOCK_TEX_SIZE_MOBILE = 48  // 48×48 = 2,304 particles

export interface ClockSlot {
  readonly index: number
  readonly startIdx: number
  readonly count: number
  readonly centerX: number
  readonly isColon: boolean
}

export type ClockGlyphCache = Readonly<Record<string, Float32Array>>

const SLOT_CENTERS_X: readonly number[] = [
  -1.54, // H
  -1.02, // H
  -0.64, // :
  -0.26, // M
  0.26,  // M
  0.64,  // :
  1.02,  // S
  1.54,  // S
] as const

const COLON_SLOTS = new Set([2, 5])

function createSeededRandom(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function buildClockSlots(isMobile: boolean): readonly ClockSlot[] {
  const digitCount = isMobile ? 340 : 940 // 6 * 340 = 2040 / 6 * 940 = 5640
  const colonCount = isMobile ? 132 : 380 // 2 * 132 = 264  / 2 * 380 = 760

  const slots: ClockSlot[] = []
  let cursor = 0
  for (let i = 0; i < 8; i++) {
    const isColon = COLON_SLOTS.has(i)
    const count = isColon ? colonCount : digitCount
    slots.push({
      index: i,
      startIdx: cursor,
      count,
      centerX: SLOT_CENTERS_X[i],
      isColon,
    })
    cursor += count
  }
  return slots
}

/** Zero-padded local time string `HH:MM:SS` */
export function formatLocalTime(date: Date): string {
  const hh = String(date.getHours()).padStart(2, '0')
  const mm = String(date.getMinutes()).padStart(2, '0')
  const ss = String(date.getSeconds()).padStart(2, '0')
  return `${hh}:${mm}:${ss}`
}

/**
 * Samples local 3D point clouds for digits `'0'..'9'` and `':'` from an offscreen
 * 2D canvas rendered in editorial horology monospace (`JetBrains Mono`).
 */
export function sampleClockGlyphCache(digitCount: number, colonCount: number): ClockGlyphCache {
  const canvasW = 128
  const canvasH = 160
  const canvas = document.createElement('canvas')
  canvas.width = canvasW
  canvas.height = canvasH
  const ctx = canvas.getContext('2d', { willReadFrequently: true })

  const cache: Record<string, Float32Array> = {}
  const chars = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', ':']

  for (let cIdx = 0; cIdx < chars.length; cIdx++) {
    const ch = chars[cIdx]
    const isColon = ch === ':'
    const targetCount = isColon ? colonCount : digitCount
    const out = new Float32Array(targetCount * 3)
    const rand = createSeededRandom(91002026 + cIdx * 7919)

    const candidates: number[] = []
    if (ctx) {
      ctx.clearRect(0, 0, canvasW, canvasH)
      ctx.fillStyle = '#FFFFFF'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.font = '300 118px "JetBrains Mono", ui-monospace, monospace'
      ctx.fillText(ch, canvasW * 0.5, canvasH * 0.52)

      const img = ctx.getImageData(0, 0, canvasW, canvasH).data
      for (let y = 0; y < canvasH; y++) {
        for (let x = 0; x < canvasW; x++) {
          const alpha = img[(y * canvasW + x) * 4 + 3]
          if (alpha > 96) {
            candidates.push(x, y)
          }
        }
      }
    }

    const totalCandidates = candidates.length / 2
    const worldW = 0.48  // local X span [-0.24..0.24]
    const worldH = 0.62  // local Y span [-0.31..0.31]

    if (totalCandidates > 0) {
      for (let i = 0; i < targetCount; i++) {
        const pick = Math.floor(rand() * totalCandidates) * 2
        const px = candidates[pick] + (rand() - 0.5) * 0.85
        const py = candidates[pick + 1] + (rand() - 0.5) * 0.85
        out[i * 3] = (px / canvasW - 0.5) * worldW
        out[i * 3 + 1] = (0.5 - py / canvasH) * worldH
        out[i * 3 + 2] = (rand() - 0.5) * 0.06 // ±0.03 Z thickness for 3D depth
      }
    } else {
      // Safe fallback dot cluster if 2D context is unavailable
      for (let i = 0; i < targetCount; i++) {
        out[i * 3] = (rand() - 0.5) * 0.14
        out[i * 3 + 1] = (rand() - 0.5) * 0.4
        out[i * 3 + 2] = (rand() - 0.5) * 0.04
      }
    }

    cache[ch] = out
  }

  return cache
}

/**
 * Overwrites ONLY the specified character slot inside the RGBA Float32Array backing
 * `targetDataTexture` so unchanged hours/minutes stay 100% locked and sharp.
 */
export function writeClockSlot(
  data: Float32Array,
  slot: ClockSlot,
  glyphPoints: Float32Array,
): void {
  for (let i = 0; i < slot.count; i++) {
    const src3 = i * 3
    const dst4 = (slot.startIdx + i) * 4
    data[dst4] = glyphPoints[src3] + slot.centerX
    data[dst4 + 1] = glyphPoints[src3 + 1]
    data[dst4 + 2] = glyphPoints[src3 + 2]
    data[dst4 + 3] = 1
  }
}

/**
 * Per-particle metadata texture & attribute:
 *   x: color / stiffness seed
 *   y: size / impulse variance seed
 *   z: 1.0 for colon ':' slots, 0.0 for digits
 *   w: exit dispersion seed
 */
export function buildClockRandoms(
  slots: readonly ClockSlot[],
  totalCount: number,
): Float32Array {
  const out = new Float32Array(totalCount * 4)
  const rand = createSeededRandom(55112026)

  for (const slot of slots) {
    const colonFlag = slot.isColon ? 1 : 0
    for (let i = 0; i < slot.count; i++) {
      const dst4 = (slot.startIdx + i) * 4
      out[dst4] = rand()
      out[dst4 + 1] = rand()
      out[dst4 + 2] = colonFlag
      out[dst4 + 3] = rand()
    }
  }

  return out
}
