import { useEffect, useMemo, useRef } from 'react'
import { MeshTransmissionMaterial } from '@react-three/drei'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import {
  CRYSTAL_REVEAL_FRAGMENT_SHADER,
  CRYSTAL_REVEAL_VERTEX_SHADER,
  CRYSTAL_SHADOW_FRAGMENT_SHADER,
  CRYSTAL_SHADOW_VERTEX_SHADER,
} from '../shaders/crystalReveal'
import { CRYSTAL_CHAPTERS, experienceState, smoothstep } from '../utils/experienceState'
import { createMacroTexture } from '../utils/macroTextures'

const SCENE_WORLD_Z = -2.0
const REVEAL_LOCAL_Z = -2.2
const MASK_SIZE = 512

/**
 * Procedural elongated faceted sapphire crystal built from an IcosahedronGeometry(1.6, 1)
 * with watertight crown/pavilion shaping before flattening normals for crisp jewel facets.
 */
function createSapphireGeometry(): THREE.BufferGeometry {
  const base = new THREE.IcosahedronGeometry(1.6, 1)
  const pos = base.attributes.position as THREE.BufferAttribute
  const v = new THREE.Vector3()

  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i)

    // Elongate into a sculptural horological sapphire dome / gem
    const angle = Math.atan2(v.z, v.x)
    const yNorm = THREE.MathUtils.clamp(v.y / 1.6, -1, 1)
    const polar = Math.abs(yNorm)

    // Slight crown & pavilion taper with crisp 3-fold symmetry
    const taper = 1.0 - Math.pow(polar, 2.2) * 0.22
    const radialFacet = 1.0 + Math.sin(angle * 3.0 + yNorm * 1.45) * 0.045
    const stepCut = 1.0 + Math.cos(polar * Math.PI * 2.0) * 0.03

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

function stampOrganicBrush(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  time: number,
): void {
  const grad = ctx.createRadialGradient(x, y, radius * 0.06, x, y, radius)
  grad.addColorStop(0, 'rgba(255, 255, 255, 0.92)')
  grad.addColorStop(0.45, 'rgba(255, 255, 255, 0.42)')
  grad.addColorStop(1, 'rgba(255, 255, 255, 0)')
  ctx.fillStyle = grad
  ctx.beginPath()
  ctx.arc(x, y, radius, 0, Math.PI * 2)
  ctx.fill()

  // 3 soft satellite blobs to introduce organic molten variation along the trail
  for (let i = 0; i < 3; i++) {
    const a = time * 1.9 + i * 2.094 + (x + y) * 0.015
    const dist = radius * (0.28 + 0.2 * Math.sin(time * 3.1 + i * 4.2))
    const sr = radius * (0.42 + 0.14 * Math.cos(time * 2.3 + i * 1.7))
    const sx = x + Math.cos(a) * dist
    const sy = y + Math.sin(a) * dist
    const sg = ctx.createRadialGradient(sx, sy, 0, sx, sy, sr)
    sg.addColorStop(0, 'rgba(255, 255, 255, 0.34)')
    sg.addColorStop(1, 'rgba(255, 255, 255, 0)')
    ctx.fillStyle = sg
    ctx.beginPath()
    ctx.arc(sx, sy, sr, 0, Math.PI * 2)
    ctx.fill()
  }
}

/**
 * Phase 2 (0.25 - 0.50): 02 MECHANISM — Interactive Cursor-Reveal macro canvas
 * behind a faceted optical sapphire crystal with real sapphire IOR (1.77).
 */
