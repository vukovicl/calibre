import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import gsap from 'gsap'
import * as THREE from 'three'
import {
  GPGPU_INIT_POS_FRAGMENT_SHADER,
  GPGPU_INIT_VEL_FRAGMENT_SHADER,
  GPGPU_POSITION_FRAGMENT_SHADER,
  GPGPU_QUAD_VERTEX_SHADER,
  GPGPU_VELOCITY_FRAGMENT_SHADER,
} from '../shaders/anatomyGpgpu'
import {
  ANATOMY_BACKDROP_FRAGMENT_SHADER,
  ANATOMY_BACKDROP_VERTEX_SHADER,
  ANATOMY_BOKEH_DUST_FRAGMENT_SHADER,
  ANATOMY_BOKEH_DUST_VERTEX_SHADER,
  ANATOMY_FLOOR_FRAGMENT_SHADER,
  ANATOMY_FLOOR_VERTEX_SHADER,
  ANATOMY_PARTICLES_FRAGMENT_SHADER,
  ANATOMY_PARTICLES_VERTEX_SHADER,
  ANATOMY_VITRINE_FRAGMENT_SHADER,
  ANATOMY_VITRINE_VERTEX_SHADER,
} from '../shaders/anatomyParticles'
import {
  ANATOMY_TEX_SIZE,
  generateAnatomySculptures,
} from '../utils/anatomySculptures'
import { audioEngine } from '../utils/audio'
import { IS_MOBILE } from '../utils/deviceQuality'
import {
  dismissAnatomySwipeHint,
  experienceState,
  smoothstep,
  subscribeAnatomyModel,
} from '../utils/experienceState'

const ANATOMY_WORLD_Z = -28.5
const BACKDROP_LOCAL_Z = -3.8
const BOKEH_DUST_COUNT = IS_MOBILE ? 150 : 300
const SIM_TEX_SIZE = IS_MOBILE ? 96 : ANATOMY_TEX_SIZE // 9,216 mobile / 25,600 desktop
const PARTICLE_COUNT = SIM_TEX_SIZE * SIM_TEX_SIZE
const MAX_PITCH = Math.PI / 6 // ±30° vertical tilt clamp

/** Deterministic PRNG for reproducible bokeh dust motes across StrictMode mounts */
function createSeededRandom(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function isInteractiveTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false
  return Boolean(target.closest('button, a, dialog, input, select, textarea'))
}

function createPositionDataTexture(positions: Float32Array, size: number): THREE.DataTexture {
  const count = size * size
  const data = new Float32Array(count * 4)
  for (let i = 0; i < count; i++) {
    data[i * 4] = positions[i * 3]
    data[i * 4 + 1] = positions[i * 3 + 1]
    data[i * 4 + 2] = positions[i * 3 + 2]
    data[i * 4 + 3] = 1
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.FloatType)
  tex.minFilter = THREE.NearestFilter
  tex.magFilter = THREE.NearestFilter
  tex.wrapS = THREE.ClampToEdgeWrapping
  tex.wrapT = THREE.ClampToEdgeWrapping
  tex.generateMipmaps = false
  tex.needsUpdate = true
  return tex
}

function createRandomDataTexture(
  randoms: Float32Array,
  hairspringMask: Float32Array,
  size: number,
): THREE.DataTexture {
  const count = size * size
  const data = new Float32Array(count * 4)
  for (let i = 0; i < count; i++) {
    data[i * 4] = randoms[i * 4]         // x: color / stiffness seed
    data[i * 4 + 1] = randoms[i * 4 + 1] // y: size / variance seed
    data[i * 4 + 2] = randoms[i * 4 + 2] // z: morph stagger
    data[i * 4 + 3] = hairspringMask[i]  // w: 1.0 for Balance Wheel hairspring
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.FloatType)
  tex.minFilter = THREE.NearestFilter
  tex.magFilter = THREE.NearestFilter
  tex.wrapS = THREE.ClampToEdgeWrapping
  tex.wrapT = THREE.ClampToEdgeWrapping
  tex.generateMipmaps = false
  tex.needsUpdate = true
  return tex
}

