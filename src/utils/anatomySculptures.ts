export const ANATOMY_TEX_SIZE = 160
export const ANATOMY_PARTICLE_COUNT = ANATOMY_TEX_SIZE * ANATOMY_TEX_SIZE // 25,600

export interface AnatomySculpturesData {
  readonly positions: readonly [Float32Array, Float32Array, Float32Array]
  readonly randoms: Float32Array
  readonly hairspringMask: Float32Array
}

/** Deterministic PRNG for reproducible sculptures across StrictMode mounts */
function createSeededRandom(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function writePoint(
  out: Float32Array,
  index: number,
  x: number,
  y: number,
  z: number,
): void {
  const i3 = index * 3
  out[i3] = x
  out[i3 + 1] = y
  out[i3 + 2] = z
}

function rotateXYZ(
  x: number,
  y: number,
  z: number,
  rx: number,
  ry: number,
  rz: number,
): [number, number, number] {
  // X
  const cx = Math.cos(rx)
  const sx = Math.sin(rx)
  const y1 = y * cx - z * sx
  const z1 = y * sx + z * cx
  // Y
  const cy = Math.cos(ry)
  const sy = Math.sin(ry)
  const x2 = x * cy + z1 * sy
  const z2 = -x * sy + z1 * cy
  // Z
  const cz = Math.cos(rz)
  const sz = Math.sin(rz)
  return [x2 * cz - y1 * sz, x2 * sz + y1 * cz, z2]
}

/**
 * 01 / TOURBILLON CAGE:
 * - 3 concentric tilted gimbal torus rings
 * - Central vertical pivot spindle & jewel caps
 * - 3 sculpted radial bridges connecting center spindle to outer ring
 * - 60 crisp perimeter escapement teeth around outer gimbal ring
 */
function buildTourbillon(count: number, rand: () => number): Float32Array {
  const arr = new Float32Array(count * 3)
  let i = 0

  const outerCount = Math.floor(count * 0.25)
  const midCount = Math.floor(count * 0.19)
  const innerCount = Math.floor(count * 0.14)
  const teethCount = Math.floor(count * 0.15)
  const spindleCount = Math.floor(count * 0.12)
  const bridgeCount = count - (outerCount + midCount + innerCount + teethCount + spindleCount)

  const sampleTorus = (
    R: number,
    rTube: number,
    rx: number,
    ry: number,
    rz: number,
  ): [number, number, number] => {
    const u = rand() * Math.PI * 2
    const v = rand() * Math.PI * 2
    const rad = R + rTube * Math.cos(v)
    const x = rad * Math.cos(u)
    const y = rad * Math.sin(u)
    const z = rTube * Math.sin(v)
    return rotateXYZ(x, y, z, rx, ry, rz)
  }

  // Outer gimbal ring
  for (let k = 0; k < outerCount; k++, i++) {
    const [x, y, z] = sampleTorus(1.56, 0.072, 0.32, -0.22, 0.08)
    writePoint(arr, i, x, y, z)
  }

  // Middle tilted gimbal ring
  for (let k = 0; k < midCount; k++, i++) {
    const [x, y, z] = sampleTorus(1.18, 0.056, -0.58, 0.62, 0.25)
    writePoint(arr, i, x, y, z)
  }

  // Inner tilted gimbal ring
  for (let k = 0; k < innerCount; k++, i++) {
    const [x, y, z] = sampleTorus(0.78, 0.044, 0.92, -0.45, -0.35)
    writePoint(arr, i, x, y, z)
  }

  // 60 fine perimeter escapement teeth around the outer gimbal ring
  for (let k = 0; k < teethCount; k++, i++) {
    const toothIdx = Math.floor(rand() * 60)
    const baseAngle = (toothIdx / 60) * Math.PI * 2
    const toothHalfW = 0.018
    const u = baseAngle + (rand() - 0.5) * toothHalfW * 2
    const r = 1.62 + rand() * 0.14
    const z = (rand() - 0.5) * 0.085
    const [x, y, zr] = rotateXYZ(Math.cos(u) * r, Math.sin(u) * r, z, 0.32, -0.22, 0.08)
    writePoint(arr, i, x, y, zr)
  }

  // Central vertical pivot spindle & jewel collars
  for (let k = 0; k < spindleCount; k++, i++) {
    const isCollar = rand() < 0.28
    const y = isCollar ? (rand() < 0.5 ? 0.98 : -0.98) + (rand() - 0.5) * 0.1 : (rand() - 0.5) * 2.45
    const radius = isCollar ? 0.15 + rand() * 0.08 : 0.032 + rand() * 0.042
    const theta = rand() * Math.PI * 2
    const [x, yr, z] = rotateXYZ(
      Math.cos(theta) * radius,
      y,
      Math.sin(theta) * radius,
      0.16,
      0,
      0.06,
    )
    writePoint(arr, i, x, yr, z)
  }

  // 3 sculpted radial bridges connecting central spindle to outer gimbal ring
  for (let k = 0; k < bridgeCount; k++, i++) {
    const arm = Math.floor(rand() * 3)
    const angle = (arm * Math.PI * 2) / 3 + 0.12
    const t = Math.pow(rand(), 0.85)
    const r = 0.14 + t * 1.42
    const width = (1 - t * 0.38) * 0.075
    const localY = (rand() - 0.5) * width
    const archZ = Math.sin(t * Math.PI) * 0.26 + (rand() - 0.5) * 0.045
    const side = rand() < 0.5 ? 1 : -1

    const bx = r * Math.cos(angle) - localY * Math.sin(angle)
    const by = r * Math.sin(angle) + localY * Math.cos(angle)
    const bz = archZ * side * 0.65
    const [x, y, z] = rotateXYZ(bx, by, bz, 0.32, -0.22, 0.08)
    writePoint(arr, i, x, y, z)
  }

  return arr
}

/**
 * 02 / BALANCE WHEEL:
 * - Massive chamfered outer wheel rim
 * - 12 evenly spaced radial poising weights / timing screws
 * - 3 tapered radial spokes & central collet hub
 * - Inner 3D Archimedean spiral hairspring (flagged in hairspringMask for breathing)
 */
function buildBalanceWheel(
  count: number,
  rand: () => number,
): { positions: Float32Array; hairspringMask: Float32Array } {
  const arr = new Float32Array(count * 3)
  const mask = new Float32Array(count)
  let i = 0

  const rimCount = Math.floor(count * 0.32)
  const weightCount = Math.floor(count * 0.18)
  const spokeCount = Math.floor(count * 0.14)
  const hubCount = Math.floor(count * 0.06)
  const springCount = count - (rimCount + weightCount + spokeCount + hubCount)

  const tiltX = -0.34
  const tiltY = 0.18

  // Massive outer wheel rim (flat ring with chamfered height)
  for (let k = 0; k < rimCount; k++, i++) {
    const theta = rand() * Math.PI * 2
    const u = rand()
    // Bias slightly toward outer/inner edges for sharp metallic contour
    const r = 1.32 + (u < 0.25 ? u * 0.35 : u > 0.75 ? 0.17 + (u - 0.75) * 0.36 : u * 0.26)
    const z = (rand() - 0.5) * 0.24
    const [x, y, zr] = rotateXYZ(Math.cos(theta) * r, Math.sin(theta) * r, z, tiltX, tiltY, 0)
    writePoint(arr, i, x, y, zr)
    mask[i] = 0
  }

  // 12 radial poising weights / timing screws protruding cleanly around the rim
  for (let k = 0; k < weightCount; k++, i++) {
    const wIdx = Math.floor(rand() * 12)
    const baseAngle = (wIdx / 12) * Math.PI * 2
    const isCap = rand() < 0.45
    const r = isCap ? 1.7 + rand() * 0.075 : 1.56 + rand() * 0.16
    const tangOff = (rand() - 0.5) * (isCap ? 0.11 : 0.055)
    const z = (rand() - 0.5) * (isCap ? 0.13 : 0.085)

    const lx = Math.cos(baseAngle) * r - Math.sin(baseAngle) * tangOff
    const ly = Math.sin(baseAngle) * r + Math.cos(baseAngle) * tangOff
    const [x, y, zr] = rotateXYZ(lx, ly, z, tiltX, tiltY, 0)
    writePoint(arr, i, x, y, zr)
    mask[i] = 0
  }

  // 3 tapered radial spokes
  for (let k = 0; k < spokeCount; k++, i++) {
    const sIdx = Math.floor(rand() * 3)
    const angle = (sIdx * Math.PI * 2) / 3 - Math.PI / 6
    const t = rand()
    const r = 0.2 + t * 1.14
    const width = (1 - t * 0.35) * 0.11
    const tangOff = (rand() - 0.5) * width
    const z = (rand() - 0.5) * 0.075

    const lx = Math.cos(angle) * r - Math.sin(angle) * tangOff
    const ly = Math.sin(angle) * r + Math.cos(angle) * tangOff
    const [x, y, zr] = rotateXYZ(lx, ly, z, tiltX, tiltY, 0)
    writePoint(arr, i, x, y, zr)
    mask[i] = 0
  }

  // Central balance staff & collet hub
  for (let k = 0; k < hubCount; k++, i++) {
    const theta = rand() * Math.PI * 2
    const r = rand() < 0.65 ? 0.12 + rand() * 0.1 : rand() * 0.07
    const z = (rand() - 0.5) * (r < 0.08 ? 0.68 : 0.22)
    const [x, y, zr] = rotateXYZ(Math.cos(theta) * r, Math.sin(theta) * r, z, tiltX, tiltY, 0)
    writePoint(arr, i, x, y, zr)
    mask[i] = 0
  }

  // Inner 3D Archimedean spiral hairspring (6.5 turns with Breguet overcoil lift)
  const turns = 6.5
  for (let k = 0; k < springCount; k++, i++) {
    const s = k / springCount + (rand() - 0.5) * 0.0005
    const t = Math.min(1, Math.max(0, s))
    const theta = t * turns * Math.PI * 2
    const r = 0.22 + t * 0.94 + (rand() - 0.5) * 0.012
    const overcoil = t > 0.88 ? Math.pow((t - 0.88) / 0.12, 1.5) * 0.18 : 0
    const z = 0.11 + overcoil + (rand() - 0.5) * 0.065
    const [x, y, zr] = rotateXYZ(Math.cos(theta) * r, Math.sin(theta) * r, z, tiltX, tiltY, 0)
    writePoint(arr, i, x, y, zr)
    mask[i] = 1.0
  }

  return { positions: arr, hairspringMask: mask }
}

/**
 * 03 / CHRONOGRAPH CALIBRE:
 * - Main circular dial plate with stepped bezel ring (recessed around subdials)
 * - 3 recessed subdials at 3, 6, and 9 o'clock with rims & miniature sub-hands
 * - 12 elongated applied hour markers (double at 12)
 * - 2 floating main dauphine hands raised along +Z in classic 10:10 pose
 */
function buildChronograph(count: number, rand: () => number): Float32Array {
  const arr = new Float32Array(count * 3)
  let i = 0

  const plateCount = Math.floor(count * 0.36)
  const bezelCount = Math.floor(count * 0.14)
  const subdialCount = Math.floor(count * 0.24)
  const markerCount = Math.floor(count * 0.11)
  const handsCount = count - (plateCount + bezelCount + subdialCount + markerCount)

  const subdials: readonly [number, number, number][] = [
    [0.72, 0.0, 0.4],   // 3 o'clock
    [0.0, -0.72, 0.4],  // 6 o'clock
    [-0.72, 0.0, 0.4],  // 9 o'clock
  ]

  const tiltX = -0.18
  const tiltY = 0.12

  // Main circular dial plate (recessed smoothly around the 3 subdials)
  let placed = 0
  while (placed < plateCount) {
    const r = Math.sqrt(rand()) * 1.56
    const theta = rand() * Math.PI * 2
    const lx = Math.cos(theta) * r
    const ly = Math.sin(theta) * r

    let inSubdial = false
    for (const [sx, sy, sr] of subdials) {
      if (Math.hypot(lx - sx, ly - sy) < sr * 0.96) {
        inSubdial = true
        break
      }
    }
    if (inSubdial) continue

    const z = -0.02 + (rand() - 0.5) * 0.035
    const [x, y, zr] = rotateXYZ(lx, ly, z, tiltX, tiltY, 0)
    writePoint(arr, i, x, y, zr)
    i++
    placed++
  }

  // Stepped outer bezel ring & chapter track
  for (let k = 0; k < bezelCount; k++, i++) {
    const theta = rand() * Math.PI * 2
    const outerTier = rand() < 0.65
    const r = outerTier ? 1.54 + rand() * 0.16 : 1.46 + rand() * 0.08
    const z = outerTier ? 0.04 + (rand() - 0.5) * 0.12 : 0.02 + (rand() - 0.5) * 0.04
    const [x, y, zr] = rotateXYZ(Math.cos(theta) * r, Math.sin(theta) * r, z, tiltX, tiltY, 0)
    writePoint(arr, i, x, y, zr)
  }

  // 3 recessed subdials at 3, 6, and 9 o'clock with concentric rims & tiny sub-hands
  const perSubdial = Math.floor(subdialCount / 3)
  for (let sIdx = 0; sIdx < 3; sIdx++) {
    const [sx, sy, sr] = subdials[sIdx]
    const amount = sIdx === 2 ? subdialCount - perSubdial * 2 : perSubdial
    const handAngle = sIdx === 0 ? 0.6 : sIdx === 1 ? -1.1 : 2.1

    for (let k = 0; k < amount; k++, i++) {
      const p = rand()
      let lx = sx
      let ly = sy
      let z = -0.07

      if (p < 0.45) {
        // Sharp recessed bezel rim
        const a = rand() * Math.PI * 2
        const rad = sr * (0.9 + rand() * 0.12)
        lx = sx + Math.cos(a) * rad
        ly = sy + Math.sin(a) * rad
        z = -0.03 + (rand() - 0.5) * 0.045
      } else if (p < 0.78) {
        // Concentric snailed groove lines inside subdial
        const ring = Math.floor(rand() * 4) + 1
        const rad = sr * (ring / 5.2) + (rand() - 0.5) * 0.012
        const a = rand() * Math.PI * 2
        lx = sx + Math.cos(a) * rad
        ly = sy + Math.sin(a) * rad
        z = -0.075
      } else {
        // Miniature subdial hand
        const d = rand() * sr * 0.76
        const w = (rand() - 0.5) * 0.022
        lx = sx + Math.cos(handAngle) * d - Math.sin(handAngle) * w
        ly = sy + Math.sin(handAngle) * d + Math.cos(handAngle) * w
        z = 0.01
      }

      const [x, y, zr] = rotateXYZ(lx, ly, z, tiltX, tiltY, 0)
      writePoint(arr, i, x, y, zr)
    }
  }

  // 12 elongated applied hour markers (double baton at 12 o'clock)
  for (let k = 0; k < markerCount; k++, i++) {
    const h = Math.floor(rand() * 12)
    const angle = (h / 12) * Math.PI * 2
    const isCard = h === 3 || h === 6 || h === 9
    const rStart = isCard ? 1.18 : 1.1
    const rEnd = 1.41
    const d = rStart + rand() * (rEnd - rStart)
    const pairOff = h === 0 ? (rand() < 0.5 ? -0.055 : 0.055) : 0
    const tang = pairOff + (rand() - 0.5) * 0.04
    const z = 0.08 + (rand() - 0.5) * 0.03

    const lx = Math.sin(angle) * d + Math.cos(angle) * tang
    const ly = Math.cos(angle) * d - Math.sin(angle) * tang
    const [x, y, zr] = rotateXYZ(lx, ly, z, tiltX, tiltY, 0)
    writePoint(arr, i, x, y, zr)
  }

  // 2 floating main dauphine hands raised along +Z (classic 10:10 pose) + central pinion
  const hourAngle = (10.17 / 12) * Math.PI * 2
  const minuteAngle = (10 / 60) * Math.PI * 2
  for (let k = 0; k < handsCount; k++, i++) {
    const p = rand()
    let lx = 0
    let ly = 0
    let z = 0.22

    if (p < 0.14) {
      // Central pinion cap
      const a = rand() * Math.PI * 2
      const rad = Math.sqrt(rand()) * 0.11
      lx = Math.cos(a) * rad
      ly = Math.sin(a) * rad
      z = 0.26 + rand() * 0.12
    } else if (p < 0.54) {
      // Hour hand (slightly shorter, wider dauphine bevel)
      const t = rand()
      const d = -0.16 + t * 1.12
      const taper = 1 - Math.abs(t - 0.18) * 0.85
      const w = (rand() - 0.5) * Math.max(0.018, 0.11 * taper)
      lx = Math.sin(hourAngle) * d + Math.cos(hourAngle) * w
      ly = Math.cos(hourAngle) * d - Math.sin(hourAngle) * w
      z = 0.2 + (rand() - 0.5) * 0.025
    } else {
      // Minute hand (longer, slender dauphine floating highest)
      const t = rand()
      const d = -0.2 + t * 1.54
      const taper = 1 - Math.abs(t - 0.15) * 0.9
      const w = (rand() - 0.5) * Math.max(0.015, 0.088 * taper)
      lx = Math.sin(minuteAngle) * d + Math.cos(minuteAngle) * w
      ly = Math.cos(minuteAngle) * d - Math.sin(minuteAngle) * w
      z = 0.3 + (rand() - 0.5) * 0.025
    }

    const [x, y, zr] = rotateXYZ(lx, ly, z, tiltX, tiltY, 0)
    writePoint(arr, i, x, y, zr)
  }

  return arr
}

/**
 * Uniformly scales a point cloud so its farthest vertex sits inside `maxAllowed`
 * (and brings all 3 sculptures to a consistent visual framing radius).
 */
function normalizeToMaxRadius(
  positions: Float32Array,
  maxAllowed = 1.65,
  targetRadius = 1.62,
): Float32Array {
  let maxRSq = 0
  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i]
    const y = positions[i + 1]
    const z = positions[i + 2]
    const rSq = x * x + y * y + z * z
    if (rSq > maxRSq) maxRSq = rSq
  }
  const maxR = Math.sqrt(maxRSq)
  if (maxR < 1e-6) return positions

  const scale = Math.min(targetRadius, maxAllowed) / maxR
  if (Math.abs(scale - 1) > 1e-4) {
    for (let i = 0; i < positions.length; i++) {
      positions[i] *= scale
    }
  }
  return positions
}

export function generateAnatomySculptures(
  count = ANATOMY_PARTICLE_COUNT,
): AnatomySculpturesData {
  const randA = createSeededRandom(40112026)
  const randB = createSeededRandom(40222026)
  const randC = createSeededRandom(40332026)
  const randMeta = createSeededRandom(40442026)

  const tourbillon = normalizeToMaxRadius(buildTourbillon(count, randA), 1.65, 1.62)
  const balance = buildBalanceWheel(count, randB)
  normalizeToMaxRadius(balance.positions, 1.65, 1.62)
  const chronograph = normalizeToMaxRadius(buildChronograph(count, randC), 1.65, 1.62)

  const randoms = new Float32Array(count * 4)
  for (let i = 0; i < count; i++) {
    const i4 = i * 4
    randoms[i4] = randMeta()     // color palette mix (rose gold / copper / cool titanium)
    randoms[i4 + 1] = randMeta() // size variation
    randoms[i4 + 2] = randMeta() // morph stagger phase
    randoms[i4 + 3] = randMeta() // twinkle & swirl seed
  }

  return {
    positions: [chronograph, tourbillon, balance.positions],
    randoms,
    hairspringMask: balance.hairspringMask,
  }
}
