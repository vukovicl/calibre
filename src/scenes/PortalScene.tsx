import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import {
  PORTAL_DUST_FRAGMENT_SHADER,
  PORTAL_DUST_VERTEX_SHADER,
  PORTAL_GLOW_FRAGMENT_SHADER,
  PORTAL_GLOW_VERTEX_SHADER,
} from '../shaders/portalAtmosphere'
import { audioEngine } from '../utils/audio'
import { IS_MOBILE } from '../utils/deviceQuality'
import { experienceState } from '../utils/experienceState'
import {
  createBezelRingGeometry,
  createGearGeometry,
  createRadialBridgeGeometry,
  createSegmentedArcGeometry,
  createSkeletonGearGeometry,
} from '../utils/gearGeometry'
import {
  createBrushedMetalTexture,
  createMainplateTexture,
} from '../utils/portalTextures'

const PORTAL_WORLD_Z = -8.2
const DUST_COUNT = IS_MOBILE ? 800 : 1600

const LAYER_SPEEDS: readonly number[] = [
  0.035, // Layer 1: Outer watch bezel (z = +2.0)
  -0.085, // Layer 2: Titanium gear 64T (z = -0.3)
  0.125, // Layer 3: Rose-gold skeleton wheel 56T (z = -2.7)
  -0.16, // Layer 4: Titanium gear 52T + rose-gold arcs (z = -5.2)
  0.21, // Layer 5: Rose-gold skeleton wheel 48T + Ti collar (z = -7.8)
  -0.27, // Layer 6: Titanium gear 44T + copper arcs (z = -10.4)
  0.38, // Layer 7: High-speed tourbillon wheel 40T (z = -12.6)
  -0.48, // Layer 8: Deep aperture copper gear 36T (z = -14.0)
] as const

const ARC_FOUR = Array.from({ length: 4 }, (_, i) => i)
const ARC_THREE = Array.from({ length: 3 }, (_, i) => i)

/** Deterministic PRNG for reproducible dust & micro-details across StrictMode mounts */
function createSeededRandom(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * Generates wide astrolabe / blueprint line segments spanning beyond 16:9 & ultrawide viewports.
 */
function createAstrolabeGeometry(): THREE.BufferGeometry {
  const verts: number[] = []
  const pushSeg = (x1: number, y1: number, z1: number, x2: number, y2: number, z2: number) => {
    verts.push(x1, y1, z1, x2, y2, z2)
  }

  // Dashed concentric technical arcs at large radii
  const arcConfigs: Array<[number, number, number]> = [
    [4.65, 96, 0.7],
    [6.4, 120, 0.55],
    [8.8, 144, 0.62],
  ]
  for (const [r, segs, duty] of arcConfigs) {
    const step = (Math.PI * 2) / segs
    for (let i = 0; i < segs; i++) {
      if (i % 2 === 1 && duty < 0.7) continue
      const a0 = i * step
      const a1 = a0 + step * duty
      pushSeg(Math.cos(a0) * r, Math.sin(a0) * r, 0, Math.cos(a1) * r, Math.sin(a1) * r, 0)
    }
  }

  // Long diagonal & cardinal calibration crosshairs
  const angles = [0, Math.PI / 4, Math.PI / 2, (3 * Math.PI) / 4]
  for (const a of angles) {
    const inner = 3.95
    const outer = 10.6
    for (const sign of [-1, 1]) {
      pushSeg(
        Math.cos(a) * inner * sign,
        Math.sin(a) * inner * sign,
        0,
        Math.cos(a) * outer * sign,
        Math.sin(a) * outer * sign,
        0,
      )
    }
  }

  // Degree tick marks along radius 5.35
  const tickCount = 72
  for (let i = 0; i < tickCount; i++) {
    const a = (i / tickCount) * Math.PI * 2
    const major = i % 6 === 0
    const r0 = major ? 5.15 : 5.26
    const r1 = major ? 5.55 : 5.44
    pushSeg(Math.cos(a) * r0, Math.sin(a) * r0, 0, Math.cos(a) * r1, Math.sin(a) * r1, 0)
  }

  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3))
  return geo
}

/**
 * Phase 3 (0.50 - 0.75, overlap entry 0.44 -> 0.58): 03 PORTAL —
 * Haute horlogerie concentric mechanical tunnel with full-viewport flanking
 * mainplate, shadow-lit satellite gears, astrolabe grid, brushed metal textures,
 * instanced 120 bezel ticks, blued-steel/gold slotted screws, ruby jewel chatons,
 * sculpted radial bridges, asymmetric warm rim lighting, and wide gold dust parallax.
 */
