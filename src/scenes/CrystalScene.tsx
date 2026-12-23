import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import gsap from 'gsap'
import * as THREE from 'three'
import {
  CRYSTAL_DUST_FRAGMENT_SHADER,
  CRYSTAL_DUST_VERTEX_SHADER,
  CRYSTAL_GEM_FRAGMENT_SHADER,
  CRYSTAL_GEM_VERTEX_SHADER,
  CRYSTAL_REVEAL_FRAGMENT_SHADER,
  CRYSTAL_REVEAL_VERTEX_SHADER,
  CRYSTAL_SHADOW_FRAGMENT_SHADER,
  CRYSTAL_SHADOW_VERTEX_SHADER,
} from '../shaders/crystalReveal'
import { audioEngine } from '../utils/audio'
import { IS_MOBILE } from '../utils/deviceQuality'
import {
  CRYSTAL_CHAPTERS,
  experienceState,
  subscribeCrystalChapter,
} from '../utils/experienceState'
import { createMacroTexture } from '../utils/macroTextures'

const SCENE_WORLD_Z = -2.0
const REVEAL_LOCAL_Z = -2.2
const MASK_SIZE = 512
const TRAIL_MAX_AGE = 1.8
const TRAIL_MIN_DISTANCE = 10
const TRAIL_MAX_POINTS = 64
const DUST_COUNT = IS_MOBILE ? 105 : 210

interface TrailPoint {
  x: number
  y: number
  vx: number
  vy: number
  age: number
  maxAge: number
  baseRadius: number
}

/** Deterministic PRNG for reproducible ambient gold dust across StrictMode mounts */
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
 * Procedural elongated faceted sapphire crystal built from an IcosahedronGeometry(1.6, 1),
 * strictly converted via .toNonIndexed() and .computeVertexNormals() for razor-sharp flat facets.
 */
function createSapphireGeometry(): THREE.BufferGeometry {
  const base = new THREE.IcosahedronGeometry(1.6, 1)
  const pos = base.attributes.position as THREE.BufferAttribute
  const v = new THREE.Vector3()

  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i)

    const angle = Math.atan2(v.z, v.x)
    const yNorm = THREE.MathUtils.clamp(v.y / 1.6, -1, 1)
    const polar = Math.abs(yNorm)

    const taper = 1.0 - Math.pow(polar, 2.2) * 0.22
    const radialFacet = 1.0 + Math.sin(angle * 3.0 + yNorm * 1.45) * 0.048
    const stepCut = 1.0 + Math.cos(polar * Math.PI * 2.0) * 0.032

    v.x *= 0.72 * taper * radialFacet * stepCut
    v.z *= 0.72 * taper * radialFacet * stepCut
    v.y *= 1.32

    pos.setXYZ(i, v.x, v.y, v.z)
  }

  pos.needsUpdate = true
  const faceted = base.toNonIndexed()
  faceted.computeVertexNormals()
  base.dispose()
  return faceted
}

interface MaskSurface {
  canvas: HTMLCanvasElement
  ctx: CanvasRenderingContext2D | null
  texture: THREE.CanvasTexture
  dispose: () => void
}

function createMaskSurface(): MaskSurface {
  const canvas = document.createElement('canvas')
  canvas.width = MASK_SIZE
  canvas.height = MASK_SIZE
  const ctx = canvas.getContext('2d')
  if (ctx) {
    ctx.fillStyle = '#000000'
    ctx.fillRect(0, 0, MASK_SIZE, MASK_SIZE)
  }

  const texture = new THREE.CanvasTexture(canvas)
  texture.minFilter = THREE.LinearFilter
  texture.magFilter = THREE.LinearFilter
  texture.wrapS = THREE.ClampToEdgeWrapping
  texture.wrapT = THREE.ClampToEdgeWrapping
  texture.generateMipmaps = false
  texture.needsUpdate = true

  return {
    canvas,
    ctx,
    texture,
    dispose: () => {
      texture.dispose()
    },
  }
}