function createSimRenderTarget(size: number): THREE.WebGLRenderTarget {
  return new THREE.WebGLRenderTarget(size, size, {
    type: THREE.HalfFloatType,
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

/**
 * Phase 4 (0.75 - 1.00): 04 ANATOMY — local-space GPGPU ping-pong FBO particle simulation
 * (160×160 = 25,600 desktop / 100×100 = 10,000 mobile). Solid & readable at rest with zero
 * drift/fall/bloom; responds strictly to active mouse velocity inside the canvas.
 */
export function ParticlesScene() {
  const groupRef = useRef<THREE.Group>(null)
  const sculptureGroupRef = useRef<THREE.Group>(null)
  const pointsRef = useRef<THREE.Points>(null)
  const backdropMeshRef = useRef<THREE.Mesh>(null)
  const floorMeshRef = useRef<THREE.Mesh>(null)
  const vitrineMeshRef = useRef<THREE.Mesh>(null)

  const morphStateRef = useRef({ t: 0, balanceWeight: 0 })
  const currentModelRef = useRef<number>(experienceState.anatomyModel)
  const tweenRef = useRef<gsap.core.Tween | null>(null)
  const balanceTweenRef = useRef<gsap.core.Tween | null>(null)

  // Ping-pong & visibility reset state
  const pingPongRef = useRef(0)
  const initializedRef = useRef(false)
  const wasVisibleRef = useRef(false)

  // Strict cursor tracking (initialized far off-screen, active ONLY on real movement)
  const pointerInsideRef = useRef(false)
  const mouseMovedThisFrameRef = useRef(false)
  const mouseNdcRef = useRef(new THREE.Vector2(-10, -10))
  const prevMouseNdcRef = useRef<THREE.Vector2 | null>(null)
  const mouseVelNdcRef = useRef(new THREE.Vector2(0, 0))

  // Touch horizontal-swipe discrimination (never blocks vertical scroll)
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

  // Grab-to-rotate state with physical inertia and ±30° pitch clamp
  const dragRef = useRef({
    active: false,
    pointerId: -1,
    lastX: 0,
    lastY: 0,
    rotY: 0,
    rotX: 0.08,
    velY: 0,
    velX: 0,
    hoveringCanvas: false,
    lastInteractTime: -10,
  })

  const { gl, camera, viewport } = useThree()

  // Reusable math temporaries (zero per-frame allocations)
  const meshMvp = useMemo(() => new THREE.Matrix4(), [])
  const invRotMat3 = useMemo(() => new THREE.Matrix3(), [])
  const camRight = useMemo(() => new THREE.Vector3(), [])
  const camUp = useMemo(() => new THREE.Vector3(), [])
  const camFwd = useMemo(() => new THREE.Vector3(), [])
  const localRight = useMemo(() => new THREE.Vector3(1, 0, 0), [])
  const localUp = useMemo(() => new THREE.Vector3(0, 1, 0), [])
  const localFwd = useMemo(() => new THREE.Vector3(0, 0, -1), [])

  // Procedural sculpture coordinate sets normalized strictly inside max radius 1.65
  const sculptures = useMemo(() => generateAnatomySculptures(PARTICLE_COUNT), [])

  // GPU DataTextures for rest targets and randoms/hairspring mask
  const dataTextures = useMemo(() => {
    const targets: readonly [THREE.DataTexture, THREE.DataTexture, THREE.DataTexture] = [
      createPositionDataTexture(sculptures.positions[0], SIM_TEX_SIZE),
      createPositionDataTexture(sculptures.positions[1], SIM_TEX_SIZE),
      createPositionDataTexture(sculptures.positions[2], SIM_TEX_SIZE),
    ]
    const randoms = createRandomDataTexture(
      sculptures.randoms,
      sculptures.hairspringMask,
      SIM_TEX_SIZE,
    )
    return { targets, randoms }
  }, [sculptures])

  // Ping-pong HalfFloat WebGLRenderTargets & offscreen orthographic quad
  const gpgpu = useMemo(() => {
    const posTargets: [THREE.WebGLRenderTarget, THREE.WebGLRenderTarget] = [
      createSimRenderTarget(SIM_TEX_SIZE),
      createSimRenderTarget(SIM_TEX_SIZE),
    ]
    const velTargets: [THREE.WebGLRenderTarget, THREE.WebGLRenderTarget] = [
      createSimRenderTarget(SIM_TEX_SIZE),
      createSimRenderTarget(SIM_TEX_SIZE),
    ]

    const scene = new THREE.Scene()
    const orthoCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
    const quadGeo = new THREE.PlaneGeometry(2, 2)

    const initPosMat = new THREE.ShaderMaterial({
      vertexShader: GPGPU_QUAD_VERTEX_SHADER,
      fragmentShader: GPGPU_INIT_POS_FRAGMENT_SHADER,
      uniforms: {
        uTargetA: { value: dataTextures.targets[0] },
      },
      depthTest: false,
      depthWrite: false,
    })

    const initVelMat = new THREE.ShaderMaterial({
      vertexShader: GPGPU_QUAD_VERTEX_SHADER,
      fragmentShader: GPGPU_INIT_VEL_FRAGMENT_SHADER,
      depthTest: false,
      depthWrite: false,
    })

    const velMat = new THREE.ShaderMaterial({
      vertexShader: GPGPU_QUAD_VERTEX_SHADER,
      fragmentShader: GPGPU_VELOCITY_FRAGMENT_SHADER,
      uniforms: {
        uPositionTex: { value: null },
        uVelocityTex: { value: null },
        uTargetA: { value: dataTextures.targets[0] },
        uTargetB: { value: dataTextures.targets[0] },
        uRandomTex: { value: dataTextures.randoms },
        uMorphProgress: { value: 0 },
        uBalanceWeight: { value: 0 },
        uTime: { value: 0 },
        uDt: { value: 0.016 },
        uReducedMotion: { value: 0 },
        uMeshMVP: { value: new THREE.Matrix4() },
        uLocalRight: { value: new THREE.Vector3(1, 0, 0) },
        uLocalUp: { value: new THREE.Vector3(0, 1, 0) },
        uLocalFwd: { value: new THREE.Vector3(0, 0, -1) },
        uMouseNdc: { value: new THREE.Vector2(-10, -10) },
        uMouseVelNdc: { value: new THREE.Vector2(0, 0) },
        uIsDragging: { value: 0 },
        uAspect: { value: 16 / 9 },
      },
      depthTest: false,
      depthWrite: false,
    })

    const posMat = new THREE.ShaderMaterial({
      vertexShader: GPGPU_QUAD_VERTEX_SHADER,
      fragmentShader: GPGPU_POSITION_FRAGMENT_SHADER,
      uniforms: {
        uPositionTex: { value: null },
        uVelocityTex: { value: null },
        uTargetA: { value: dataTextures.targets[0] },
        uTargetB: { value: dataTextures.targets[0] },
        uRandomTex: { value: dataTextures.randoms },
        uMorphProgress: { value: 0 },
        uBalanceWeight: { value: 0 },
        uTime: { value: 0 },
        uReducedMotion: { value: 0 },
        uDt: { value: 0.016 },
      },
      depthTest: false,
      depthWrite: false,
    })

    const quadMesh = new THREE.Mesh(quadGeo, initPosMat)
    scene.add(quadMesh)

    return { posTargets, velTargets, scene, orthoCam, quadGeo, quadMesh, initPosMat, initVelMat, velMat, posMat }
  }, [dataTextures])

  // Render geometry referencing the FBO texels via aSimUv
  const geometries = useMemo(() => {
    const sculpture = new THREE.BufferGeometry()
    const dummyPos = new Float32Array(PARTICLE_COUNT * 3)
    const simUvs = new Float32Array(PARTICLE_COUNT * 2)

    for (let y = 0; y < SIM_TEX_SIZE; y++) {
      for (let x = 0; x < SIM_TEX_SIZE; x++) {
        const idx = y * SIM_TEX_SIZE + x
        simUvs[idx * 2] = (x + 0.5) / SIM_TEX_SIZE
        simUvs[idx * 2 + 1] = (y + 0.5) / SIM_TEX_SIZE
      }
    }

    sculpture.setAttribute('position', new THREE.BufferAttribute(dummyPos, 3))
    sculpture.setAttribute('aSimUv', new THREE.BufferAttribute(simUvs, 2))
    sculpture.setAttribute('aRandom', new THREE.BufferAttribute(sculptures.randoms, 4))

    const bokehDust = new THREE.BufferGeometry()
    const bPos = new Float32Array(BOKEH_DUST_COUNT * 3)
    const bSeed = new Float32Array(BOKEH_DUST_COUNT * 4)
    const rand = createSeededRandom(40992026)
    for (let i = 0; i < BOKEH_DUST_COUNT; i++) {
      bPos[i * 3] = (rand() - 0.5) * 10.6
      bPos[i * 3 + 1] = (rand() - 0.5) * 6.2
      bPos[i * 3 + 2] = -2.8 + rand() * 4.6

      bSeed[i * 4] = rand()
      bSeed[i * 4 + 1] = rand()
      bSeed[i * 4 + 2] = rand()
      bSeed[i * 4 + 3] = rand()
    }
    bokehDust.setAttribute('position', new THREE.BufferAttribute(bPos, 3))
    bokehDust.setAttribute('aSeed', new THREE.BufferAttribute(bSeed, 4))

    const backdrop = new THREE.PlaneGeometry(1, 1)
    const floor = new THREE.PlaneGeometry(12.2, 12.2)
    const vitrine = new THREE.CylinderGeometry(2.25, 2.25, 4.2, 64, 1, true)

    return { sculpture, bokehDust, backdrop, floor, vitrine }
  }, [sculptures])

  const particlesMaterial = useMemo(() => {
    return new THREE.ShaderMaterial({
      vertexShader: ANATOMY_PARTICLES_VERTEX_SHADER,
      fragmentShader: ANATOMY_PARTICLES_FRAGMENT_SHADER,
      uniforms: {
        uPositionTex: { value: gpgpu.posTargets[0].texture },
        uVelocityTex: { value: gpgpu.velTargets[0].texture },
        uTargetA: { value: dataTextures.targets[0] },
        uTargetB: { value: dataTextures.targets[0] },
        uMorphProgress: { value: 0 },
        uPixelRatio: { value: Math.min(gl.getPixelRatio(), 2) },
        uPointSizeScale: { value: IS_MOBILE ? 1.35 : 1.0 },
        uOpacity: { value: 0 },
        uFocusZ: { value: 6.0 },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.NormalBlending,
    })
  }, [gl, gpgpu, dataTextures])

  const vitrineMaterial = useMemo(() => {
    return new THREE.ShaderMaterial({
      vertexShader: ANATOMY_VITRINE_VERTEX_SHADER,
      fragmentShader: ANATOMY_VITRINE_FRAGMENT_SHADER,
      uniforms: {
        uOpacity: { value: 0 },
      },
      transparent: true,
      depthWrite: false,
      side: THREE.FrontSide,
    })
  }, [])

  const backdropMaterial = useMemo(() => {
    return new THREE.ShaderMaterial({
      vertexShader: ANATOMY_BACKDROP_VERTEX_SHADER,
      fragmentShader: ANATOMY_BACKDROP_FRAGMENT_SHADER,
      uniforms: {
        uTime: { value: 0 },
        uOpacity: { value: 0 },
        uReducedMotion: { value: 0 },
        uPlaneAspect: { value: 16 / 9 },
      },
      transparent: true,
      depthWrite: false,
    })
  }, [])

  const bokehDustMaterial = useMemo(() => {
    return new THREE.ShaderMaterial({
      vertexShader: ANATOMY_BOKEH_DUST_VERTEX_SHADER,
      fragmentShader: ANATOMY_BOKEH_DUST_FRAGMENT_SHADER,
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: Math.min(gl.getPixelRatio(), 2) },
        uReducedMotion: { value: 0 },
        uOpacity: { value: 0 },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
  }, [gl])

  const floorMaterial = useMemo(() => {
    return new THREE.ShaderMaterial({
      vertexShader: ANATOMY_FLOOR_VERTEX_SHADER,
      fragmentShader: ANATOMY_FLOOR_FRAGMENT_SHADER,
      uniforms: {
        uTime: { value: 0 },
        uOpacity: { value: 0 },
      },
      transparent: true,
      depthWrite: false,
    })
  }, [])

  // GSAP morphing between the 3 DataTexture rest targets (driven through GPGPU physics)
  useEffect(() => {
    const unsubscribe = subscribeAnatomyModel((nextIndex) => {
      const prevIdx = currentModelRef.current
      const prevTex =
        morphStateRef.current.t > 0.5
          ? gpgpu.velMat.uniforms.uTargetB.value
          : dataTextures.targets[prevIdx]
      const nextTex = dataTextures.targets[nextIndex]
      currentModelRef.current = nextIndex

      gpgpu.velMat.uniforms.uTargetA.value = prevTex
      gpgpu.velMat.uniforms.uTargetB.value = nextTex
      gpgpu.posMat.uniforms.uTargetA.value = prevTex
      gpgpu.posMat.uniforms.uTargetB.value = nextTex
      particlesMaterial.uniforms.uTargetA.value = prevTex
      particlesMaterial.uniforms.uTargetB.value = nextTex

      tweenRef.current?.kill()
      balanceTweenRef.current?.kill()

      morphStateRef.current.t = 0
      gpgpu.velMat.uniforms.uMorphProgress.value = 0
      gpgpu.posMat.uniforms.uMorphProgress.value = 0
      particlesMaterial.uniforms.uMorphProgress.value = 0

      const duration = experienceState.reducedMotion ? 0.35 : 1.6
      tweenRef.current = gsap.to(morphStateRef.current, {
        t: 1,
        duration,
        ease: 'power2.inOut',
        onUpdate: () => {
          gpgpu.velMat.uniforms.uMorphProgress.value = morphStateRef.current.t
          gpgpu.posMat.uniforms.uMorphProgress.value = morphStateRef.current.t
          particlesMaterial.uniforms.uMorphProgress.value = morphStateRef.current.t
        },
      })

      audioEngine.playMorphWhoosh()

      balanceTweenRef.current = gsap.to(morphStateRef.current, {
        balanceWeight: nextIndex === 2 ? 1 : 0,
        duration: Math.max(0.25, duration * 0.65),
        ease: 'power2.inOut',
        onUpdate: () => {
          gpgpu.velMat.uniforms.uBalanceWeight.value = morphStateRef.current.balanceWeight
          gpgpu.posMat.uniforms.uBalanceWeight.value = morphStateRef.current.balanceWeight
        },
      })
    })

    return () => {
      unsubscribe()
      tweenRef.current?.kill()
      balanceTweenRef.current?.kill()
    }
  }, [dataTextures, gpgpu, particlesMaterial])

  // Strict pointer entry/leave, movement & grab-to-rotate handlers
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
      if (experienceState.scrollProgress < 0.74) return
      if (isInteractiveTarget(event.target)) return

      // On touch devices, track gesture direction passively so vertical scroll never locks
      if (event.pointerType === 'touch') {
        touchGestureRef.current = {
          active: true,
          pointerId: event.pointerId,
          startX: event.clientX,
          startY: event.clientY,
          direction: 'none',
        }
        return
      }

      const drag = dragRef.current
      drag.active = true
      drag.pointerId = event.pointerId
      drag.lastX = event.clientX
      drag.lastY = event.clientY
      drag.velX = 0
      drag.velY = 0
      drag.lastInteractTime = performance.now() * 0.001
      document.body.style.cursor = 'grabbing'
    }

    const handlePointerMove = (event: PointerEvent) => {
      if (event.pointerType === 'touch') {
        const tg = touchGestureRef.current
        if (!tg.active || tg.pointerId !== event.pointerId) return
        if (experienceState.scrollProgress < 0.74) return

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
          dismissAnatomySwipeHint()
        }
        return
      }

      const drag = dragRef.current
      drag.hoveringCanvas = !isInteractiveTarget(event.target)

      pointerInsideRef.current = true
      const ndcX = (event.clientX / Math.max(1, window.innerWidth)) * 2 - 1
      const ndcY = -((event.clientY / Math.max(1, window.innerHeight)) * 2 - 1)
      mouseNdcRef.current.set(ndcX, ndcY)
      mouseMovedThisFrameRef.current = true

      if (drag.active && drag.pointerId === event.pointerId) {
        const dx = event.clientX - drag.lastX
        const dy = event.clientY - drag.lastY
        drag.lastX = event.clientX
        drag.lastY = event.clientY

        drag.rotY += dx * 0.0068
        drag.rotX = THREE.MathUtils.clamp(drag.rotX + dy * 0.0052, -MAX_PITCH, MAX_PITCH)
        drag.velY = dx * 0.16
        drag.velX = dy * 0.12
        drag.lastInteractTime = performance.now() * 0.001
      }
    }

    const handlePointerUp = (event: PointerEvent) => {
      if (event.pointerType === 'touch') {
        if (touchGestureRef.current.pointerId === event.pointerId) {
          touchGestureRef.current.active = false
          touchGestureRef.current.pointerId = -1
          touchGestureRef.current.direction = 'none'
          clearPointer()
        }
        return
      }

      if (dragRef.current.pointerId === event.pointerId) {
        dragRef.current.active = false
        dragRef.current.pointerId = -1
        dragRef.current.lastInteractTime = performance.now() * 0.001
        if (experienceState.scrollProgress >= 0.74 && dragRef.current.hoveringCanvas) {
          document.body.style.cursor = 'grab'
        } else {
          document.body.style.cursor = ''
        }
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
      audioEngine.updateParticleSweep(0)
      document.body.style.cursor = ''
    }
  }, [])

  // Cleanup all GPU resources on unmount
  useEffect(() => {
    return () => {
      dataTextures.targets.forEach((tex) => tex.dispose())
      dataTextures.randoms.dispose()
      gpgpu.posTargets.forEach((rt) => rt.dispose())
      gpgpu.velTargets.forEach((rt) => rt.dispose())
      gpgpu.quadGeo.dispose()
      gpgpu.initPosMat.dispose()
      gpgpu.initVelMat.dispose()
      gpgpu.velMat.dispose()
      gpgpu.posMat.dispose()
      Object.values(geometries).forEach((g) => g.dispose())
      particlesMaterial.dispose()
      vitrineMaterial.dispose()
      backdropMaterial.dispose()
      bokehDustMaterial.dispose()
      floorMaterial.dispose()
    }
  }, [
    dataTextures,
    gpgpu,
    geometries,
    particlesMaterial,
    vitrineMaterial,
    backdropMaterial,
    bokehDustMaterial,
    floorMaterial,
  ])

  useFrame(({ clock }, rawDelta) => {
    const group = groupRef.current
    const sculptureGroup = sculptureGroupRef.current
    const points = pointsRef.current
    if (!group || !sculptureGroup || !points) return

    const dt = Math.min(rawDelta, 0.033)
    const sp = experienceState.scrollProgress
    const enter = THREE.MathUtils.smoothstep(sp, 0.7, 0.8)
    const isVisible = enter > 0.004

    group.visible = isVisible
    if (!isVisible) {
      audioEngine.updateParticleSweep(0)
      if (document.body.style.cursor === 'grab' || document.body.style.cursor === 'grabbing') {
        document.body.style.cursor = ''
      }
      wasVisibleRef.current = false
      prevMouseNdcRef.current = null
      mouseVelNdcRef.current.set(0, 0)
      mouseMovedThisFrameRef.current = false
      return
    }

    // Keep grab cursor synchronized while in Phase 4
    if (sp >= 0.74 && !dragRef.current.active) {
      const targetCursor = dragRef.current.hoveringCanvas ? 'grab' : ''
      if (document.body.style.cursor !== targetCursor) {
        document.body.style.cursor = targetCursor
      }
    } else if (sp < 0.74 && document.body.style.cursor === 'grab') {
      document.body.style.cursor = ''
    }

    const t = clock.getElapsedTime()
    const motionScale = experienceState.reducedMotion ? 0.15 : 1.0

    // Scale atmospheric backdrop plane to cover viewport cleanly
    const backdropMesh = backdropMeshRef.current
    const backdropWorldZ = ANATOMY_WORLD_Z + BACKDROP_LOCAL_Z
    const distToBackdrop = Math.max(1.0, camera.position.z - backdropWorldZ)
    const persp = camera as THREE.PerspectiveCamera
    const viewAspect = persp.aspect || viewport.aspect
    const fovRad = THREE.MathUtils.degToRad(persp.fov || 42)
    const frustumH = 2 * Math.tan(fovRad * 0.5) * distToBackdrop
    const frustumW = frustumH * viewAspect
    const planeW = frustumW * 1.28
    const planeH = frustumH * 1.28

    if (backdropMesh) {
      backdropMesh.scale.set(planeW, planeH, 1)
    }

    // Grab-to-rotate with exponential inertia damping + gentle idle sway
    const drag = dragRef.current
    if (!drag.active) {
      const damping = Math.exp(-4.5 * dt)
      drag.velY *= damping
      drag.velX *= damping
      drag.rotY += drag.velY * dt + 0.08 * dt * motionScale
      drag.rotX = THREE.MathUtils.clamp(drag.rotX + drag.velX * dt, -MAX_PITCH, MAX_PITCH)
    }

    const idleSeconds = performance.now() * 0.001 - drag.lastInteractTime
    const swayBlend = drag.active ? 0 : smoothstep(0.6, 2.2, idleSeconds) * motionScale
    const swayPitch = Math.sin(t * 0.48) * 0.055 * swayBlend
    const displayRotX = THREE.MathUtils.clamp(drag.rotX + swayPitch, -MAX_PITCH, MAX_PITCH)

    // Rotate & scale the local sculpture group directly (portrait scales down & lifts above bottom HUD)
    const isPortrait = viewport.aspect < 1
    const baseResponsiveScale = isPortrait
      ? 0.72
      : THREE.MathUtils.clamp(viewport.width / 8.2, 0.68, 1.0)
    sculptureGroup.position.y = isPortrait ? 0.49 : 0.24
    sculptureGroup.rotation.order = 'YXZ'
    sculptureGroup.rotation.set(displayRotX, drag.rotY, 0)
    sculptureGroup.scale.setScalar(baseResponsiveScale * (0.9 + enter * 0.1))

    if (vitrineMeshRef.current) {
      vitrineMeshRef.current.position.y = isPortrait ? 0.53 : 0.42
      vitrineMeshRef.current.scale.setScalar(isPortrait ? 0.72 : 1.0)
    }
    if (floorMeshRef.current) {
      floorMeshRef.current.position.y = isPortrait ? -0.98 : -1.68
      floorMeshRef.current.scale.setScalar(isPortrait ? 0.72 : 1.0)
    }

    const prevTarget = gl.getRenderTarget()

    // Reset FBOs cleanly to exact local targetPos & zero velocity on first frame or Phase 4 re-entry
    if (!initializedRef.current || !wasVisibleRef.current) {
      initializedRef.current = true
      wasVisibleRef.current = true

      const activeTex =
        morphStateRef.current.t > 0.5
          ? gpgpu.velMat.uniforms.uTargetB.value
          : dataTextures.targets[currentModelRef.current]

      gpgpu.initPosMat.uniforms.uTargetA.value = activeTex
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

    // Strict per-frame NDC velocity: zero out immediately when idle, outside canvas, or dragging
    const touchBoost = touchGestureRef.current.active && touchGestureRef.current.direction === 'horizontal' ? 1.45 : 1.0
    if (pointerInsideRef.current && mouseMovedThisFrameRef.current && !drag.active) {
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

    // Drive dynamic granular dust whoosh & crystalline shimmer audio from active swipe velocity
    const swipePower = drag.active
      ? 0
      : THREE.MathUtils.clamp(mouseVelNdcRef.current.length() * 14.0, 0, 1)
    audioEngine.updateParticleSweep(swipePower)

    // Compute local MVP & camera basis in the sculpture's local coordinate space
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

    // Ping-pong indices
    const readIdx = pingPongRef.current
    const writeIdx = 1 - readIdx

    const posRead = gpgpu.posTargets[readIdx]
    const posWrite = gpgpu.posTargets[writeIdx]
    const velRead = gpgpu.velTargets[readIdx]
    const velWrite = gpgpu.velTargets[writeIdx]

    // PASS 1: Update velocity FBO in local space
    const vu = gpgpu.velMat.uniforms
    vu.uPositionTex.value = posRead.texture
    vu.uVelocityTex.value = velRead.texture
    vu.uTime.value = t
    vu.uDt.value = dt
    vu.uReducedMotion.value = experienceState.reducedMotion ? 1 : 0
    vu.uMeshMVP.value.copy(meshMvp)
    vu.uLocalRight.value.copy(localRight)
    vu.uLocalUp.value.copy(localUp)
    vu.uLocalFwd.value.copy(localFwd)
    vu.uMouseNdc.value.copy(mouseNdcRef.current)
    vu.uMouseVelNdc.value.copy(mouseVelNdcRef.current)
    vu.uIsDragging.value = drag.active ? 1 : 0
    vu.uAspect.value = viewAspect

    gpgpu.quadMesh.material = gpgpu.velMat
    gl.setRenderTarget(velWrite)
    gl.render(gpgpu.scene, gpgpu.orthoCam)

    // PASS 2: Integrate local position FBO with wide cylinder containment & settle guard
    const pSimU = gpgpu.posMat.uniforms
    pSimU.uPositionTex.value = posRead.texture
    pSimU.uVelocityTex.value = velWrite.texture
    pSimU.uTargetA.value = vu.uTargetA.value
    pSimU.uTargetB.value = vu.uTargetB.value
    pSimU.uMorphProgress.value = vu.uMorphProgress.value
    pSimU.uBalanceWeight.value = vu.uBalanceWeight.value
    pSimU.uTime.value = t
    pSimU.uReducedMotion.value = experienceState.reducedMotion ? 1 : 0
    pSimU.uDt.value = dt

    gpgpu.quadMesh.material = gpgpu.posMat
    gl.setRenderTarget(posWrite)
    gl.render(gpgpu.scene, gpgpu.orthoCam)

    gl.setRenderTarget(prevTarget)
    pingPongRef.current = writeIdx

    // Bind fresh simulation textures to particle render material
    const focusZ = Math.max(2.0, camera.position.z - ANATOMY_WORLD_Z)
    const pu = particlesMaterial.uniforms
    pu.uPositionTex.value = posWrite.texture
    pu.uVelocityTex.value = velWrite.texture
    pu.uPixelRatio.value = Math.min(gl.getPixelRatio(), 2)
    pu.uOpacity.value = enter
    pu.uFocusZ.value = focusZ

    // Update Fresnel glass vitrine, god-ray backdrop, bokeh dust & 4-ring floor
    vitrineMaterial.uniforms.uOpacity.value = enter

    const bu = backdropMaterial.uniforms
    bu.uTime.value = t
    bu.uOpacity.value = enter
    bu.uReducedMotion.value = experienceState.reducedMotion ? 1 : 0
    bu.uPlaneAspect.value = planeW / Math.max(0.001, planeH)

    bokehDustMaterial.uniforms.uTime.value = t
    bokehDustMaterial.uniforms.uPixelRatio.value = Math.min(gl.getPixelRatio(), 2)
    bokehDustMaterial.uniforms.uReducedMotion.value = experienceState.reducedMotion ? 1 : 0
    bokehDustMaterial.uniforms.uOpacity.value = enter

    floorMaterial.uniforms.uTime.value = t
    floorMaterial.uniforms.uOpacity.value = enter
  })

  return (
    <group ref={groupRef} position={[0, 0, ANATOMY_WORLD_Z]} name="particles-scene" visible={false}>
      {/* Rich dark anthracite-sepia atmospheric backdrop + 38° diagonal volumetric god-ray */}
      <mesh
        ref={backdropMeshRef}
        position={[0, 0, BACKDROP_LOCAL_Z]}
        geometry={geometries.backdrop}
        material={backdropMaterial}
        renderOrder={-2}
      />

      {/* ~300 heavily blurred golden bokeh dust motes drifting through the beam */}
      <points geometry={geometries.bokehDust} material={bokehDustMaterial} frustumCulled={false} />

      {/* Perspective circular floor with 4 thin specular concentric rings */}
      <mesh
        ref={floorMeshRef}
        position={[0, -1.68, 0]}
        rotation={[-Math.PI * 0.5, 0, 0]}
        geometry={geometries.floor}
        material={floorMaterial}
        renderOrder={-1}
      />

      {/* Central GPGPU-simulated sculpture in local space (rotation/scale applied directly) */}
      <group ref={sculptureGroupRef} position={[0, 0.24, 0]}>
        <points
          ref={pointsRef}
          geometry={geometries.sculpture}
          material={particlesMaterial}
          frustumCulled={false}
        />
      </group>

      {/* Ultra-transparent Fresnel glass vitrine cylinder connecting beam, particles & floor */}
      <mesh
        ref={vitrineMeshRef}
        position={[0, 0.42, 0]}
        geometry={geometries.vitrine}
        material={vitrineMaterial}
        renderOrder={2}
      />
    </group>
  )
}
