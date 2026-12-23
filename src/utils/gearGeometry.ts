import * as THREE from 'three'

function addToothedContour(
  shape: THREE.Shape,
  outerRadius: number,
  teethCount: number,
  toothDepth: number,
): void {
  const rootR = Math.max(0.05, outerRadius - toothDepth)
  const tipR = outerRadius
  const step = (Math.PI * 2) / teethCount

  for (let i = 0; i < teethCount; i++) {
    const a0 = i * step
    const a1 = a0 + step * 0.14
    const a2 = a0 + step * 0.28
    const a3 = a0 + step * 0.56
    const a4 = a0 + step * 0.7

    const x0 = Math.cos(a0) * rootR
    const y0 = Math.sin(a0) * rootR
    if (i === 0) shape.moveTo(x0, y0)
    else shape.lineTo(x0, y0)

    shape.lineTo(Math.cos(a1) * rootR, Math.sin(a1) * rootR)
    shape.lineTo(Math.cos(a2) * tipR, Math.sin(a2) * tipR)
    shape.lineTo(Math.cos(a3) * tipR, Math.sin(a3) * tipR)
    shape.lineTo(Math.cos(a4) * rootR, Math.sin(a4) * rootR)
  }
  shape.closePath()
}

function createCircleHole(radius: number): THREE.Path {
  const hole = new THREE.Path()
  hole.absarc(0, 0, radius, 0, Math.PI * 2, true)
  return hole
}

/**
 * Generates a precision extruded mechanical gear with crisp beveled tooth edges
 * and a hollow circular center aperture centered on the Z axis.
 */
export function createGearGeometry(
  innerRadius: number,
  outerRadius: number,
  teethCount: number,
  toothDepth: number,
  thickness: number,
): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape()
  addToothedContour(shape, outerRadius, teethCount, toothDepth)

  if (innerRadius > 0.01) {
    shape.holes.push(createCircleHole(innerRadius))
  }

  const bevelT = Math.min(0.024, thickness * 0.16)
  const bevelS = Math.min(0.02, toothDepth * 0.16)

  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: thickness,
    bevelEnabled: true,
    bevelThickness: bevelT,
    bevelSize: bevelS,
    bevelSegments: 2,
    curveSegments: 64,
  })
  geometry.translate(0, 0, -thickness * 0.5)
  geometry.computeVertexNormals()
  return geometry
}

/**
 * Generates a skeletonized Swiss-style tourbillon wheel with crisp outer gear teeth,
 * a hollow inner aperture, and arched radial window cutouts leaving clean spokes.
 */
export function createSkeletonGearGeometry(
  innerRadius: number,
  outerRadius: number,
  teethCount: number,
  toothDepth: number,
  thickness: number,
  cutoutCount: number,
): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape()
  addToothedContour(shape, outerRadius, teethCount, toothDepth)

  if (innerRadius > 0.01) {
    shape.holes.push(createCircleHole(innerRadius))
  }

  const rootR = outerRadius - toothDepth
  const rimWidth = Math.max(0.11, (rootR - innerRadius) * 0.22)
  const holeInner = innerRadius + rimWidth
  const holeOuter = rootR - rimWidth

  if (cutoutCount > 0 && holeOuter - holeInner > 0.08) {
    const sector = (Math.PI * 2) / cutoutCount
    const spokeGapAngle = Math.min(sector * 0.26, 0.22)
    const arcSteps = 18

    for (let i = 0; i < cutoutCount; i++) {
      const startAngle = i * sector + spokeGapAngle * 0.5
      const endAngle = (i + 1) * sector - spokeGapAngle * 0.5
      if (endAngle <= startAngle) continue

      const hole = new THREE.Path()
      for (let s = 0; s <= arcSteps; s++) {
        const a = endAngle - (s / arcSteps) * (endAngle - startAngle)
        const x = Math.cos(a) * holeOuter
        const y = Math.sin(a) * holeOuter
        if (s === 0) hole.moveTo(x, y)
        else hole.lineTo(x, y)
      }
      for (let s = 0; s <= arcSteps; s++) {
        const a = startAngle + (s / arcSteps) * (endAngle - startAngle)
        hole.lineTo(Math.cos(a) * holeInner, Math.sin(a) * holeInner)
      }
      hole.closePath()
      shape.holes.push(hole)
    }
  }

  const bevelT = Math.min(0.022, thickness * 0.16)
  const bevelS = Math.min(0.018, toothDepth * 0.16)

  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: thickness,
    bevelEnabled: true,
    bevelThickness: bevelT,
    bevelSize: bevelS,
    bevelSegments: 2,
    curveSegments: 64,
  })
  geometry.translate(0, 0, -thickness * 0.5)
  geometry.computeVertexNormals()
  return geometry
}

