import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { GOLD_SPARKS_FRAGMENT_SHADER, GOLD_SPARKS_VERTEX_SHADER } from '../shaders/goldSparks'
import { createBlueprintTexture, type BlueprintVariant } from '../utils/blueprintTextures'
import { experienceState, smoothstep } from '../utils/experienceState'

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
const SPARK_COUNT = 4000
const SPARK_PLANE_Z = 1.65

/** Deterministic PRNG for reproducible spark layouts across StrictMode mounts */
function createSeededRandom(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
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

    const responsiveX = isCenter ? 1 : THREE.MathUtils.clamp(viewport.width / 11.4, 0.56, 1.06)
    const responsiveScale = isCenter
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
      basePosition[1] + py * parallaxFactor * 0.65 + floatY + exitOffset[1] * exitEase,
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

function GoldSparks() {
  const { gl, camera } = useThree()
  const raycaster = useMemo(() => new THREE.Raycaster(), [])
  const pointerNdc = useMemo(() => new THREE.Vector2(), [])
  const hitPoint = useMemo(() => new THREE.Vector3(), [])
  const particlePlane = useMemo(() => new THREE.Plane(new THREE.Vector3(0, 0, 1), -SPARK_PLANE_Z), [])
  const mouseActiveRef = useRef(0)

  const geometry = useMemo(() => {
    const geo = new THREE.BufferGeometry()
    const positions = new Float32Array(SPARK_COUNT * 3)
    const seeds = new Float32Array(SPARK_COUNT * 4)
    const colorMix = new Float32Array(SPARK_COUNT)
    const rand = createSeededRandom(20261223)

    for (let i = 0; i < SPARK_COUNT; i++) {
      // Center-weighted spawn band across the lower half of the CALIBRE title
      const u = (rand() + rand()) * 0.5 - 0.5
      const x = u * 6.2
      const y = -0.18 + rand() * 0.4
      const z = 1.15 + rand() * 1.1

      positions[i * 3] = x
      positions[i * 3 + 1] = y
      positions[i * 3 + 2] = z

      seeds[i * 4] = rand() // lifecycle offset
      seeds[i * 4 + 1] = 0.55 + rand() * 0.8 // fall speed
      seeds[i * 4 + 2] = (rand() - 0.5) * 2 // lateral dispersion
      seeds[i * 4 + 3] = 0.45 + rand() * 1.2 // size & twinkle seed

      colorMix[i] = rand()
    }

    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 4))
    geo.setAttribute('aColorMix', new THREE.BufferAttribute(colorMix, 1))
    return geo
  }, [])

  const material = useMemo(() => {
    return new THREE.ShaderMaterial({
      vertexShader: GOLD_SPARKS_VERTEX_SHADER,
      fragmentShader: GOLD_SPARKS_FRAGMENT_SHADER,
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: Math.min(gl.getPixelRatio(), 2) },
        uMouseWorld: { value: new THREE.Vector3(99, 99, SPARK_PLANE_Z) },
        uMouseActive: { value: 0 },
        uRepelRadius: { value: 1.55 },
        uRepelStrength: { value: 0.68 },
        uHeroExit: { value: 0 },
        uReducedMotion: { value: 0 },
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

  useFrame(({ clock }, delta) => {
    const uniforms = material.uniforms
    uniforms.uTime.value = clock.getElapsedTime()
    uniforms.uPixelRatio.value = Math.min(gl.getPixelRatio(), 2)
    uniforms.uHeroExit.value = smoothstep(0.015, 0.24, experienceState.scrollProgress)
    uniforms.uReducedMotion.value = experienceState.reducedMotion ? 1 : 0

    const targetActive = experienceState.pointerActive ? 1 : 0
    mouseActiveRef.current = THREE.MathUtils.damp(mouseActiveRef.current, targetActive, 4, delta)
    uniforms.uMouseActive.value = mouseActiveRef.current

    pointerNdc.set(experienceState.dampedPointer.x, experienceState.dampedPointer.y)
    raycaster.setFromCamera(pointerNdc, camera)
    if (raycaster.ray.intersectPlane(particlePlane, hitPoint)) {
      uniforms.uMouseWorld.value.lerp(hitPoint, 0.22)
    }
  })

  return <points geometry={geometry} material={material} frustumCulled={false} />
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
      <GoldSparks />
    </group>
  )
}