export function PortalScene() {
  const groupRef = useRef<THREE.Group>(null)
  const layerRefs = useRef<Array<THREE.Group | null>>([])
  const leftFlankRef = useRef<THREE.Group>(null)
  const rightFlankRef = useRef<THREE.Group>(null)
  const satRefs = useRef<Array<THREE.Mesh | null>>([])
  const astrolabeRef = useRef<THREE.LineSegments>(null)
  const bridgeGroupRef = useRef<THREE.Group>(null)

  const tickInstRef = useRef<THREE.InstancedMesh>(null)
  const hourInstRef = useRef<THREE.InstancedMesh>(null)
  const bluedScrewInstRef = useRef<THREE.InstancedMesh>(null)
  const bluedSlotInstRef = useRef<THREE.InstancedMesh>(null)
  const goldScrewInstRef = useRef<THREE.InstancedMesh>(null)
  const goldSlotInstRef = useRef<THREE.InstancedMesh>(null)
  const rubyInstRef = useRef<THREE.InstancedMesh>(null)
  const chatonInstRef = useRef<THREE.InstancedMesh>(null)

  const lightKeyRef = useRef<THREE.PointLight>(null)
  const lightRimRef = useRef<THREE.PointLight>(null)
  const lightCoreRef = useRef<THREE.PointLight>(null)
  const lightLeftFlankRef = useRef<THREE.PointLight>(null)
  const lightRightFlankRef = useRef<THREE.PointLight>(null)

  const prevScrollRef = useRef<number>(experienceState.scrollProgress)
  const scrollBoostRef = useRef<number>(0)
  const rotAccumRef = useRef<number>(0)

  const { gl, viewport } = useThree()

  const textures = useMemo(() => {
    const brushed = createBrushedMetalTexture()
    const mainplate = createMainplateTexture()
    return { brushed, mainplate }
  }, [])

  const materials = useMemo(() => {
    const titanium = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#1E2026'),
      metalness: 0.9,
      roughness: 0.34,
      roughnessMap: textures.brushed,
      bumpMap: textures.brushed,
      bumpScale: 0.015,
      transparent: true,
      opacity: 0,
    })

    const satelliteTitanium = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#16181F'),
      metalness: 0.9,
      roughness: 0.36,
      roughnessMap: textures.brushed,
      bumpMap: textures.brushed,
      bumpScale: 0.014,
      transparent: true,
      opacity: 0,
    })

    const roseGold = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#D49B6A'),
      metalness: 0.95,
      roughness: 0.17,
      roughnessMap: textures.brushed,
      bumpMap: textures.brushed,
      bumpScale: 0.01,
      transparent: true,
      opacity: 0,
    })

    const copper = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#B86B43'),
      metalness: 0.92,
      roughness: 0.24,
      roughnessMap: textures.brushed,
      bumpMap: textures.brushed,
      bumpScale: 0.012,
      transparent: true,
      opacity: 0,
    })

    const bluedSteel = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#2D4F7C'),
      metalness: 0.92,
      roughness: 0.18,
      transparent: true,
      opacity: 0,
    })

    const screwSlot = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#0A0B0E'),
      metalness: 0.45,
      roughness: 0.72,
      transparent: true,
      opacity: 0,
    })

    const ruby = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#9B1B3A'),
      metalness: 0.2,
      roughness: 0.08,
      emissive: new THREE.Color('#5A081E'),
      emissiveIntensity: 0.65,
      transparent: true,
      opacity: 0,
    })

    const mainplate = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#1A1C22'),
      map: textures.mainplate,
      bumpMap: textures.mainplate,
      bumpScale: 0.012,
      metalness: 0.82,
      roughness: 0.44,
      transparent: true,
      opacity: 0,
    })

    const astrolabe = new THREE.LineBasicMaterial({
      color: new THREE.Color('#D49B6A'),
      transparent: true,
      opacity: 0,
      depthWrite: false,
    })

    return {
      titanium,
      satelliteTitanium,
      roseGold,
      copper,
      bluedSteel,
      screwSlot,
      ruby,
      mainplate,
      astrolabe,
    }
  }, [textures])

  const geometries = useMemo(() => {
    // Full-viewport backdrop & astrolabe blueprint network
    const mainplate = new THREE.RingGeometry(3.55, 22, 96)
    const astrolabe = createAstrolabeGeometry()

    // Layer 1: Massive outer watch bezel + chapter ring + instanced markers
    const bezel = createBezelRingGeometry(2.78, 3.94, 0.54)
    const chapterRing = createBezelRingGeometry(2.72, 2.86, 0.58)
    const fineTick = new THREE.BoxGeometry(0.016, 0.14, 0.036)
    const hourBaton = new THREE.BoxGeometry(0.068, 0.34, 0.085)

    // Layer 2-8: Sharper haute horlogerie toothed & skeleton gears (36T - 64T)
    const gear2 = createGearGeometry(2.38, 3.38, 64, 0.15, 0.26)
    const collar2 = createBezelRingGeometry(2.36, 2.48, 0.3)
    const gear3 = createSkeletonGearGeometry(2.08, 3.04, 56, 0.14, 0.18, 6)
    const gear4 = createGearGeometry(1.82, 2.68, 52, 0.13, 0.22)
    const arc4 = createSegmentedArcGeometry(1.86, 2.24, 4, 0.36, 0.16)
    const gear5 = createSkeletonGearGeometry(1.54, 2.34, 48, 0.12, 0.2, 5)
    const collar5 = createBezelRingGeometry(1.52, 1.66, 0.24)
    const gear6 = createGearGeometry(1.3, 2.02, 44, 0.11, 0.18)
    const arc6 = createSegmentedArcGeometry(1.86, 2.12, 3, 0.52, 0.14)
    const gear7 = createSkeletonGearGeometry(1.04, 1.72, 40, 0.1, 0.14, 3)
    const gear8 = createGearGeometry(0.86, 1.38, 36, 0.085, 0.14)

    // 4 sculpted radial skeleton bridges anchoring Layer 1 -> Layer 2
    const bridge = createRadialBridgeGeometry(2.26, 3.16, 0.34, 0.12)

    // Instanced horological micro-hardware: slotted screws, ruby jewels & gold chatons
    const screwHead = new THREE.CylinderGeometry(0.068, 0.068, 0.045, 20)
    screwHead.rotateX(Math.PI * 0.5)
    const screwSlotBar = new THREE.BoxGeometry(0.118, 0.018, 0.022)
    const rubyGeo = new THREE.CylinderGeometry(0.062, 0.052, 0.048, 20)
    rubyGeo.rotateX(Math.PI * 0.5)
    const chatonGeo = new THREE.TorusGeometry(0.074, 0.018, 12, 24)

    // Flanking satellite gears (left & right in half-shadow)
    const satLarge = createSkeletonGearGeometry(0.95, 2.55, 48, 0.14, 0.22, 6)
    const satMed = createGearGeometry(0.75, 1.92, 40, 0.12, 0.18)
    const satSmall = createSkeletonGearGeometry(0.45, 1.32, 32, 0.095, 0.16, 5)

    // Deep atmospheric core glow plane
    const glowPlane = new THREE.PlaneGeometry(7.8, 7.8)

    return {
      mainplate,
      astrolabe,
      bezel,
      chapterRing,
      fineTick,
      hourBaton,
      gear2,
      collar2,
      gear3,
      gear4,
      arc4,
      gear5,
      collar5,
      gear6,
      arc6,
      gear7,
      gear8,
      bridge,
      screwHead,
      screwSlotBar,
      rubyGeo,
      chatonGeo,
      satLarge,
      satMed,
      satSmall,
      glowPlane,
    }
  }, [])

  // Populate static InstancedMesh transforms once on mount
  useEffect(() => {
    const dummy = new THREE.Object3D()

    // 120 precision engraved bezel graduations
    const tickMesh = tickInstRef.current
    if (tickMesh) {
      for (let i = 0; i < 120; i++) {
        const angle = (i / 120) * Math.PI * 2
        const isMajor = i % 10 === 0
        const isMid = i % 2 === 0
        const r = 3.04
        dummy.position.set(Math.sin(angle) * r, Math.cos(angle) * r, 0.285)
        dummy.rotation.set(0, 0, -angle)
        dummy.scale.set(isMajor ? 1.45 : 1, isMajor ? 1.45 : isMid ? 1.0 : 0.62, 1)
        dummy.updateMatrix()
        tickMesh.setMatrixAt(i, dummy.matrix)
      }
      tickMesh.instanceMatrix.needsUpdate = true
    }

    // 16 applied rose-gold hour markers (double gold batons at 12, 3, 6, and 9)
    const hourMesh = hourInstRef.current
    if (hourMesh) {
      let idx = 0
      for (let h = 0; h < 12; h++) {
        const angle = (h / 12) * Math.PI * 2
        const isCardinal = h % 3 === 0
        const r = 3.32
        const cx = Math.sin(angle) * r
        const cy = Math.cos(angle) * r

        if (isCardinal) {
          for (const offset of [-0.072, 0.072]) {
            dummy.position.set(
              cx + Math.cos(angle) * offset,
              cy - Math.sin(angle) * offset,
              0.3,
            )
            dummy.rotation.set(0, 0, -angle)
            dummy.scale.set(1, 1.08, 1)
            dummy.updateMatrix()
            hourMesh.setMatrixAt(idx++, dummy.matrix)
          }
        } else {
          dummy.position.set(cx, cy, 0.3)
          dummy.rotation.set(0, 0, -angle)
          dummy.scale.set(1, 1, 1)
          dummy.updateMatrix()
          hourMesh.setMatrixAt(idx++, dummy.matrix)
        }
      }
      hourMesh.instanceMatrix.needsUpdate = true
    }

    // 12 thermally blued steel slotted screws along Layer 1 outer bezel ring
    const bScrew = bluedScrewInstRef.current
    const bSlot = bluedSlotInstRef.current
    if (bScrew && bSlot) {
      for (let i = 0; i < 12; i++) {
        const angle = (i / 12) * Math.PI * 2 + Math.PI / 12
        const r = 3.68
        const x = Math.cos(angle) * r
        const y = Math.sin(angle) * r
        dummy.position.set(x, y, 0.3)
        dummy.rotation.set(0, 0, angle * 1.3 + 0.4)
        dummy.scale.setScalar(1)
        dummy.updateMatrix()
        bScrew.setMatrixAt(i, dummy.matrix)

        dummy.position.set(x, y, 0.322)
        dummy.updateMatrix()
        bSlot.setMatrixAt(i, dummy.matrix)
      }
      bScrew.instanceMatrix.needsUpdate = true
      bSlot.instanceMatrix.needsUpdate = true
    }

    // 10 polished gold slotted screws on bridge anchors & inner bezel collar
    const gScrew = goldScrewInstRef.current
    const gSlot = goldSlotInstRef.current
    if (gScrew && gSlot) {
      for (let i = 0; i < 10; i++) {
        const angle = (i / 10) * Math.PI * 2
        const r = 2.94
        const x = Math.cos(angle) * r
        const y = Math.sin(angle) * r
        dummy.position.set(x, y, 0.295)
        dummy.rotation.set(0, 0, angle * 1.7 + 0.2)
        dummy.scale.setScalar(0.88)
        dummy.updateMatrix()
        gScrew.setMatrixAt(i, dummy.matrix)

        dummy.position.set(x, y, 0.315)
        dummy.updateMatrix()
        gSlot.setMatrixAt(i, dummy.matrix)
      }
      gScrew.instanceMatrix.needsUpdate = true
      gSlot.instanceMatrix.needsUpdate = true
    }

    // 8 synthetic ruby jewel bearings in gold chatons on the radial bridge ring
    const rubyMesh = rubyInstRef.current
    const chatonMesh = chatonInstRef.current
    if (rubyMesh && chatonMesh) {
      for (let i = 0; i < 8; i++) {
        const angle = (i / 8) * Math.PI * 2 + Math.PI / 8
        const r = i % 2 === 0 ? 2.42 : 3.04
        const x = Math.cos(angle) * r
        const y = Math.sin(angle) * r
        dummy.position.set(x, y, 0.082)
        dummy.rotation.set(0, 0, 0)
        dummy.scale.setScalar(1)
        dummy.updateMatrix()
        rubyMesh.setMatrixAt(i, dummy.matrix)

        dummy.position.set(x, y, 0.084)
        dummy.updateMatrix()
        chatonMesh.setMatrixAt(i, dummy.matrix)
      }
      rubyMesh.instanceMatrix.needsUpdate = true
      chatonMesh.instanceMatrix.needsUpdate = true
    }
  }, [])

  // Full-viewport micro-dust particle cloud (1,600 motes spanning full 16:9 / ultrawide width)
  const dustGeometry = useMemo(() => {
    const geo = new THREE.BufferGeometry()
    const positions = new Float32Array(DUST_COUNT * 3)
    const seeds = new Float32Array(DUST_COUNT * 4)
    const colorMix = new Float32Array(DUST_COUNT)
    const rand = createSeededRandom(30302026)

    for (let i = 0; i < DUST_COUNT; i++) {
      // 45% inside portal tunnel core, 55% spread widely across full viewport wings
      const inCore = i < DUST_COUNT * 0.45
      if (inCore) {
        const angle = rand() * Math.PI * 2
        const radius = 0.42 + Math.pow(rand(), 0.78) * 2.95
        positions[i * 3] = Math.cos(angle) * radius
        positions[i * 3 + 1] = Math.sin(angle) * radius
      } else {
        positions[i * 3] = (rand() - 0.5) * 21.0
        positions[i * 3 + 1] = (rand() - 0.5) * 11.6
      }
      positions[i * 3 + 2] = -14.2 + rand() * 17.4

      seeds[i * 4] = rand()
      seeds[i * 4 + 1] = 0.48 + rand() * 1.12
      seeds[i * 4 + 2] = (rand() - 0.5) * 2
      seeds[i * 4 + 3] = 0.35 + rand() * 1.25

      colorMix[i] = rand()
    }

    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 4))
    geo.setAttribute('aColorMix', new THREE.BufferAttribute(colorMix, 1))
    return geo
  }, [])

  const glowMaterial = useMemo(() => {
    return new THREE.ShaderMaterial({
      vertexShader: PORTAL_GLOW_VERTEX_SHADER,
      fragmentShader: PORTAL_GLOW_FRAGMENT_SHADER,
      uniforms: {
        uTime: { value: 0 },
        uOpacity: { value: 0 },
        uFlashBoost: { value: 0 },
        uReducedMotion: { value: 0 },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
  }, [])

  const dustMaterial = useMemo(() => {
    return new THREE.ShaderMaterial({
      vertexShader: PORTAL_DUST_VERTEX_SHADER,
      fragmentShader: PORTAL_DUST_FRAGMENT_SHADER,
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: Math.min(gl.getPixelRatio(), 2) },
        uScrollBoost: { value: 0 },
        uReducedMotion: { value: 0 },
        uOpacity: { value: 0 },
        uPointer: { value: new THREE.Vector2(0, 0) },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
  }, [gl])

  useEffect(() => {
    return () => {
      audioEngine.updatePortalScroll(0, 0)
      textures.brushed.dispose()
      textures.mainplate.dispose()
      Object.values(materials).forEach((m) => m.dispose())
      Object.values(geometries).forEach((g) => g.dispose())
      dustGeometry.dispose()
      glowMaterial.dispose()
      dustMaterial.dispose()
    }
  }, [textures, materials, geometries, dustGeometry, glowMaterial, dustMaterial])

  useFrame(({ clock }, rawDelta) => {
    const group = groupRef.current
    if (!group) return

    const delta = Math.min(rawDelta, 0.05)
    const sp = experienceState.scrollProgress
    const enterT = THREE.MathUtils.smoothstep(sp, 0.44, 0.58)
    const leaveT = 1 - THREE.MathUtils.smoothstep(sp, 0.76, 0.82)
    const visibility = enterT * leaveT
    const isVisible = sp >= 0.44 && visibility > 0.002

    // Flanking architecture parts outward and fades out as camera dives deeper into the tunnel
    const diveOut = THREE.MathUtils.smoothstep(sp, 0.6, 0.7)
    const sideVisibility = enterT * (1 - diveOut)

    group.visible = isVisible
    if (!isVisible) {
      audioEngine.updatePortalScroll(0, 0)
      prevScrollRef.current = sp
      if (lightKeyRef.current) lightKeyRef.current.intensity = 0
      if (lightRimRef.current) lightRimRef.current.intensity = 0
      if (lightCoreRef.current) lightCoreRef.current.intensity = 0
      if (lightLeftFlankRef.current) lightLeftFlankRef.current.intensity = 0
      if (lightRightFlankRef.current) lightRightFlankRef.current.intensity = 0
      return
    }

    // Gradual emergence from depth: rings push forward (-6 -> 0) and settle
    // Portrait scales down (~0.72) & offsets Z so the full bezel fits within mobile width
    const isPortrait = viewport.aspect < 1
    const portraitScale = isPortrait
      ? THREE.MathUtils.clamp(viewport.aspect * 1.15, 0.56, 0.72)
      : 1.0
    const zOffset = THREE.MathUtils.lerp(-6.0, 0.0, enterT) - (isPortrait ? 2.0 : 0.0)
    const portalScale = THREE.MathUtils.lerp(1.25, 1.0, enterT) * portraitScale
    group.position.z = PORTAL_WORLD_Z + zOffset
    group.scale.setScalar(portalScale)

    const t = clock.getElapsedTime()
    const motionScale = experienceState.reducedMotion ? 0.15 : 1.0

    // Scroll-velocity rotation boost
    const instantVel = Math.abs(sp - prevScrollRef.current) / Math.max(0.001, delta)
    prevScrollRef.current = sp
    const rawBoost = Math.min(
      2.2,
      Math.abs(experienceState.scrollVelocity) * 0.045 + instantVel * 1.4,
    )
    scrollBoostRef.current = THREE.MathUtils.damp(scrollBoostRef.current, rawBoost, 6, delta)
    const speedMultiplier = 1 + scrollBoostRef.current * 2.5
    audioEngine.updatePortalScroll(scrollBoostRef.current / 2.2, visibility)

    // Synchronize central material opacity
    materials.titanium.opacity = visibility
    materials.roseGold.opacity = visibility
    materials.copper.opacity = visibility
    materials.bluedSteel.opacity = visibility
    materials.screwSlot.opacity = visibility
    materials.ruby.opacity = visibility

    // Synchronize flanking architecture opacity
    materials.satelliteTitanium.opacity = sideVisibility * 0.96
    materials.mainplate.opacity = sideVisibility * 0.92
    materials.astrolabe.opacity = sideVisibility * 0.24

    // Slide flanking satellite gears inward on entry, then part outward on deep tunnel dive
    const flankSpread = (1 - enterT) * 1.8 + diveOut * 3.8
    if (leftFlankRef.current) {
      leftFlankRef.current.position.x = -flankSpread
      leftFlankRef.current.visible = sideVisibility > 0.005
    }
    if (rightFlankRef.current) {
      rightFlankRef.current.position.x = flankSpread
      rightFlankRef.current.visible = sideVisibility > 0.005
    }

    // Rotate 8 central concentric layers in alternating directions
    for (let i = 0; i < LAYER_SPEEDS.length; i++) {
      const layer = layerRefs.current[i]
      if (!layer) continue
      layer.rotation.z += delta * LAYER_SPEEDS[i] * speedMultiplier * motionScale
    }

    // Slowly counter-rotate sculpted radial bridge ring and track telemetry angle
    const bridgeDelta = delta * 0.025 * speedMultiplier * motionScale
    rotAccumRef.current = ((rotAccumRef.current + Math.abs(bridgeDelta * 6.5)) % (Math.PI * 2))
    experienceState.portalRotationDeg = (rotAccumRef.current * 180) / Math.PI
    if (bridgeGroupRef.current) {
      bridgeGroupRef.current.rotation.z += bridgeDelta
    }

    // Rotate 6 flanking satellite gears slowly in opposite directions
    const satSpeeds = [0.055, -0.08, 0.11, -0.05, 0.075, -0.105]
    for (let i = 0; i < satSpeeds.length; i++) {
      const sat = satRefs.current[i]
      if (sat) sat.rotation.z += delta * satSpeeds[i] * speedMultiplier * motionScale
    }

    // Slowly rotate the wide blueprint / astrolabe line grid
    if (astrolabeRef.current) {
      astrolabeRef.current.rotation.z -= delta * 0.014 * motionScale
    }

    // Intensify deep white-gold core as camera approaches Phase 4 transition
    const flashBoost = THREE.MathUtils.smoothstep(sp, 0.67, 0.745)

    glowMaterial.uniforms.uTime.value = t
    glowMaterial.uniforms.uOpacity.value = visibility * (0.85 + flashBoost * 0.15)
    glowMaterial.uniforms.uFlashBoost.value = flashBoost
    glowMaterial.uniforms.uReducedMotion.value = experienceState.reducedMotion ? 1 : 0

    dustMaterial.uniforms.uTime.value = t
    dustMaterial.uniforms.uPixelRatio.value = Math.min(gl.getPixelRatio(), 2)
    dustMaterial.uniforms.uScrollBoost.value = scrollBoostRef.current
    dustMaterial.uniforms.uReducedMotion.value = experienceState.reducedMotion ? 1 : 0
    dustMaterial.uniforms.uOpacity.value = visibility * 0.85
    dustMaterial.uniforms.uPointer.value.set(
      experienceState.dampedPointer.x,
      experienceState.dampedPointer.y,
    )

    // Asymmetric warm contrast lighting across teeth, screws & satellite inner edges
    if (lightKeyRef.current) lightKeyRef.current.intensity = 34 * visibility
    if (lightRimRef.current) lightRimRef.current.intensity = 28 * visibility
    if (lightCoreRef.current) {
      lightCoreRef.current.intensity = (36 + flashBoost * 60) * visibility
    }
    if (lightLeftFlankRef.current) lightLeftFlankRef.current.intensity = 18 * sideVisibility
    if (lightRightFlankRef.current) lightRightFlankRef.current.intensity = 18 * sideVisibility
  })

  return (
    <group ref={groupRef} position={[0, 0, PORTAL_WORLD_Z]} name="portal-scene" visible={false}>
      {/* Asymmetric warm key/rim lights highlighting bevels, screws & tooth edges */}
      <pointLight
        ref={lightKeyRef}
        position={[4.6, 3.6, 2.4]}
        intensity={0}
        distance={24}
        decay={2}
        color="#F8E2C4"
      />
      <pointLight
        ref={lightRimRef}
        position={[-4.4, -3.2, -5.0]}
        intensity={0}
        distance={22}
        decay={2}
        color="#D49B6A"
      />
      <pointLight
        ref={lightCoreRef}
        position={[0, 0.3, -13.6]}
        intensity={0}
        distance={24}
        decay={1.8}
        color="#FFF4E0"
      />
      {/* Subtle warm copper inner-edge rim accents for flanking satellite gears */}
      <pointLight
        ref={lightLeftFlankRef}
        position={[-3.9, 0.6, 1.8]}
        intensity={0}
        distance={14}
        decay={2}
        color="#B86B43"
      />
      <pointLight
        ref={lightRightFlankRef}
        position={[3.9, -0.6, 1.8]}
        intensity={0}
        distance={14}
        decay={2}
        color="#B86B43"
      />

      {/* Full-viewport dark titanium mainplate backdrop with Côtes de Genève engraving */}
      <mesh position={[0, 0, 1.45]} geometry={geometries.mainplate} material={materials.mainplate} />

      {/* Wide rotating blueprint / astrolabe calibration lines */}
      <lineSegments
        ref={astrolabeRef}
        position={[0, 0, 1.6]}
        geometry={geometries.astrolabe}
        material={materials.astrolabe}
      />

      {/* Satellite gears: 3 discreet top/bottom on mobile, 6 wide left/right flanks on desktop */}
      {IS_MOBILE ? (
        <group>
          <mesh
            ref={(n) => {
              satRefs.current[0] = n
            }}
            position={[0, 4.9, 0.6]}
            geometry={geometries.satLarge}
            material={materials.satelliteTitanium}
          />
          <mesh
            ref={(n) => {
              satRefs.current[1] = n
            }}
            position={[-2.1, -4.8, -0.7]}
            geometry={geometries.satMed}
            material={materials.satelliteTitanium}
          />
          <mesh
            ref={(n) => {
              satRefs.current[2] = n
            }}
            position={[2.2, -5.0, -1.6]}
            geometry={geometries.satSmall}
            material={materials.copper}
          />
        </group>
      ) : (
        <>
          <group ref={leftFlankRef}>
            <mesh
              ref={(n) => {
                satRefs.current[0] = n
              }}
              position={[-6.0, 1.65, 0.65]}
              geometry={geometries.satLarge}
              material={materials.satelliteTitanium}
            />
            <mesh
              ref={(n) => {
                satRefs.current[1] = n
              }}
              position={[-7.65, -1.85, -0.8]}
              geometry={geometries.satMed}
              material={materials.satelliteTitanium}
            />
            <mesh
              ref={(n) => {
                satRefs.current[2] = n
              }}
              position={[-5.35, -2.35, -1.9]}
              geometry={geometries.satSmall}
              material={materials.copper}
            />
          </group>

          <group ref={rightFlankRef}>
            <mesh
              ref={(n) => {
                satRefs.current[3] = n
              }}
              position={[6.15, -1.55, 0.72]}
              geometry={geometries.satLarge}
              material={materials.satelliteTitanium}
            />
            <mesh
              ref={(n) => {
                satRefs.current[4] = n
              }}
              position={[7.7, 1.9, -0.65]}
              geometry={geometries.satMed}
              material={materials.satelliteTitanium}
            />
            <mesh
              ref={(n) => {
                satRefs.current[5] = n
              }}
              position={[5.45, 2.35, -1.85]}
              geometry={geometries.satSmall}
              material={materials.copper}
            />
          </group>
        </>
      )}

      {/* Layer 1 (z = +2.0): Massive watch bezel with 120 ticks, cardinal doubles & slotted screws */}
      <group
        ref={(node) => {
          layerRefs.current[0] = node
        }}
        position={[0, 0, 2.0]}
      >
        <mesh geometry={geometries.bezel} material={materials.titanium} />
        <mesh geometry={geometries.chapterRing} material={materials.copper} />

        <instancedMesh
          ref={tickInstRef}
          args={[geometries.fineTick, materials.copper, 120]}
        />
        <instancedMesh
          ref={hourInstRef}
          args={[geometries.hourBaton, materials.roseGold, 16]}
        />
        <instancedMesh
          ref={bluedScrewInstRef}
          args={[geometries.screwHead, materials.bluedSteel, 12]}
        />
        <instancedMesh
          ref={bluedSlotInstRef}
          args={[geometries.screwSlotBar, materials.screwSlot, 12]}
        />
        <instancedMesh
          ref={goldScrewInstRef}
          args={[geometries.screwHead, materials.roseGold, 10]}
        />
        <instancedMesh
          ref={goldSlotInstRef}
          args={[geometries.screwSlotBar, materials.screwSlot, 10]}
        />
      </group>

      {/* Sculpted radial skeleton bridge ring (z = +0.85) with 8 synthetic ruby chatons */}
      <group ref={bridgeGroupRef} position={[0, 0, 0.85]}>
        {ARC_FOUR.map((i) => (
          <mesh
            key={`bridge-${i}`}
            geometry={geometries.bridge}
            material={materials.roseGold}
            rotation={[0, 0, (i * Math.PI) / 2 + Math.PI / 4]}
          />
        ))}
        <instancedMesh
          ref={rubyInstRef}
          args={[geometries.rubyGeo, materials.ruby, 8]}
        />
        <instancedMesh
          ref={chatonInstRef}
          args={[geometries.chatonGeo, materials.roseGold, 8]}
        />
      </group>

      {/* Layer 2 (z = -0.3): Dark brushed titanium gear 64T + rose-gold inner collar */}
      <group
        ref={(node) => {
          layerRefs.current[1] = node
        }}
        position={[0, 0, -0.3]}
      >
        <mesh geometry={geometries.gear2} material={materials.titanium} />
        <mesh geometry={geometries.collar2} material={materials.roseGold} />
      </group>

      {/* Layer 3 (z = -2.7): Polished rose-gold skeleton wheel 56T */}
      <group
        ref={(node) => {
          layerRefs.current[2] = node
        }}
        position={[0, 0, -2.7]}
      >
        <mesh geometry={geometries.gear3} material={materials.roseGold} />
      </group>

      {/* Layer 4 (z = -5.2): Titanium gear 52T + 4 floating rose-gold arc bridges */}
      <group
        ref={(node) => {
          layerRefs.current[3] = node
        }}
        position={[0, 0, -5.2]}
      >
        <mesh geometry={geometries.gear4} material={materials.titanium} />
        {ARC_FOUR.map((i) => (
          <mesh
            key={`arc4-${i}`}
            geometry={geometries.arc4}
            material={materials.roseGold}
            position={[0, 0, 0.22]}
            rotation={[0, 0, (i * Math.PI) / 2]}
          />
        ))}
      </group>

      {/* Layer 5 (z = -7.8): Rose-gold skeleton wheel 48T + titanium collar */}
      <group
        ref={(node) => {
          layerRefs.current[4] = node
        }}
        position={[0, 0, -7.8]}
      >
        <mesh geometry={geometries.gear5} material={materials.roseGold} />
        <mesh geometry={geometries.collar5} material={materials.titanium} />
      </group>

      {/* Layer 6 (z = -10.4): Titanium gear 44T + 3 copper outer arc brackets */}
      <group
        ref={(node) => {
          layerRefs.current[5] = node
        }}
        position={[0, 0, -10.4]}
      >
        <mesh geometry={geometries.gear6} material={materials.titanium} />
        {ARC_THREE.map((i) => (
          <mesh
            key={`arc6-${i}`}
            geometry={geometries.arc6}
            material={materials.copper}
            position={[0, 0, 0.16]}
            rotation={[0, 0, (i * Math.PI * 2) / 3]}
          />
        ))}
      </group>

      {/* Layer 7 (z = -12.6): High-speed inner tourbillon wheel 40T */}
      <group
        ref={(node) => {
          layerRefs.current[6] = node
        }}
        position={[0, 0, -12.6]}
      >
        <mesh geometry={geometries.gear7} material={materials.roseGold} />
      </group>

      {/* Layer 8 (z = -14.0): Deep aperture copper gear 36T */}
      <group
        ref={(node) => {
          layerRefs.current[7] = node
        }}
        position={[0, 0, -14.0]}
      >
        <mesh geometry={geometries.gear8} material={materials.copper} />
      </group>

      {/* Central white-gold volumetric portal glow in deep depth */}
      <mesh position={[0, 0, -14.6]} geometry={geometries.glowPlane} material={glowMaterial} />

      {/* Full-viewport cloud of 1,600 floating metallic dust motes with mouse parallax */}
      <points geometry={dustGeometry} material={dustMaterial} frustumCulled={false} />
    </group>
  )
}