export function CrystalScene() {
  const groupRef = useRef<THREE.Group>(null)
  const revealMeshRef = useRef<THREE.Mesh>(null)
  const crystalGroupRef = useRef<THREE.Group>(null)
  const crystalMeshRef = useRef<THREE.Mesh>(null)
  const edgesMatRef = useRef<THREE.LineBasicMaterial>(null)

  const chapterMixRef = useRef<number>(experienceState.crystalChapter)
  const switchSpinRef = useRef<number>(experienceState.crystalSwitchSpin)
  const idleYawRef = useRef<number>(0)
  const prevUvRef = useRef<{ x: number; y: number } | null>(null)

  const { camera, viewport } = useThree()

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
    return { sapphire, edges, plane, shadowPlane }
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
        uTexTourbillon: { value: macroA.texture },
        uTexEngraving: { value: macroB.texture },
        uMaskTex: { value: maskSurface.texture },
        uChapterMix: { value: 0 },
        uTime: { value: 0 },
        uSceneAlpha: { value: 0 },
        uReducedMotion: { value: 0 },
        uPlaneAspect: { value: 16 / 9 },
        uAspectA: { value: macroA.aspectRef.value },
        uAspectB: { value: macroB.aspectRef.value },
      },
      transparent: true,
      depthWrite: false,
    })
  }, [macroA, macroB, maskSurface.texture])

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

  useEffect(() => {
    return () => {
      geometries.sapphire.dispose()
      geometries.edges.dispose()
      geometries.plane.dispose()
      geometries.shadowPlane.dispose()
      revealMaterial.dispose()
      shadowMaterial.dispose()
      macroA.dispose()
      macroB.dispose()
      maskSurface.dispose()
    }
  }, [geometries, revealMaterial, shadowMaterial, macroA, macroB, maskSurface])

  useFrame(({ clock }, rawDelta) => {
    const group = groupRef.current
    if (!group) return

    const delta = Math.min(rawDelta, 0.05)
    const sp = experienceState.scrollProgress
    const enter = smoothstep(0.18, 0.27, sp)
    const leave = 1 - smoothstep(0.46, 0.55, sp)
    const visibility = enter * leave
    const isVisible = visibility > 0.005

    group.visible = isVisible
    // Explicitly toggle material.visible so Drei's MeshTransmissionMaterial
    // skips its internal FBO render passes whenever Phase 2 is inactive.
    const transmissionMat = crystalMeshRef.current?.material as
      | THREE.MeshPhysicalMaterial
      | undefined
    if (transmissionMat) {
      transmissionMat.visible = isVisible
    }

    if (!isVisible) {
      prevUvRef.current = null
      return
    }

    const t = clock.getElapsedTime()
    const motionScale = experienceState.reducedMotion ? 0.15 : 1.0

    // Scale background reveal plane to comfortably cover the camera frustum at its world Z
    const revealMesh = revealMeshRef.current
    const planeWorldZ = SCENE_WORLD_Z + REVEAL_LOCAL_Z
    const distToPlane = Math.max(0.5, camera.position.z - planeWorldZ)
    const persp = camera as THREE.PerspectiveCamera
    const fovRad = THREE.MathUtils.degToRad(persp.fov || 42)
    const frustumH = 2 * Math.tan(fovRad * 0.5) * distToPlane
    const frustumW = frustumH * (persp.aspect || viewport.aspect)
    const planeW = frustumW * 1.18
    const planeH = frustumH * 1.18

    if (revealMesh) {
      revealMesh.scale.set(planeW, planeH, 1)
    }

    // Update offscreen 2D cursor-trail mask texture
    const ctx = maskSurface.ctx
    if (ctx) {
      // Fade trail smoothly over ~2-3 seconds
      const fadeAlpha = Math.min(0.16, 0.028 * delta * 60)
      ctx.globalCompositeOperation = 'source-over'
      ctx.fillStyle = `rgba(0, 0, 0, ${fadeAlpha.toFixed(4)})`
      ctx.fillRect(0, 0, MASK_SIZE, MASK_SIZE)

      if (experienceState.pointerActive) {
        pointerNdc.set(experienceState.pointer.x, experienceState.pointer.y)
        raycaster.setFromCamera(pointerNdc, camera)
        if (raycaster.ray.intersectPlane(revealPlaneWorld, hitPoint)) {
          const uvX = THREE.MathUtils.clamp(hitPoint.x / planeW + 0.5, 0, 1)
          const uvY = THREE.MathUtils.clamp(0.5 - hitPoint.y / planeH, 0, 1)
          const prev = prevUvRef.current
          const brushRadius = MASK_SIZE * 0.095

          ctx.globalCompositeOperation = 'lighter'
          if (prev) {
            const dx = (uvX - prev.x) * MASK_SIZE
            const dy = (uvY - prev.y) * MASK_SIZE
            const dist = Math.hypot(dx, dy)
            const steps = Math.min(4, Math.max(1, Math.ceil(dist / 24)))
            for (let s = 1; s <= steps; s++) {
              const f = s / steps
              const ix = (prev.x + (uvX - prev.x) * f) * MASK_SIZE
              const iy = (prev.y + (uvY - prev.y) * f) * MASK_SIZE
              stampOrganicBrush(ctx, ix, iy, brushRadius, t + s * 0.13)
            }
          } else {
            stampOrganicBrush(ctx, uvX * MASK_SIZE, uvY * MASK_SIZE, brushRadius, t)
          }
          ctx.globalCompositeOperation = 'source-over'
          prevUvRef.current = { x: uvX, y: uvY }
        }
      } else {
        prevUvRef.current = null
      }

      maskSurface.texture.needsUpdate = true
    }

    // Smoothly crossfade macro photography and execute 180° crystal spin on 01 <-> 02
    chapterMixRef.current = THREE.MathUtils.damp(
      chapterMixRef.current,
      experienceState.crystalChapter,
      4.2,
      delta,
    )
    switchSpinRef.current = THREE.MathUtils.damp(
      switchSpinRef.current,
      experienceState.crystalSwitchSpin,
      experienceState.reducedMotion ? 14 : 6.5,
      delta,
    )

    // Update Reveal Plane uniforms
    const ru = revealMaterial.uniforms
    ru.uChapterMix.value = chapterMixRef.current
    ru.uTime.value = t
    ru.uSceneAlpha.value = visibility
    ru.uReducedMotion.value = experienceState.reducedMotion ? 1 : 0
    ru.uPlaneAspect.value = planeW / Math.max(0.001, planeH)
    ru.uAspectA.value = macroA.aspectRef.value
    ru.uAspectB.value = macroB.aspectRef.value

    // Animate central faceted sapphire crystal
    const floatPhase = Math.sin(t * 0.85) * motionScale
    idleYawRef.current += delta * 0.16 * motionScale

    const crystalGroup = crystalGroupRef.current
    if (crystalGroup) {
      const px = experienceState.dampedPointer.x
      const py = experienceState.dampedPointer.y
      const responsiveScale = THREE.MathUtils.clamp(viewport.width / 8.8, 0.56, 0.82)
      const scaleEase = 0.86 + visibility * 0.14

      crystalGroup.position.y = 0.08 + floatPhase * 0.085
      crystalGroup.rotation.x = 0.12 - py * 0.24 * motionScale + Math.sin(t * 0.42) * 0.05 * motionScale
      crystalGroup.rotation.y = idleYawRef.current + switchSpinRef.current + px * 0.34 * motionScale
      crystalGroup.rotation.z = -px * 0.08 * motionScale + Math.cos(t * 0.36) * 0.04 * motionScale
      crystalGroup.scale.setScalar(responsiveScale * scaleEase)
    }

    if (transmissionMat) {
      transmissionMat.opacity = visibility
    }
    if (edgesMatRef.current) {
      edgesMatRef.current.opacity = visibility * 0.11
    }

    // Update subtle concentric caustic reflection / contact shadow beneath crystal
    shadowMaterial.uniforms.uOpacity.value = visibility * 0.78
    shadowMaterial.uniforms.uFloatPhase.value = floatPhase
    shadowMaterial.uniforms.uTime.value = t
  })

  return (
    <group ref={groupRef} position={[0, 0, SCENE_WORLD_Z]} name="crystal-scene" visible={false}>
      {/* Fullscreen interactive Cursor Reveal plane behind the sapphire */}
      <mesh
        ref={revealMeshRef}
        position={[0, 0, REVEAL_LOCAL_Z]}
        geometry={geometries.plane}
        material={revealMaterial}
        renderOrder={-1}
      />

      {/* Central faceted optical sapphire crystal */}
      <group ref={crystalGroupRef} position={[0, 0.08, 0]}>
        <mesh ref={crystalMeshRef} geometry={geometries.sapphire}>
          <MeshTransmissionMaterial
            ior={1.77}
            thickness={1.8}
            chromaticAberration={0.09}
            anisotropy={0.3}
            anisotropicBlur={0.18}
            roughness={0.04}
            backside
            backsideThickness={0.9}
            color="#fff5eb"
            attenuationColor="#fff5eb"
            attenuationDistance={4.2}
            samples={6}
            resolution={512}
            backsideResolution={256}
            clearcoat={1}
            clearcoatRoughness={0.04}
            envMapIntensity={1.6}
            transparent
            opacity={0}
          />
        </mesh>

        {/* Ultra-delicate warm highlight edges along jewel facets */}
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
