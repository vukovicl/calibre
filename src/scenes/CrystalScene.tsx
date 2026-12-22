import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { experienceState, smoothstep } from '../utils/experienceState'

/**
 * Phase 2 Placeholder (0.25 - 0.50): 02 MECHANISM — Crystal Calibre.
 * Positioned deeper along -Z as the camera glides out of the Hero gallery.
 */
export function CrystalScene() {
  const groupRef = useRef<THREE.Group>(null)
  const outerRingRef = useRef<THREE.Mesh>(null)
  const innerRingRef = useRef<THREE.Mesh>(null)

  const materials = useMemo(() => {
    const primary = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#D49B6A'),
      metalness: 0.85,
      roughness: 0.28,
      transparent: true,
      opacity: 0,
    })
    const secondary = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#24272E'),
      metalness: 0.78,
      roughness: 0.36,
      transparent: true,
      opacity: 0,
    })
    return { primary, secondary }
  }, [])

  useEffect(() => {
    return () => {
      materials.primary.dispose()
      materials.secondary.dispose()
    }
  }, [materials])

  useFrame(({ clock }, delta) => {
    const group = groupRef.current
    if (!group) return

    const sp = experienceState.scrollProgress
    const fadeIn = smoothstep(0.18, 0.32, sp)
    const fadeOut = 1 - smoothstep(0.46, 0.56, sp)
    const visibility = fadeIn * fadeOut

    group.visible = visibility > 0.005
    if (!group.visible) return

    materials.primary.opacity = visibility * 0.72
    materials.secondary.opacity = visibility * 0.65

    const spinScale = experienceState.reducedMotion ? 0 : 1
    if (outerRingRef.current) {
      outerRingRef.current.rotation.z += delta * 0.08 * spinScale
    }
    if (innerRingRef.current) {
      innerRingRef.current.rotation.y = Math.sin(clock.getElapsedTime() * 0.25) * 0.25 * spinScale
    }
  })

  return (
    <group ref={groupRef} position={[0, 0, -1.5]} name="crystal-scene-placeholder" visible={false}>
      <mesh ref={outerRingRef} material={materials.primary}>
        <torusGeometry args={[2.1, 0.014, 16, 120]} />
      </mesh>
      <mesh ref={innerRingRef} material={materials.secondary} rotation={[Math.PI * 0.38, 0, 0]}>
        <torusGeometry args={[1.45, 0.018, 16, 96]} />
      </mesh>
    </group>
  )
}
