import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { experienceState, smoothstep } from '../utils/experienceState'

/**
 * Phase 3 Placeholder (0.50 - 0.75): 03 PORTAL — Escapement Core.
 * Minimal concentric aperture ring fading in during the third scroll phase.
 */
export function PortalScene() {
  const groupRef = useRef<THREE.Group>(null)
  const apertureRef = useRef<THREE.Group>(null)

  const materials = useMemo(() => {
    const outer = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#B86B43'),
      metalness: 0.85,
      roughness: 0.3,
      transparent: true,
      opacity: 0,
    })
    const inner = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#D49B6A'),
      metalness: 0.88,
      roughness: 0.22,
      transparent: true,
      opacity: 0,
    })
    return { outer, inner }
  }, [])

  useEffect(() => {
    return () => {
      materials.outer.dispose()
      materials.inner.dispose()
    }
  }, [materials])

  useFrame((_, delta) => {
    const group = groupRef.current
    if (!group) return

    const sp = experienceState.scrollProgress
    const fadeIn = smoothstep(0.43, 0.56, sp)
    const fadeOut = 1 - smoothstep(0.71, 0.82, sp)
    const visibility = fadeIn * fadeOut

    group.visible = visibility > 0.005
    if (!group.visible) return

    materials.outer.opacity = visibility * 0.65
    materials.inner.opacity = visibility * 0.78

    if (apertureRef.current && !experienceState.reducedMotion) {
      apertureRef.current.rotation.z -= delta * 0.09
    }
  })

  return (
    <group ref={groupRef} position={[0, 0, -4.5]} name="portal-scene-placeholder" visible={false}>
      <group ref={apertureRef}>
        <mesh material={materials.outer}>
          <torusGeometry args={[2.35, 0.015, 16, 128]} />
        </mesh>
        <mesh material={materials.inner}>
          <torusGeometry args={[1.6, 0.012, 16, 96]} />
        </mesh>
        <mesh material={materials.outer}>
          <torusGeometry args={[0.92, 0.008, 12, 72]} />
        </mesh>
      </group>
    </group>
  )
}
