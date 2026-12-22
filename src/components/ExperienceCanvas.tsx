import { useRef } from 'react'
import { Environment, Lightformer } from '@react-three/drei'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { CrystalScene } from '../scenes/CrystalScene'
import { HeroScene } from '../scenes/HeroScene'
import { ParticlesScene } from '../scenes/ParticlesScene'
import { PortalScene } from '../scenes/PortalScene'
import { experienceState } from '../utils/experienceState'

function SceneRig() {
  const { camera } = useThree()
  const lookTarget = useRef(new THREE.Vector3(0, 0, -0.6))

  useFrame((_, rawDelta) => {
    const delta = Math.min(rawDelta, 0.05)

    // Smooth global scrollProgress & pointer damping (frame-rate independent)
    const scrollDamp = experienceState.reducedMotion ? 16 : 6
    const pointerDamp = experienceState.reducedMotion ? 12 : 4.5

    experienceState.scrollProgress = THREE.MathUtils.damp(
      experienceState.scrollProgress,
      experienceState.targetScrollProgress,
      scrollDamp,
      delta,
    )

    experienceState.dampedPointer.x = THREE.MathUtils.damp(
      experienceState.dampedPointer.x,
      experienceState.pointer.x,
      pointerDamp,
      delta,
    )
    experienceState.dampedPointer.y = THREE.MathUtils.damp(
      experienceState.dampedPointer.y,
      experienceState.pointer.y,
      pointerDamp,
      delta,
    )

    const sp = experienceState.scrollProgress
    // Camera travels smoothly along -Z across all 4 phases (0.0 -> 1.0)
    const targetZ = 8.0 - sp * 9.5
    const parallaxScale = experienceState.reducedMotion ? 0.15 : 1.0
    const targetX = experienceState.dampedPointer.x * 0.58 * parallaxScale
    const targetY = experienceState.dampedPointer.y * 0.34 * parallaxScale

    camera.position.x = THREE.MathUtils.damp(camera.position.x, targetX, 4.5, delta)
    camera.position.y = THREE.MathUtils.damp(camera.position.y, targetY, 4.5, delta)
    camera.position.z = THREE.MathUtils.damp(camera.position.z, targetZ, 5.5, delta)

    lookTarget.current.set(
      experienceState.dampedPointer.x * 0.16 * parallaxScale,
      experienceState.dampedPointer.y * 0.08 * parallaxScale,
      targetZ - 8.6,
    )
    camera.lookAt(lookTarget.current)
  })

  return null
}

export function ExperienceCanvas() {
  return (
    <div className="fixed inset-0 z-0 bg-obsidian" aria-hidden="true">
      <Canvas
        dpr={[1, 2]}
        camera={{ position: [0, 0, 8], fov: 42, near: 0.1, far: 45 }}
        gl={{
          antialias: true,
          powerPreference: 'high-performance',
          toneMapping: THREE.ACESFilmicToneMapping,
          toneMappingExposure: 1.08,
        }}
      >
        <color attach="background" args={['#0A0B0E']} />
        <fog attach="fog" args={['#0A0B0E', 7.5, 19.5]} />

        {/* Studio reflection environment for brushed rose-gold & titanium metals */}
        <Environment resolution={256} frames={1}>
          <Lightformer
            form="rect"
            intensity={2.6}
            color="#F5DFC6"
            position={[0, 6, 4]}
            rotation={[Math.PI * 0.42, 0, 0]}
            scale={[14, 3.2, 1]}
          />
          <Lightformer
            form="rect"
            intensity={2.0}
            color="#D49B6A"
            position={[-7, 1.5, 3]}
            rotation={[0, Math.PI * 0.35, 0]}
            scale={[5, 10, 1]}
          />
          <Lightformer
            form="rect"
            intensity={1.3}
            color="#8E96A8"
            position={[7, -0.5, 2]}
            rotation={[0, -Math.PI * 0.38, 0]}
            scale={[6, 9, 1]}
          />
          <Lightformer
            form="ring"
            intensity={0.9}
            color="#B86B43"
            position={[0, -4, 5]}
            rotation={[-Math.PI * 0.5, 0, 0]}
            scale={[8, 8, 1]}
          />
        </Environment>

        {/* Balanced atmospheric gallery lighting */}
        <ambientLight intensity={0.34} color="#D8CFC4" />
        <directionalLight position={[4.5, 6.2, 7.5]} intensity={1.55} color="#F7E6D2" />
        <pointLight position={[-5.5, 2.2, 4.5]} intensity={18} distance={18} decay={2} color="#D49B6A" />
        <pointLight position={[5.2, -1.8, 3.5]} intensity={12} distance={16} decay={2} color="#7F8AA0" />
        <pointLight position={[0, -0.8, 2.2]} intensity={8} distance={12} decay={2} color="#B86B43" />

        <SceneRig />

        <HeroScene />
        <CrystalScene />
        <PortalScene />
        <ParticlesScene />
      </Canvas>
    </div>
  )
}
