import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import {
  HERO_AMBIENT_DUST_FRAGMENT_SHADER,
  HERO_AMBIENT_DUST_VERTEX_SHADER,
  HERO_CLOCK_INIT_POS_FRAGMENT_SHADER,
  HERO_CLOCK_INIT_VEL_FRAGMENT_SHADER,
  HERO_CLOCK_POSITION_FRAGMENT_SHADER,
  HERO_CLOCK_QUAD_VERTEX_SHADER,
  HERO_CLOCK_RENDER_FRAGMENT_SHADER,
  HERO_CLOCK_RENDER_VERTEX_SHADER,
  HERO_CLOCK_VELOCITY_FRAGMENT_SHADER,
} from '../shaders/heroClock'
import { audioEngine } from '../utils/audio'
import { createBlueprintTexture, type BlueprintVariant } from '../utils/blueprintTextures'
import { IS_MOBILE } from '../utils/deviceQuality'
import { experienceState, smoothstep } from '../utils/experienceState'
import {
  buildClockRandoms,
  buildClockSlots,
  formatLocalTime,
  HERO_CLOCK_TEX_SIZE_DESKTOP,
  HERO_CLOCK_TEX_SIZE_MOBILE,
  sampleClockGlyphCache,
  writeClockSlot,
  type ClockGlyphCache,
} from '../utils/heroClockGlyphs'

interface BlueprintFrameConfig {
  readonly id: string
  readonly textureUrl: string
  readonly variant: BlueprintVariant
  readonly width: number
  readonly height: number
  readonly basePosition: readonly [number, number, number]
  readonly baseRotation: readonly [number, number, number]
  readonly exitOffset: readonly [number, number, number]
  readonly exitRotation: readonly [number, number, number]
  readonly parallaxFactor: number
  readonly floatSeed: number
  readonly isCenter?: boolean
}

const FRAME_CONFIGS: readonly BlueprintFrameConfig[] = [
  {
    id: 'centerpiece',
    textureUrl: '/images/bp-03.webp',
    variant: 0,
    width: 4.6,
    height: 3.2,
    basePosition: [0, 0.14, -0.65],
    baseRotation: [0, 0, 0],
    exitOffset: [0, 0.2, -2.4],
    exitRotation: [0.06, 0, 0],
    parallaxFactor: 0.12,
    floatSeed: 0.4,
    isCenter: true,
  },
  {
    id: 'upper-left',
    textureUrl: '/images/bp-01.webp',
    variant: 1,
    width: 2.45,
    height: 1.82,
    basePosition: [-3.85, 1.38, 0.45],
    baseRotation: [0.06, 0.34, 0.02],
    exitOffset: [-3.9, 1.15, 1.4],
    exitRotation: [-0.08, 0.42, 0.1],
    parallaxFactor: 0.28,
    floatSeed: 1.7,
  },
  {
    id: 'lower-left',
    textureUrl: '/images/bp-02.webp',
    variant: 2,
    width: 2.3,
    height: 1.52,
    basePosition: [-3.4, -1.48, 1.15],
    baseRotation: [-0.07, 0.38, -0.025],
    exitOffset: [-3.7, -1.35, 1.9],
    exitRotation: [0.1, 0.46, -0.09],
    parallaxFactor: 0.42,
    floatSeed: 2.9,
  },
  {
    id: 'upper-right',
    textureUrl: '/images/bp-02.webp',
    variant: 2,
    width: 2.35,
    height: 1.56,
    basePosition: [3.75, 1.4, 0.72],
    baseRotation: [0.05, -0.35, -0.02],
    exitOffset: [3.9, 1.15, 1.55],
    exitRotation: [-0.07, -0.44, -0.1],
    parallaxFactor: 0.33,
    floatSeed: 4.1,
  },
  {
    id: 'lower-right',
    textureUrl: '/images/bp-01.webp',
    variant: 1,
    width: 2.4,
    height: 1.78,
    basePosition: [3.6, -1.42, 0.22],
    baseRotation: [-0.06, -0.32, 0.02],
    exitOffset: [3.7, -1.25, 1.6],
    exitRotation: [0.09, -0.4, 0.08],
    parallaxFactor: 0.24,
    floatSeed: 5.3,
  },
] as const

const FRAME_BAR_THICKNESS = 0.032
const FRAME_BAR_DEPTH = 0.068
const AMBIENT_DUST_COUNT = IS_MOBILE ? 75 : 120
const CLOCK_TEX_SIZE = IS_MOBILE ? HERO_CLOCK_TEX_SIZE_MOBILE : HERO_CLOCK_TEX_SIZE_DESKTOP
const CLOCK_PARTICLE_COUNT = CLOCK_TEX_SIZE * CLOCK_TEX_SIZE
const CLOCK_WORLD_Z = 1.65