function clearMaskCanvas(ctx: CanvasRenderingContext2D, texture: THREE.CanvasTexture): void {
  ctx.globalCompositeOperation = 'source-over'
  ctx.fillStyle = '#000000'
  ctx.fillRect(0, 0, MASK_SIZE, MASK_SIZE)
  texture.needsUpdate = true
}

function drawTrailPoint(ctx: CanvasRenderingContext2D, point: TrailPoint): void {
  const normAge = Math.min(1, point.age / point.maxAge)
  const remaining = Math.max(0, 1 - normAge)
  const peak = Math.pow(remaining, 1.4) * 0.42
  if (peak <= 0.002) return

  // Radius gradually expands as the point ages so smoke thins and spreads naturally
  const currentRadius = point.baseRadius * (1.0 + normAge * 0.55)

  const grad = ctx.createRadialGradient(
    point.x,
    point.y,
    currentRadius * 0.04,
    point.x,
    point.y,
    currentRadius,
  )
  grad.addColorStop(0, `rgba(255, 255, 255, ${peak.toFixed(4)})`)
  grad.addColorStop(0.32, `rgba(255, 255, 255, ${(peak * 0.42).toFixed(4)})`)
  grad.addColorStop(0.68, `rgba(255, 255, 255, ${(peak * 0.1).toFixed(4)})`)
  grad.addColorStop(1, 'rgba(255, 255, 255, 0)')

  ctx.fillStyle = grad
  ctx.beginPath()
  ctx.arc(point.x, point.y, currentRadius, 0, Math.PI * 2)
  ctx.fill()
}

/**
 * Phase 2 (0.25 - 0.50, overlap exit -> 0.57): 02 MECHANISM —
 * Pure dark-gold atmospheric backdrop by default (0% macro visible),
 * faceted sapphire optical window directly sampling the active macro photograph,
 * organic FBM smoke cursor-reveal with glowing golden dust rim, and ambient floating motes.
 */