/**
 * Generates a single beveled circular arc segment spanning `(2π / arcCount) - gapAngle`,
 * designed to be instanced or rotated `arcCount` times to form a segmented floating ring.
 */
export function createSegmentedArcGeometry(
  innerRadius: number,
  outerRadius: number,
  arcCount: number,
  gapAngle: number,
  thickness: number,
): THREE.ExtrudeGeometry {
  const span = Math.max(0.08, (Math.PI * 2) / Math.max(1, arcCount) - gapAngle)
  const halfSpan = span * 0.5
  const steps = 28

  const shape = new THREE.Shape()
  for (let i = 0; i <= steps; i++) {
    const a = -halfSpan + (i / steps) * span
    const x = Math.cos(a) * outerRadius
    const y = Math.sin(a) * outerRadius
    if (i === 0) shape.moveTo(x, y)
    else shape.lineTo(x, y)
  }
  for (let i = steps; i >= 0; i--) {
    const a = -halfSpan + (i / steps) * span
    shape.lineTo(Math.cos(a) * innerRadius, Math.sin(a) * innerRadius)
  }
  shape.closePath()

  const bevelT = Math.min(0.018, thickness * 0.16)
  const bevelS = Math.min(0.015, (outerRadius - innerRadius) * 0.12)

  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: thickness,
    bevelEnabled: true,
    bevelThickness: bevelT,
    bevelSize: bevelS,
    bevelSegments: 2,
    curveSegments: 32,
  })
  geometry.translate(0, 0, -thickness * 0.5)
  geometry.computeVertexNormals()
  return geometry
}

/**
 * Generates a solid hollow watch-case bezel ring with beveled edges centered on Z.
 */
export function createBezelRingGeometry(
  innerRadius: number,
  outerRadius: number,
  thickness: number,
): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape()
  shape.absarc(0, 0, outerRadius, 0, Math.PI * 2, false)
  shape.holes.push(createCircleHole(innerRadius))

  const bevelT = Math.min(0.036, thickness * 0.14)
  const bevelS = Math.min(0.03, (outerRadius - innerRadius) * 0.12)

  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: thickness,
    bevelEnabled: true,
    bevelThickness: bevelT,
    bevelSize: bevelS,
    bevelSegments: 3,
    curveSegments: 96,
  })
  geometry.translate(0, 0, -thickness * 0.5)
  geometry.computeVertexNormals()
  return geometry
}

/**
 * Generates a tapered skeletonized radial horological bridge bar oriented along +X
 * with an elongated central weight-relief slot and beveled metallic edges.
 */
export function createRadialBridgeGeometry(
  innerRadius: number,
  outerRadius: number,
  width: number,
  thickness: number,
): THREE.ExtrudeGeometry {
  const halfIn = width * 0.38
  const halfOut = width * 0.56
  const shape = new THREE.Shape()

  shape.moveTo(innerRadius, -halfIn)
  shape.lineTo(outerRadius, -halfOut)
  shape.lineTo(outerRadius, halfOut)
  shape.lineTo(innerRadius, halfIn)
  shape.closePath()

  const span = outerRadius - innerRadius
  if (span > 0.28) {
    const sIn = innerRadius + span * 0.2
    const sOut = outerRadius - span * 0.2
    const shIn = halfIn * 0.42
    const shOut = halfOut * 0.42
    const slot = new THREE.Path()
    slot.moveTo(sIn, shIn)
    slot.lineTo(sOut, shOut)
    slot.lineTo(sOut, -shOut)
    slot.lineTo(sIn, -shIn)
    slot.closePath()
    shape.holes.push(slot)
  }

  const bevelT = Math.min(0.014, thickness * 0.22)
  const bevelS = Math.min(0.012, width * 0.08)

  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: thickness,
    bevelEnabled: true,
    bevelThickness: bevelT,
    bevelSize: bevelS,
    bevelSegments: 2,
  })
  geometry.translate(0, 0, -thickness * 0.5)
  geometry.computeVertexNormals()
  return geometry
}