/** Deterministic PRNG for reproducible layouts across StrictMode mounts */
function createSeededRandom(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function createClockSimTarget(
  size: number,
  textureType: THREE.TextureDataType,
): THREE.WebGLRenderTarget {
  return new THREE.WebGLRenderTarget(size, size, {
    type: textureType,
    format: THREE.RGBAFormat,
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
    wrapS: THREE.ClampToEdgeWrapping,
    wrapT: THREE.ClampToEdgeWrapping,
    depthBuffer: false,
    stencilBuffer: false,
    generateMipmaps: false,
  })
}

function isInteractiveTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false
  return Boolean(target.closest('button, a, dialog, input, select, textarea'))
}

interface BlueprintFrameProps {
  config: BlueprintFrameConfig
}

/**
 * Floating 3D gallery frame with procedural-fallback blueprint plane,
 * recessed brushed titanium backplate, and shared brushed rose-gold bezel.
 */
function BlueprintFrame({ config }: BlueprintFrameProps) {
  const groupRef = useRef<THREE.Group>(null)
  const { viewport } = useThree()

  const {
    textureUrl,
    variant,
    width,
    height,
    basePosition,
    baseRotation,
    exitOffset,
    exitRotation,
    parallaxFactor,
    floatSeed,
    isCenter = false,
  } = config

  const textureHandle = useMemo(
    () => createBlueprintTexture(textureUrl, variant, width / height),
    [textureUrl, variant, width, height],
  )

  const materials = useMemo(() => {
    const art = new THREE.MeshStandardMaterial({
      map: textureHandle.texture,
      roughness: 0.65,
      metalness: 0.12,
      emissive: new THREE.Color('#1A140F'),
      emissiveIntensity: isCenter ? 0.24 : 0.16,
      transparent: true,
      opacity: 1,
    })

    const metal = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#D49B6A'),
      metalness: 0.85,
      roughness: 0.25,
      transparent: true,
      opacity: 1,
    })

    const backplate = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#24272E'),
      metalness: 0.7,
      roughness: 0.45,
      transparent: true,
      opacity: 0.96,
    })

    return { art, metal, backplate }
  }, [textureHandle.texture, isCenter])

  useEffect(() => {
    return () => {
      materials.art.dispose()
      materials.metal.dispose()
      materials.backplate.dispose()
      textureHandle.dispose()
    }
  }, [materials, textureHandle])

  useFrame(({ clock }) => {
    const group = groupRef.current
    if (!group) return

    const sp = experienceState.scrollProgress
    const heroExit = smoothstep(0.015, 0.24, sp)
    const exitEase = heroExit * heroExit * (3 - 2 * heroExit)
    const opacity = 1 - smoothstep(0.04, 0.23, sp)

    const isPortrait = viewport.aspect < 1
    const responsiveX = isCenter
      ? 1
      : isPortrait
        ? 0.42
        : THREE.MathUtils.clamp(viewport.width / 11.4, 0.56, 1.06)
    const responsiveY = isCenter ? 1 : isPortrait ? 1.38 : 1
    const responsiveScale = isPortrait
      ? isCenter
        ? 0.65
        : 0.62
      : isCenter
        ? THREE.MathUtils.clamp(viewport.width / 9.2, 0.64, 1.0)
        : THREE.MathUtils.clamp(viewport.width / 10.6, 0.6, 1.0)

    const px = experienceState.dampedPointer.x
    const py = experienceState.dampedPointer.y
    const t = clock.getElapsedTime()
    const bobScale = experienceState.reducedMotion ? 0 : 1

    const floatY = Math.sin(t * 0.52 + floatSeed) * 0.065 * bobScale
    const floatX = Math.cos(t * 0.38 + floatSeed * 1.3) * 0.03 * bobScale
    const floatRotZ = Math.sin(t * 0.33 + floatSeed) * 0.008 * bobScale

    group.position.set(
      basePosition[0] * responsiveX + px * parallaxFactor + floatX + exitOffset[0] * exitEase,
      basePosition[1] * responsiveY + py * parallaxFactor * 0.65 + floatY + exitOffset[1] * exitEase,
      basePosition[2] + exitOffset[2] * exitEase,
    )

    group.rotation.set(
      baseRotation[0] - py * (isCenter ? 0.025 : 0.055) + exitRotation[0] * exitEase,
      baseRotation[1] + px * (isCenter ? 0.035 : 0.075) + exitRotation[1] * exitEase,
      baseRotation[2] + floatRotZ + exitRotation[2] * exitEase,
    )

    group.scale.setScalar(responsiveScale * (1 + exitEase * (isCenter ? 0.08 : 0.04)))

    materials.art.opacity = opacity
    materials.metal.opacity = opacity
    materials.backplate.opacity = opacity * 0.96
  })

  const halfW = width * 0.5
  const halfH = height * 0.5
  const barW = width + FRAME_BAR_THICKNESS * 2

  return (
    <group
      ref={groupRef}
      position={[basePosition[0], basePosition[1], basePosition[2]]}
      rotation={[baseRotation[0], baseRotation[1], baseRotation[2]]}
    >
      {/* Brushed titanium recessed backing plate */}
      <mesh position={[0, 0, -0.022]} material={materials.backplate}>
        <boxGeometry args={[width + 0.02, height + 0.02, 0.025]} />
      </mesh>

      {/* Technical blueprint plane */}
      <mesh position={[0, 0, 0.002]} material={materials.art}>
        <planeGeometry args={[width, height]} />
      </mesh>

      {/* 3D brushed rose-gold metallic bezel */}
      <mesh position={[0, halfH + FRAME_BAR_THICKNESS * 0.5, 0.008]} material={materials.metal}>
        <boxGeometry args={[barW, FRAME_BAR_THICKNESS, FRAME_BAR_DEPTH]} />
      </mesh>
      <mesh position={[0, -halfH - FRAME_BAR_THICKNESS * 0.5, 0.008]} material={materials.metal}>
        <boxGeometry args={[barW, FRAME_BAR_THICKNESS, FRAME_BAR_DEPTH]} />
      </mesh>
      <mesh position={[-halfW - FRAME_BAR_THICKNESS * 0.5, 0, 0.008]} material={materials.metal}>
        <boxGeometry args={[FRAME_BAR_THICKNESS, height, FRAME_BAR_DEPTH]} />
      </mesh>
      <mesh position={[halfW + FRAME_BAR_THICKNESS * 0.5, 0, 0.008]} material={materials.metal}>
        <boxGeometry args={[FRAME_BAR_THICKNESS, height, FRAME_BAR_DEPTH]} />
      </mesh>
    </group>
  )
}

