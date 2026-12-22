import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { experienceState, smoothstep } from '../utils/experienceState'

/**
 * Phase 4 Placeholder (0.75 - 1.00): 04 ANATOMY — Disassembled Precision.
 * Minimal precision orbital reference awaiting the full exploded-calibre particle stage.
 */
export function ParticlesScene() {
  const groupRef = useRef<THREE.Group>(null)
  const orbitRef = useRef<THREE.Group>(null)

  const materials = useMemo(() => {
    const ring = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#D49B6A'),
      metalness: 0.85,
      roughness: 0.25,
      transparent: true,
      opacity: 0,
    })
    const accent = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#F2EDE6'),
      metalness: 0.4,
      roughness: 0.4,
      transparent: true,
      opacity: 0,
    })
    return { ring, accent }
  }, [])

  useEffect(() => {
    return () => {
      materials.ring.dispose()
      materials.accent.dispose()
    }
  }, [materials])

  useFrame(({ clock }, delta) => {
    const group = groupRef.current
    if (!group) return

    const sp = experienceState.scrollProgress
    const visibility = smoothstep(0.68, 0.84, sp)

    group.visible = visibility > 0.005
    if (!group.visible) return

    materials.ring.opacity = visibility * 0.68
    materials.accent.opacity = visibility * 0.35

    if (orbitRef.current && !experienceState.reducedMotion) {
      orbitRef.current.rotation.y += delta * 0.1
      orbitRef.current.rotation.x = Math.sin(clock.getElapsedTime() * 0.2) * 0.18
    }
  })

  return (
    <group ref={groupRef} position={[0, 0, -7.5]} name="particles-scene-placeholder" visible={false}>
      <group ref={orbitRef}>
        <mesh material={materials.ring} rotation={[Math.PI * 0.5, 0, 0]}>
          <torusGeometry args={[2.0, 0.012, 16, 120]} />
        </mesh>
        <mesh material={materials.accent} rotation={[Math.PI * 0.25, Math.PI * 0.2, 0]}>
          <torusGeometry args={[1.55, 0.008, 12, 96]} />
        </mesh>
        <mesh material={materials.ring} rotation={[-Math.PI * 0.25, -Math.PI * 0.18, 0]}>
          <torusGeometry args={[1.1, 0.008, 12, 84]} />
        </mesh>
      </group>
    </group>
  )
}