export function CrystalScene() {
  const groupRef = useRef<THREE.Group>(null)
  const revealMeshRef = useRef<THREE.Mesh>(null)
  const crystalGroupRef = useRef<THREE.Group>(null)
  const edgesMatRef = useRef<THREE.LineBasicMaterial>(null)

  const chapterMixRef = useRef({ value: experienceState.crystalChapter as number })
  const mixTweenRef = useRef<gsap.core.Tween | null>(null)
  const switchSpinRef = useRef<number>(experienceState.crystalSwitchSpin)
  const idleYawRef = useRef<number>(0)

  const trailPointsRef = useRef<TrailPoint[]>([])
  const lastTrailPosRef = useRef<{ x: number; y: number } | null>(null)
  const maskDirtyRef = useRef(false)
  const smokeSpeedRef = useRef(0)
  const prevSmokePlanePosRef = useRef<{ x: number; y: number } | null>(null)
  const pendingTapBurstRef = useRef<{ clientX: number; clientY: number } | null>(null)

  const { gl, camera, viewport } = useThree()

  const raycaster = useMemo(() => new THREE.Raycaster(), [])
  const pointerNdc = useMemo(() => new THREE.Vector2(), [])
  const hitPoint = useMemo(() => new THREE.Vector3(), [])
  const revealPlaneWorld = useMemo(
    () => new THREE.Plane(new THREE.Vector3(0, 0, 1), -(SCENE_WORLD_Z + REVEAL_LOCAL_Z)),
    [],
  )

  const geometries = useMemo(() => {
    const sapphire = createSapphireGeometry()
    const edges = new THREE.EdgesGeometry(sapphire, 14)
    const plane = new THREE.PlaneGeometry(1, 1)
    const shadowPlane = new THREE.PlaneGeometry(4.2, 4.2)

    const dust = new THREE.BufferGeometry()
    const positions = new Float32Array(DUST_COUNT * 3)
    const seeds = new Float32Array(DUST_COUNT * 4)
    const rand = createSeededRandom(20260202)
    for (let i = 0; i < DUST_COUNT; i++) {
      positions[i * 3] = (rand() - 0.5) * 9.2
      positions[i * 3 + 1] = (rand() - 0.5) * 5.4
      positions[i * 3 + 2] = -1.8 + rand() * 3.2

      seeds[i * 4] = rand()
      seeds[i * 4 + 1] = rand()
      seeds[i * 4 + 2] = rand()
      seeds[i * 4 + 3] = rand()
    }
    dust.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    dust.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 4))

    return { sapphire, edges, plane, shadowPlane, dust }
  }, [])

  const maskSurface = useMemo(() => createMaskSurface(), [])

  const macroA = useMemo(
    () => createMacroTexture(CRYSTAL_CHAPTERS[0].imageUrl, 'tourbillon'),
    [],
  )
  const macroB = useMemo(
    () => createMacroTexture(CRYSTAL_CHAPTERS[1].imageUrl, 'engraving'),
    [],
  )

  const revealMaterial = useMemo(() => {
    return new THREE.ShaderMaterial({
      vertexShader: CRYSTAL_REVEAL_VERTEX_SHADER,
      fragmentShader: CRYSTAL_REVEAL_FRAGMENT_SHADER,
      uniforms: {
        uTextureA: { value: macroA.texture },
        uTextureB: { value: macroB.texture },
        uMask: { value: maskSurface.texture },
        uChapterMix: { value: experienceState.crystalChapter },
        uTime: { value: 0 },
        uOpacity: { value: 0 },
        uReducedMotion: { value: 0 },
        uPlaneAspect: { value: 16 / 9 },
        uAspectA: { value: macroA.aspectRef.value },
        uAspectB: { value: macroB.aspectRef.value },
      },
      transparent: true,
      depthWrite: false,
    })
  }, [macroA, macroB, maskSurface.texture])

  const crystalMaterial = useMemo(() => {
    return new THREE.ShaderMaterial({
      vertexShader: CRYSTAL_GEM_VERTEX_SHADER,
      fragmentShader: CRYSTAL_GEM_FRAGMENT_SHADER,
      uniforms: {
        uTextureA: { value: macroA.texture },
        uTextureB: { value: macroB.texture },
        uChapterMix: { value: experienceState.crystalChapter },
        uTime: { value: 0 },
        uOpacity: { value: 0 },
        uViewportAspect: { value: 16 / 9 },
        uAspectA: { value: macroA.aspectRef.value },
        uAspectB: { value: macroB.aspectRef.value },
        uEnableChromatic: { value: IS_MOBILE ? 0 : 1 },
      },
      transparent: true,
      depthWrite: true,
      side: THREE.FrontSide,
    })
  }, [macroA, macroB])

  const dustMaterial = useMemo(() => {
    return new THREE.ShaderMaterial({
      vertexShader: CRYSTAL_DUST_VERTEX_SHADER,
      fragmentShader: CRYSTAL_DUST_FRAGMENT_SHADER,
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

  const shadowMaterial = useMemo(() => {
    return new THREE.ShaderMaterial({
      vertexShader: CRYSTAL_SHADOW_VERTEX_SHADER,
      fragmentShader: CRYSTAL_SHADOW_FRAGMENT_SHADER,
      uniforms: {
        uOpacity: { value: 0 },
        uFloatPhase: { value: 0 },
        uTime: { value: 0 },
      },
      transparent: true,
      depthWrite: false,
    })
  }, [])

  // 0.6s smooth crossfade of macro photography inside both crystal and reveal backdrop on 01 <-> 02
  // Passive tap burst listener for mobile/touch without ever blocking vertical scroll
  useEffect(() => {
    const handlePointerDown = (event: PointerEvent) => {
      const sp = experienceState.scrollProgress
      if (sp <= 0.18 || sp >= 0.43) return
      if (event.target instanceof Element && event.target.closest('button, a, dialog')) return
      pendingTapBurstRef.current = { clientX: event.clientX, clientY: event.clientY }
    }

    window.addEventListener('pointerdown', handlePointerDown, { passive: true })
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown)
      audioEngine.updateCrystalSmoke(0)
    }
  }, [])

  useEffect(() => {
    const unsubscribe = subscribeCrystalChapter((nextIndex) => {
      // Clear active smoke trail cleanly on chapter switch
      trailPointsRef.current = []
      lastTrailPosRef.current = null
      if (maskSurface.ctx) {
        clearMaskCanvas(maskSurface.ctx, maskSurface.texture)
      }
      maskDirtyRef.current = false

      mixTweenRef.current?.kill()
      mixTweenRef.current = gsap.to(chapterMixRef.current, {
        value: nextIndex,
        duration: experienceState.reducedMotion ? 0.2 : 0.6,
        ease: 'power2.inOut',
        onUpdate: () => {
          revealMaterial.uniforms.uChapterMix.value = chapterMixRef.current.value
          crystalMaterial.uniforms.uChapterMix.value = chapterMixRef.current.value
        },
      })
    })

    return () => {
      unsubscribe()
      mixTweenRef.current?.kill()
    }
  }, [crystalMaterial, revealMaterial, maskSurface])

  // Passive tap burst listener for mobile/touch without ever blocking vertical scroll
  useEffect(() => {
    const handlePointerDown = (event: PointerEvent) => {
      const sp = experienceState.scrollProgress
      if (sp <= 0.18 || sp >= 0.43) return
      if (event.target instanceof Element && event.target.closest('button, a, dialog')) return
      pendingTapBurstRef.current = { clientX: event.clientX, clientY: event.clientY }
    }

    window.addEventListener('pointerdown', handlePointerDown, { passive: true })
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown)
      audioEngine.updateCrystalSmoke(0)
    }
  }, [])

  useEffect(() => {
    return () => {
      geometries.sapphire.dispose()
      geometries.edges.dispose()
      geometries.plane.dispose()
      geometries.shadowPlane.dispose()
      geometries.dust.dispose()
      revealMaterial.dispose()
      crystalMaterial.dispose()
      dustMaterial.dispose()
      shadowMaterial.dispose()
      macroA.dispose()
      macroB.dispose()
      maskSurface.dispose()
    }
  }, [
    geometries,
    revealMaterial,
    crystalMaterial,
    dustMaterial,
    shadowMaterial,
    macroA,
    macroB,
    maskSurface,
  ])

  useFrame(({ clock }, rawDelta) => {
    const group = groupRef.current
    if (!group) return

    const delta = Math.min(rawDelta, 0.05)
    const sp = experienceState.scrollProgress
    const enter = THREE.MathUtils.smoothstep(sp, 0.18, 0.27)
    const exitT = THREE.MathUtils.smoothstep(sp, 0.43, 0.56)
    const bgOpacity = enter * (1 - THREE.MathUtils.smoothstep(sp, 0.43, 0.52))
    const crystalOpacity = enter * (1 - THREE.MathUtils.smoothstep(sp, 0.5, 0.56))
    const shadowOpacity = enter * (1 - THREE.MathUtils.smoothstep(sp, 0.43, 0.51)) * 0.78
    const dustOpacity = enter * (1 - THREE.MathUtils.smoothstep(sp, 0.43, 0.54))
    const isVisible = sp > 0.16 && sp < 0.57

    group.visible = isVisible
    if (!isVisible) {
      audioEngine.updateCrystalSmoke(0)
      smokeSpeedRef.current = 0
      prevSmokePlanePosRef.current = null
      pendingTapBurstRef.current = null
      if (maskSurface.ctx && (trailPointsRef.current.length > 0 || maskDirtyRef.current)) {
        trailPointsRef.current = []
        lastTrailPosRef.current = null
        clearMaskCanvas(maskSurface.ctx, maskSurface.texture)
        maskDirtyRef.current = false
      }
      return
    }

    const t = clock.getElapsedTime()
    const motionScale = experienceState.reducedMotion ? 0.15 : 1.0

    // Scale background atmospheric plane to cover camera frustum cleanly
    const revealMesh = revealMeshRef.current
    const planeWorldZ = SCENE_WORLD_Z + REVEAL_LOCAL_Z
    const distToPlane = Math.max(0.5, camera.position.z - planeWorldZ)
    const persp = camera as THREE.PerspectiveCamera
    const viewAspect = persp.aspect || viewport.aspect
    const fovRad = THREE.MathUtils.degToRad(persp.fov || 42)
    const frustumH = 2 * Math.tan(fovRad * 0.5) * distToPlane
    const frustumW = frustumH * viewAspect
    const planeW = frustumW * 1.18
    const planeH = frustumH * 1.18

    if (revealMesh) {
      revealMesh.scale.set(planeW, planeH, 1)
      revealMesh.visible = bgOpacity > 0.002
    }

    // Maintain aging trailPoints array with full #000000 canvas wipe every frame
    const ctx = maskSurface.ctx
    if (ctx) {
      if (sp >= 0.43) {
        audioEngine.updateCrystalSmoke(0)
        smokeSpeedRef.current = 0
        prevSmokePlanePosRef.current = null
        pendingTapBurstRef.current = null
        if (trailPointsRef.current.length > 0 || maskDirtyRef.current) {
          trailPointsRef.current = []
          lastTrailPosRef.current = null
          clearMaskCanvas(ctx, maskSurface.texture)
          maskDirtyRef.current = false
        }
      } else {
        // Handle discrete tap/click burst (2-3 offset smoke points on short touch)
        const pendingTap = pendingTapBurstRef.current
        if (pendingTap) {
          pendingTapBurstRef.current = null
          const ndcX = (pendingTap.clientX / Math.max(1, window.innerWidth)) * 2 - 1
          const ndcY = -((pendingTap.clientY / Math.max(1, window.innerHeight)) * 2 - 1)
          pointerNdc.set(ndcX, ndcY)
          raycaster.setFromCamera(pointerNdc, camera)
          if (raycaster.ray.intersectPlane(revealPlaneWorld, hitPoint)) {
            const uvX = THREE.MathUtils.clamp(hitPoint.x / planeW + 0.5, 0, 1)
            const uvY = THREE.MathUtils.clamp(0.5 - hitPoint.y / planeH, 0, 1)
            const basePx = uvX * MASK_SIZE
            const basePy = uvY * MASK_SIZE
            for (let k = 0; k < 3; k++) {
              trailPointsRef.current.push({
                x: basePx + (Math.random() - 0.5) * 24,
                y: basePy + (Math.random() - 0.5) * 24,
                vx: (Math.random() - 0.45) * 22,
                vy: -(12 + Math.random() * 16),
                age: 0,
                maxAge: TRAIL_MAX_AGE,
                baseRadius: MASK_SIZE * (0.095 + Math.random() * 0.03),
              })
            }
            if (trailPointsRef.current.length > TRAIL_MAX_POINTS) {
              trailPointsRef.current.splice(0, trailPointsRef.current.length - TRAIL_MAX_POINTS)
            }
            smokeSpeedRef.current = Math.max(smokeSpeedRef.current, 0.55)
          }
        }

        let movedSpeed = 0
        if (experienceState.pointerActive) {
          pointerNdc.set(experienceState.pointer.x, experienceState.pointer.y)
          raycaster.setFromCamera(pointerNdc, camera)
          if (raycaster.ray.intersectPlane(revealPlaneWorld, hitPoint)) {
            const uvX = THREE.MathUtils.clamp(hitPoint.x / planeW + 0.5, 0, 1)
            const uvY = THREE.MathUtils.clamp(0.5 - hitPoint.y / planeH, 0, 1)
            const px = uvX * MASK_SIZE
            const py = uvY * MASK_SIZE

            const prevPos = prevSmokePlanePosRef.current
            if (prevPos) {
              const stepDist = Math.hypot(px - prevPos.x, py - prevPos.y)
              movedSpeed = THREE.MathUtils.clamp(stepDist / (delta * 900 + 1), 0, 1)
              prevPos.x = px
              prevPos.y = py
            } else {
              prevSmokePlanePosRef.current = { x: px, y: py }
            }

            const last = lastTrailPosRef.current

            if (!last || Math.hypot(px - last.x, py - last.y) >= TRAIL_MIN_DISTANCE) {
              trailPointsRef.current.push({
                x: px,
                y: py,
                vx: (Math.random() - 0.45) * 18,
                vy: -(10 + Math.random() * 14),
                age: 0,
                maxAge: TRAIL_MAX_AGE,
                baseRadius: MASK_SIZE * (0.095 + Math.random() * 0.025),
              })
              if (trailPointsRef.current.length > TRAIL_MAX_POINTS) {
                trailPointsRef.current.splice(0, trailPointsRef.current.length - TRAIL_MAX_POINTS)
              }
              lastTrailPosRef.current = { x: px, y: py }
            }
          }
        } else {
          lastTrailPosRef.current = null
          prevSmokePlanePosRef.current = null
        }

        smokeSpeedRef.current =
          movedSpeed > smokeSpeedRef.current
            ? THREE.MathUtils.lerp(smokeSpeedRef.current, movedSpeed, 0.5)
            : smokeSpeedRef.current * Math.exp(-5.0 * delta)
        audioEngine.updateCrystalSmoke(smokeSpeedRef.current)

        const nextPoints: TrailPoint[] = []
        for (const point of trailPointsRef.current) {
          point.age += delta
          point.x += point.vx * delta
          point.y += point.vy * delta
          if (point.age < point.maxAge) {
            nextPoints.push(point)
          }
        }
        trailPointsRef.current = nextPoints

        if (nextPoints.length > 0 || maskDirtyRef.current) {
          ctx.globalCompositeOperation = 'source-over'
          ctx.fillStyle = '#000000'
          ctx.fillRect(0, 0, MASK_SIZE, MASK_SIZE)

          if (nextPoints.length > 0) {
            ctx.globalCompositeOperation = 'lighter'
            for (const point of nextPoints) {
              drawTrailPoint(ctx, point)
            }
            ctx.globalCompositeOperation = 'source-over'
          }

          maskSurface.texture.needsUpdate = true
          maskDirtyRef.current = nextPoints.length > 0
        }
      }
    }

    // Accelerated 180° gem rotation on 01 <-> 02 switch
    switchSpinRef.current = THREE.MathUtils.damp(
      switchSpinRef.current,
      experienceState.crystalSwitchSpin,
      experienceState.reducedMotion ? 14 : 6.5,
      delta,
    )

    // Update Background Reveal Shader uniforms
    const ru = revealMaterial.uniforms
    ru.uTime.value = t
    ru.uOpacity.value = bgOpacity
    ru.uReducedMotion.value = experienceState.reducedMotion ? 1 : 0
    ru.uPlaneAspect.value = planeW / Math.max(0.001, planeH)
    ru.uAspectA.value = macroA.aspectRef.value
    ru.uAspectB.value = macroB.aspectRef.value

    // Update Sapphire Crystal Optical Window uniforms
    const cu = crystalMaterial.uniforms
    cu.uTime.value = t
    cu.uOpacity.value = crystalOpacity
    cu.uViewportAspect.value = viewAspect
    cu.uAspectA.value = macroA.aspectRef.value
    cu.uAspectB.value = macroB.aspectRef.value

    // Update Ambient Floating Gold Dust uniforms
    dustMaterial.uniforms.uTime.value = t
    dustMaterial.uniforms.uPixelRatio.value = Math.min(gl.getPixelRatio(), 2)
    dustMaterial.uniforms.uReducedMotion.value = experienceState.reducedMotion ? 1 : 0
    dustMaterial.uniforms.uOpacity.value = dustOpacity

    // Animate central faceted sapphire crystal + cinematic dive-through exit (0.43 -> 0.56)
    const floatPhase = Math.sin(t * 0.85) * motionScale
    idleYawRef.current += delta * (0.16 + exitT * 1.45) * motionScale

    const crystalGroup = crystalGroupRef.current
    if (crystalGroup) {
      const px = experienceState.dampedPointer.x
      const py = experienceState.dampedPointer.y
      const isPortrait = viewport.aspect < 1
      const responsiveScale = isPortrait
        ? 0.62
        : THREE.MathUtils.clamp(viewport.width / 8.8, 0.56, 0.82)
      const scaleEase = 0.86 + enter * 0.14
      const diveScale = THREE.MathUtils.lerp(1.0, 2.6, exitT * exitT)
      const exitZ = exitT * exitT * 4.4

      crystalGroup.visible = crystalOpacity > 0.005
      crystalGroup.position.set(0, (isPortrait ? 0.04 : 0.08) + floatPhase * 0.085, exitZ)
      crystalGroup.rotation.x = 0.12 - py * 0.24 * motionScale + Math.sin(t * 0.42) * 0.05 * motionScale
      crystalGroup.rotation.y = idleYawRef.current + switchSpinRef.current + px * 0.34 * motionScale
      crystalGroup.rotation.z = -px * 0.08 * motionScale + Math.cos(t * 0.36) * 0.04 * motionScale
      crystalGroup.scale.setScalar(responsiveScale * scaleEase * diveScale)
    }

    if (edgesMatRef.current) {
      edgesMatRef.current.opacity = crystalOpacity * 0.18
    }

    // Update subtle concentric dark-gold floor reflection / shadow
    shadowMaterial.uniforms.uOpacity.value = shadowOpacity
    shadowMaterial.uniforms.uFloatPhase.value = floatPhase
    shadowMaterial.uniforms.uTime.value = t
  })

  return (
    <group ref={groupRef} position={[0, 0, SCENE_WORLD_Z]} name="crystal-scene" visible={false}>
      {/* Fullscreen atmospheric dark-gold environment + organic cursor-reveal plane */}
      <mesh
        ref={revealMeshRef}
        position={[0, 0, REVEAL_LOCAL_Z]}
        geometry={geometries.plane}
        material={revealMaterial}
        renderOrder={-1}
      />

      {/* 210 barely perceptible golden dust motes drifting slowly through the space */}
      <points geometry={geometries.dust} material={dustMaterial} frustumCulled={false} />

      {/* Central faceted optical sapphire crystal sampling macro photography directly */}
      <group ref={crystalGroupRef} position={[0, 0.08, 0]}>
        <mesh geometry={geometries.sapphire} material={crystalMaterial} />

        {/* Delicate warm highlight lines emphasizing flat jeweler facets */}
        <lineSegments geometry={geometries.edges}>
          <lineBasicMaterial
            ref={edgesMatRef}
            color="#F5DFC6"
            transparent
            opacity={0}
            blending={THREE.AdditiveBlending}
            depthWrite={false}
          />
        </lineSegments>
      </group>

      {/* Subtle concentric shadow & warm caustic reflection beneath the crystal */}
      <mesh
        position={[0, -1.68, 0]}
        rotation={[-Math.PI * 0.5, 0, 0]}
        geometry={geometries.shadowPlane}
        material={shadowMaterial}
      />
    </group>
  )
}