/** Max ~120 barely perceptible slow-drifting ambient dust motes in deep space */
function HeroAmbientDust() {
  const { gl } = useThree()

  const geometry = useMemo(() => {
    const geo = new THREE.BufferGeometry()
    const positions = new Float32Array(AMBIENT_DUST_COUNT * 3)
    const seeds = new Float32Array(AMBIENT_DUST_COUNT * 4)
    const rand = createSeededRandom(20261223)

    for (let i = 0; i < AMBIENT_DUST_COUNT; i++) {
      positions[i * 3] = (rand() - 0.5) * 11.4
      positions[i * 3 + 1] = (rand() - 0.5) * 6.2
      positions[i * 3 + 2] = -2.2 + rand() * 3.8

      seeds[i * 4] = rand()
      seeds[i * 4 + 1] = rand()
      seeds[i * 4 + 2] = rand()
      seeds[i * 4 + 3] = rand()
    }

    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 4))
    return geo
  }, [])

  const material = useMemo(() => {
    return new THREE.ShaderMaterial({
      vertexShader: HERO_AMBIENT_DUST_VERTEX_SHADER,
      fragmentShader: HERO_AMBIENT_DUST_FRAGMENT_SHADER,
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: Math.min(gl.getPixelRatio(), 2) },
        uReducedMotion: { value: 0 },
        uOpacity: { value: 1 },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
  }, [gl])

  useEffect(() => {
    return () => {
      geometry.dispose()
      material.dispose()
    }
  }, [geometry, material])

  useFrame(({ clock }) => {
    const sp = experienceState.scrollProgress
    material.uniforms.uTime.value = clock.getElapsedTime()
    material.uniforms.uPixelRatio.value = Math.min(gl.getPixelRatio(), 2)
    material.uniforms.uReducedMotion.value = experienceState.reducedMotion ? 1 : 0
    material.uniforms.uOpacity.value = 1 - smoothstep(0.06, 0.24, sp)
  })

  return <points geometry={geometry} material={material} frustumCulled={false} />
}

/**
 * Live GPGPU particle digital clock (`HH:MM:SS`) displaying user's local time.
 * Fixed 8 slots ensure hours/minutes stay locked when only seconds update.
 */
function HeroDigitalClock() {
  const groupRef = useRef<THREE.Group>(null)
  const pointsRef = useRef<THREE.Points>(null)

  const { gl, camera, viewport } = useThree()

  const pingPongRef = useRef(0)
  const initializedRef = useRef(false)
  const wasVisibleRef = useRef(false)

  // Strict cursor/touch state (initialized off-screen so rest state is 100% razor-sharp)
  const pointerInsideRef = useRef(false)
  const mouseMovedThisFrameRef = useRef(false)
  const mouseNdcRef = useRef(new THREE.Vector2(-10, -10))
  const prevMouseNdcRef = useRef<THREE.Vector2 | null>(null)
  const mouseVelNdcRef = useRef(new THREE.Vector2(0, 0))
  const clockAudioPowerRef = useRef(0)

  const touchGestureRef = useRef<{
    active: boolean
    pointerId: number
    startX: number
    startY: number
    direction: 'none' | 'horizontal' | 'vertical'
  }>({
    active: false,
    pointerId: -1,
    startX: 0,
    startY: 0,
    direction: 'none',
  })

  const slots = useMemo(() => buildClockSlots(IS_MOBILE), [])
  const digitCount = slots[0].count
  const colonCount = slots[2].count

  const glyphCacheRef = useRef<ClockGlyphCache | null>(null)
  const lastTimeStrRef = useRef<string>('')

  const randoms = useMemo(() => buildClockRandoms(slots, CLOCK_PARTICLE_COUNT), [slots])

  // Target DataTexture backing the 8 fixed HH:MM:SS slots
  const targetData = useMemo(() => new Float32Array(CLOCK_PARTICLE_COUNT * 4), [])
  const targetTexture = useMemo(() => {
    const tex = new THREE.DataTexture(
      targetData,
      CLOCK_TEX_SIZE,
      CLOCK_TEX_SIZE,
      THREE.RGBAFormat,
      THREE.FloatType,
    )
    tex.minFilter = THREE.NearestFilter
    tex.magFilter = THREE.NearestFilter
    tex.wrapS = THREE.ClampToEdgeWrapping
    tex.wrapT = THREE.ClampToEdgeWrapping
    tex.generateMipmaps = false
    return tex
  }, [targetData])

  const randomTexture = useMemo(() => {
    const tex = new THREE.DataTexture(
      randoms,
      CLOCK_TEX_SIZE,
      CLOCK_TEX_SIZE,
      THREE.RGBAFormat,
      THREE.FloatType,
    )
    tex.minFilter = THREE.NearestFilter
    tex.magFilter = THREE.NearestFilter
    tex.wrapS = THREE.ClampToEdgeWrapping
    tex.wrapT = THREE.ClampToEdgeWrapping
    tex.generateMipmaps = false
    tex.needsUpdate = true
    return tex
  }, [randoms])

  // Initial synchronous glyph sample so frame 1 is immediately readable, then refresh after font load
  useEffect(() => {
    let cancelled = false

    const applyCache = (cache: ClockGlyphCache, forceAll: boolean) => {
      glyphCacheRef.current = cache
      const timeStr = formatLocalTime(new Date())
      for (const slot of slots) {
        if (forceAll || timeStr[slot.index] !== lastTimeStrRef.current[slot.index]) {
          const glyph = cache[timeStr[slot.index]] ?? cache['0']
          writeClockSlot(targetData, slot, glyph)
        }
      }
      lastTimeStrRef.current = timeStr
      targetTexture.needsUpdate = true
    }

    applyCache(sampleClockGlyphCache(digitCount, colonCount), true)

    if (document.fonts?.ready) {
      void document.fonts.ready.then(() => {
        if (cancelled) return
        applyCache(sampleClockGlyphCache(digitCount, colonCount), true)
      })
    }

    return () => {
      cancelled = true
    }
  }, [slots, digitCount, colonCount, targetData, targetTexture])

  // HalfFloatType on mobile (iOS Safari safe) or when Float FBOs are unsupported on desktop
  const simTextureType = useMemo<THREE.TextureDataType>(() => {
    if (IS_MOBILE) return THREE.HalfFloatType
    return gl.extensions.has('EXT_color_buffer_float') ? THREE.FloatType : THREE.HalfFloatType
  }, [gl])

  const gpgpu = useMemo(() => {
    const posTargets: [THREE.WebGLRenderTarget, THREE.WebGLRenderTarget] = [
      createClockSimTarget(CLOCK_TEX_SIZE, simTextureType),
      createClockSimTarget(CLOCK_TEX_SIZE, simTextureType),
    ]
    const velTargets: [THREE.WebGLRenderTarget, THREE.WebGLRenderTarget] = [
      createClockSimTarget(CLOCK_TEX_SIZE, simTextureType),
      createClockSimTarget(CLOCK_TEX_SIZE, simTextureType),
    ]

    const scene = new THREE.Scene()
    const orthoCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
    const quadGeo = new THREE.PlaneGeometry(2, 2)

    const initPosMat = new THREE.ShaderMaterial({
      vertexShader: HERO_CLOCK_QUAD_VERTEX_SHADER,
      fragmentShader: HERO_CLOCK_INIT_POS_FRAGMENT_SHADER,
      uniforms: {
        uTargetTex: { value: targetTexture },
      },
      depthTest: false,
      depthWrite: false,
    })

    const initVelMat = new THREE.ShaderMaterial({
      vertexShader: HERO_CLOCK_QUAD_VERTEX_SHADER,
      fragmentShader: HERO_CLOCK_INIT_VEL_FRAGMENT_SHADER,
      depthTest: false,
      depthWrite: false,
    })

    const velMat = new THREE.ShaderMaterial({
      vertexShader: HERO_CLOCK_QUAD_VERTEX_SHADER,
      fragmentShader: HERO_CLOCK_VELOCITY_FRAGMENT_SHADER,
      uniforms: {
        uPositionTex: { value: null },
        uVelocityTex: { value: null },
        uTargetTex: { value: targetTexture },
        uRandomTex: { value: randomTexture },
        uTime: { value: 0 },
        uDt: { value: 0.016 },
        uReducedMotion: { value: 0 },
        uMeshMVP: { value: new THREE.Matrix4() },
        uLocalRight: { value: new THREE.Vector3(1, 0, 0) },
        uLocalUp: { value: new THREE.Vector3(0, 1, 0) },
        uLocalFwd: { value: new THREE.Vector3(0, 0, -1) },
        uMouseNdc: { value: new THREE.Vector2(-10, -10) },
        uMouseVelNdc: { value: new THREE.Vector2(0, 0) },
        uAspect: { value: 16 / 9 },
      },
      depthTest: false,
      depthWrite: false,
    })

    const posMat = new THREE.ShaderMaterial({
      vertexShader: HERO_CLOCK_QUAD_VERTEX_SHADER,
      fragmentShader: HERO_CLOCK_POSITION_FRAGMENT_SHADER,
      uniforms: {
        uPositionTex: { value: null },
        uVelocityTex: { value: null },
        uTargetTex: { value: targetTexture },
        uDt: { value: 0.016 },
      },
      depthTest: false,
      depthWrite: false,
    })

    const quadMesh = new THREE.Mesh(quadGeo, initPosMat)
    scene.add(quadMesh)

    return {
      posTargets,
      velTargets,
      scene,
      orthoCam,
      quadGeo,
      quadMesh,
      initPosMat,
      initVelMat,
      velMat,
      posMat,
    }
  }, [simTextureType, targetTexture, randomTexture])

  const geometry = useMemo(() => {
    const geo = new THREE.BufferGeometry()
    const dummyPos = new Float32Array(CLOCK_PARTICLE_COUNT * 3)
    const simUvs = new Float32Array(CLOCK_PARTICLE_COUNT * 2)

    for (let y = 0; y < CLOCK_TEX_SIZE; y++) {
      for (let x = 0; x < CLOCK_TEX_SIZE; x++) {
        const idx = y * CLOCK_TEX_SIZE + x
        simUvs[idx * 2] = (x + 0.5) / CLOCK_TEX_SIZE
        simUvs[idx * 2 + 1] = (y + 0.5) / CLOCK_TEX_SIZE
      }
    }

    geo.setAttribute('position', new THREE.BufferAttribute(dummyPos, 3))
    geo.setAttribute('aSimUv', new THREE.BufferAttribute(simUvs, 2))
    geo.setAttribute('aRandom', new THREE.BufferAttribute(randoms, 4))
    return geo
  }, [randoms])

  const renderMaterial = useMemo(() => {
    return new THREE.ShaderMaterial({
      vertexShader: HERO_CLOCK_RENDER_VERTEX_SHADER,
      fragmentShader: HERO_CLOCK_RENDER_FRAGMENT_SHADER,
      uniforms: {
        uPositionTex: { value: gpgpu.posTargets[0].texture },
        uVelocityTex: { value: gpgpu.velTargets[0].texture },
        uTargetTex: { value: targetTexture },
        uPixelRatio: { value: Math.min(gl.getPixelRatio(), 2) },
        uPointSizeScale: { value: IS_MOBILE ? 1.25 : 1.0 },
        uHeroExit: { value: 0 },
        uSecondPhase: { value: 0 },
        uOpacity: { value: 1 },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.NormalBlending,
    })
  }, [gl, gpgpu, targetTexture])

  // Reusable math temporaries (zero per-frame allocations)
  const meshMvp = useMemo(() => new THREE.Matrix4(), [])
  const invRotMat3 = useMemo(() => new THREE.Matrix3(), [])
  const camRight = useMemo(() => new THREE.Vector3(), [])
  const camUp = useMemo(() => new THREE.Vector3(), [])
  const camFwd = useMemo(() => new THREE.Vector3(), [])
  const localRight = useMemo(() => new THREE.Vector3(1, 0, 0), [])
  const localUp = useMemo(() => new THREE.Vector3(0, 1, 0), [])
  const localFwd = useMemo(() => new THREE.Vector3(0, 0, -1), [])
  const cornerVec = useMemo(() => new THREE.Vector3(), [])

  // Strict pointer tracking + passive mobile horizontal-swipe support
  useEffect(() => {
    const clearPointer = () => {
      pointerInsideRef.current = false
      mouseMovedThisFrameRef.current = false
      prevMouseNdcRef.current = null
      mouseNdcRef.current.set(-10, -10)
    }

    const handlePointerEnter = () => {
      pointerInsideRef.current = true
    }

    const handlePointerDown = (event: PointerEvent) => {
      if (experienceState.scrollProgress >= 0.24) return
      if (isInteractiveTarget(event.target)) return
      if (event.pointerType === 'touch') {
        touchGestureRef.current = {
          active: true,
          pointerId: event.pointerId,
          startX: event.clientX,
          startY: event.clientY,
          direction: 'none',
        }
      }
    }

    const handlePointerMove = (event: PointerEvent) => {
      if (event.pointerType === 'touch') {
        const tg = touchGestureRef.current
        if (!tg.active || tg.pointerId !== event.pointerId) return
        if (experienceState.scrollProgress >= 0.24) return

        const totalDx = event.clientX - tg.startX
        const totalDy = event.clientY - tg.startY
        if (tg.direction === 'none' && (Math.abs(totalDx) > 8 || Math.abs(totalDy) > 8)) {
          tg.direction = Math.abs(totalDx) > Math.abs(totalDy) * 1.15 ? 'horizontal' : 'vertical'
        }

        if (tg.direction === 'horizontal') {
          pointerInsideRef.current = true
          const ndcX = (event.clientX / Math.max(1, window.innerWidth)) * 2 - 1
          const ndcY = -((event.clientY / Math.max(1, window.innerHeight)) * 2 - 1)
          mouseNdcRef.current.set(ndcX, ndcY)
          mouseMovedThisFrameRef.current = true
        }
        return
      }

      pointerInsideRef.current = true
      const ndcX = (event.clientX / Math.max(1, window.innerWidth)) * 2 - 1
      const ndcY = -((event.clientY / Math.max(1, window.innerHeight)) * 2 - 1)
      mouseNdcRef.current.set(ndcX, ndcY)
      mouseMovedThisFrameRef.current = true
    }

    const handlePointerUp = (event: PointerEvent) => {
      if (event.pointerType === 'touch' && touchGestureRef.current.pointerId === event.pointerId) {
        touchGestureRef.current.active = false
        touchGestureRef.current.pointerId = -1
        touchGestureRef.current.direction = 'none'
        clearPointer()
      }
    }

    document.addEventListener('pointerenter', handlePointerEnter)
    document.addEventListener('pointerleave', clearPointer)
    window.addEventListener('blur', clearPointer)
    window.addEventListener('pointerdown', handlePointerDown, { passive: true })
    window.addEventListener('pointermove', handlePointerMove, { passive: true })
    window.addEventListener('pointerup', handlePointerUp, { passive: true })
    window.addEventListener('pointercancel', handlePointerUp, { passive: true })

    return () => {
      document.removeEventListener('pointerenter', handlePointerEnter)
      document.removeEventListener('pointerleave', clearPointer)
      window.removeEventListener('blur', clearPointer)
      window.removeEventListener('pointerdown', handlePointerDown)
      window.removeEventListener('pointermove', handlePointerMove)
      window.removeEventListener('pointerup', handlePointerUp)
      window.removeEventListener('pointercancel', handlePointerUp)
      audioEngine.updateHeroSparkShimmer(0)
    }
  }, [])

  useEffect(() => {
    return () => {
      targetTexture.dispose()
      randomTexture.dispose()
      gpgpu.posTargets.forEach((rt) => rt.dispose())
      gpgpu.velTargets.forEach((rt) => rt.dispose())
      gpgpu.quadGeo.dispose()
      gpgpu.initPosMat.dispose()
      gpgpu.initVelMat.dispose()
      gpgpu.velMat.dispose()
      gpgpu.posMat.dispose()
      geometry.dispose()
      renderMaterial.dispose()
    }
  }, [targetTexture, randomTexture, gpgpu, geometry, renderMaterial])

  useFrame(({ clock }, rawDelta) => {
    const group = groupRef.current
    const points = pointsRef.current
    if (!group || !points) return

    const dt = Math.min(rawDelta, 0.033)
    const sp = experienceState.scrollProgress
    const isVisible = sp < 0.26

    group.visible = isVisible
    if (!isVisible) {
      wasVisibleRef.current = false
      prevMouseNdcRef.current = null
      mouseVelNdcRef.current.set(0, 0)
      mouseMovedThisFrameRef.current = false
      if (clockAudioPowerRef.current > 0) {
        clockAudioPowerRef.current = 0
        audioEngine.updateHeroSparkShimmer(0)
      }
      return
    }

    // Update ONLY changed character slots whenever local second ticks
    const nowDate = new Date()
    const timeStr = formatLocalTime(nowDate)
    const cache = glyphCacheRef.current
    if (cache && timeStr !== lastTimeStrRef.current) {
      let updatedAny = false
      for (const slot of slots) {
        if (timeStr[slot.index] !== lastTimeStrRef.current[slot.index]) {
          const glyph = cache[timeStr[slot.index]] ?? cache['0']
          writeClockSlot(targetData, slot, glyph)
          updatedAny = true
        }
      }
      lastTimeStrRef.current = timeStr
      if (updatedAny) {
        targetTexture.needsUpdate = true
      }
    }

    // Responsive positioning below CALIBRE title (fits all 8 HH:MM:SS chars cleanly on portrait)
    const isPortrait = viewport.aspect < 1
    const viewAspect = (camera as THREE.PerspectiveCamera).aspect || viewport.aspect
    const frustumWAtClock =
      2 *
      Math.tan(THREE.MathUtils.degToRad(((camera as THREE.PerspectiveCamera).fov || 42) * 0.5)) *
      Math.max(1.0, camera.position.z - CLOCK_WORLD_Z) *
      viewAspect
    const maxSafeScale = (frustumWAtClock * 0.84) / 3.65
    const desiredScale = isPortrait ? 0.68 : 1.0
    const clockScale = THREE.MathUtils.clamp(Math.min(desiredScale, maxSafeScale), 0.44, 1.05)

    group.position.set(0, isPortrait ? -0.92 : -1.15, CLOCK_WORLD_Z)
    group.scale.setScalar(clockScale)

    // Subtle parallax tilt matching the blueprint gallery
    const tiltScale = experienceState.reducedMotion ? 0 : 1
    group.rotation.x = -experienceState.dampedPointer.y * 0.04 * tiltScale
    group.rotation.y = experienceState.dampedPointer.x * 0.05 * tiltScale

    const prevTarget = gl.getRenderTarget()

    // Reset FBOs cleanly to exact glyph coordinates on first frame or Phase 1 re-entry
    if (!initializedRef.current || !wasVisibleRef.current) {
      initializedRef.current = true
      wasVisibleRef.current = true

      gpgpu.quadMesh.material = gpgpu.initPosMat
      gl.setRenderTarget(gpgpu.posTargets[0])
      gl.render(gpgpu.scene, gpgpu.orthoCam)
      gl.setRenderTarget(gpgpu.posTargets[1])
      gl.render(gpgpu.scene, gpgpu.orthoCam)

      gpgpu.quadMesh.material = gpgpu.initVelMat
      gl.setRenderTarget(gpgpu.velTargets[0])
      gl.render(gpgpu.scene, gpgpu.orthoCam)
      gl.setRenderTarget(gpgpu.velTargets[1])
      gl.render(gpgpu.scene, gpgpu.orthoCam)

      gl.setRenderTarget(prevTarget)
      pingPongRef.current = 0
      mouseVelNdcRef.current.set(0, 0)
      prevMouseNdcRef.current = null
      mouseMovedThisFrameRef.current = false
    }

    // Strict per-frame NDC velocity
    const touchBoost =
      touchGestureRef.current.active && touchGestureRef.current.direction === 'horizontal'
        ? 1.45
        : 1.0
    if (pointerInsideRef.current && mouseMovedThisFrameRef.current) {
      const mx = mouseNdcRef.current.x
      const my = mouseNdcRef.current.y
      const prev = prevMouseNdcRef.current
      if (prev) {
        const rawVx = THREE.MathUtils.clamp((mx - prev.x) * touchBoost, -0.35, 0.35)
        const rawVy = THREE.MathUtils.clamp((my - prev.y) * touchBoost, -0.35, 0.35)
        mouseVelNdcRef.current.set(rawVx, rawVy)
        prev.set(mx, my)
      } else {
        prevMouseNdcRef.current = new THREE.Vector2(mx, my)
        mouseVelNdcRef.current.set(0, 0)
      }
    } else {
      mouseVelNdcRef.current.multiplyScalar(0.75)
      if (mouseVelNdcRef.current.length() < 0.0004) {
        mouseVelNdcRef.current.set(0, 0)
      }
      if (!pointerInsideRef.current) {
        prevMouseNdcRef.current = null
      }
    }
    mouseMovedThisFrameRef.current = false

    // Compute local MVP & camera basis in the clock's local space
    group.updateMatrixWorld()
    points.updateMatrixWorld()
    camera.updateMatrixWorld()

    meshMvp
      .multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
      .multiply(points.matrixWorld)

    camera.matrixWorld.extractBasis(camRight, camUp, camFwd)
    invRotMat3.setFromMatrix4(points.matrixWorld).transpose()
    localRight.copy(camRight).applyMatrix3(invRotMat3).normalize()
    localUp.copy(camUp).applyMatrix3(invRotMat3).normalize()
    localFwd.copy(camFwd).applyMatrix3(invRotMat3).normalize()

    // Check if cursor sits inside screen-space clock bounding box (+ 0.12 NDC margin) for audio
    let insideClockBounds = false
    if (sp < 0.2 && pointerInsideRef.current) {
      let minX = Infinity
      let maxX = -Infinity
      let minY = Infinity
      let maxY = -Infinity
      for (const sx of [-1.82, 1.82]) {
        for (const sy of [-0.34, 0.34]) {
          cornerVec.set(sx, sy, 0).applyMatrix4(meshMvp)
          if (cornerVec.x < minX) minX = cornerVec.x
          if (cornerVec.x > maxX) maxX = cornerVec.x
          if (cornerVec.y < minY) minY = cornerVec.y
          if (cornerVec.y > maxY) maxY = cornerVec.y
        }
      }
      const margin = 0.12
      const mx = mouseNdcRef.current.x
      const my = mouseNdcRef.current.y
      insideClockBounds =
        mx >= minX - margin &&
        mx <= maxX + margin &&
        my >= minY - margin &&
        my <= maxY + margin
    }

    const rawPower = insideClockBounds
      ? THREE.MathUtils.clamp(mouseVelNdcRef.current.length() * 14.0, 0, 1)
      : 0
    clockAudioPowerRef.current =
      rawPower > clockAudioPowerRef.current
        ? THREE.MathUtils.lerp(clockAudioPowerRef.current, rawPower, 0.55)
        : clockAudioPowerRef.current * Math.exp(-7.0 * dt)
    if (sp < 0.2) {
      audioEngine.updateHeroSparkShimmer(clockAudioPowerRef.current)
    } else if (clockAudioPowerRef.current > 0) {
      clockAudioPowerRef.current = 0
      audioEngine.updateHeroSparkShimmer(0)
    }

    // Ping-pong GPGPU simulation passes
    const readIdx = pingPongRef.current
    const writeIdx = 1 - readIdx
    const posRead = gpgpu.posTargets[readIdx]
    const posWrite = gpgpu.posTargets[writeIdx]
    const velRead = gpgpu.velTargets[readIdx]
    const velWrite = gpgpu.velTargets[writeIdx]

    const vu = gpgpu.velMat.uniforms
    vu.uPositionTex.value = posRead.texture
    vu.uVelocityTex.value = velRead.texture
    vu.uTime.value = clock.getElapsedTime()
    vu.uDt.value = dt
    vu.uReducedMotion.value = experienceState.reducedMotion ? 1 : 0
    vu.uMeshMVP.value.copy(meshMvp)
    vu.uLocalRight.value.copy(localRight)
    vu.uLocalUp.value.copy(localUp)
    vu.uLocalFwd.value.copy(localFwd)
    vu.uMouseNdc.value.copy(mouseNdcRef.current)
    vu.uMouseVelNdc.value.copy(mouseVelNdcRef.current)
    vu.uAspect.value = viewAspect

    gpgpu.quadMesh.material = gpgpu.velMat
    gl.setRenderTarget(velWrite)
    gl.render(gpgpu.scene, gpgpu.orthoCam)

    const puSim = gpgpu.posMat.uniforms
    puSim.uPositionTex.value = posRead.texture
    puSim.uVelocityTex.value = velWrite.texture
    puSim.uDt.value = dt

    gpgpu.quadMesh.material = gpgpu.posMat
    gl.setRenderTarget(posWrite)
    gl.render(gpgpu.scene, gpgpu.orthoCam)

    gl.setRenderTarget(prevTarget)
    pingPongRef.current = writeIdx

    const ru = renderMaterial.uniforms
    ru.uPositionTex.value = posWrite.texture
    ru.uVelocityTex.value = velWrite.texture
    ru.uPixelRatio.value = Math.min(gl.getPixelRatio(), 2)
    ru.uHeroExit.value = smoothstep(0.08, 0.24, sp)
    ru.uSecondPhase.value = nowDate.getMilliseconds() / 1000
    ru.uOpacity.value = 1 - smoothstep(0.08, 0.24, sp)
  })

  return (
    <group ref={groupRef} position={[0, -1.15, CLOCK_WORLD_Z]} name="hero-digital-clock">
      <points
        ref={pointsRef}
        geometry={geometry}
        material={renderMaterial}
        frustumCulled={false}
      />
    </group>
  )
}

export function HeroScene() {
  const groupRef = useRef<THREE.Group>(null)

  useFrame(() => {
    if (groupRef.current) {
      groupRef.current.visible = experienceState.scrollProgress < 0.28
    }
  })

  return (
    <group ref={groupRef} name="hero-scene">
      {FRAME_CONFIGS.map((config) => (
        <BlueprintFrame key={config.id} config={config} />
      ))}
      <HeroAmbientDust />
      <HeroDigitalClock />
    </group>
  )
}
