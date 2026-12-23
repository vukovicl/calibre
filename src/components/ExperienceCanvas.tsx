import { useEffect, useRef } from 'react'
import { Environment, Lightformer } from '@react-three/drei'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { Bloom, EffectComposer, Noise, Vignette } from '@react-three/postprocessing'
import { BlendFunction } from 'postprocessing'
import * as THREE from 'three'
import { CrystalScene } from '../scenes/CrystalScene'
import { HeroScene } from '../scenes/HeroScene'
import { ParticlesScene } from '../scenes/ParticlesScene'
import { PortalScene } from '../scenes/PortalScene'
import { audioEngine } from '../utils/audio'
import { useDeviceProfile } from '../utils/device'
import { experienceState, smoothstep } from '../utils/experienceState'

function SceneRig() {
  const { camera } = useThree()
  const lookTarget = useRef(new THREE.Vector3(0, 0, -0.6))
  const prevScrollProgressRef = useRef<number | null>(null)
  const smoothedScrollVelRef = useRef(0)

  useEffect(() => {
    return () => {
      audioEngine.updateScrollGears(0, 0, 0)
    }
  }, [])

  useFrame((_, rawDelta) => {
    const delta = Math.min(rawDelta, 0.05)

    // Frame-rate-independent lerp damping (~0.06 at 60fps) for silky smoothScrollProgress
    const lerpAlpha = experienceState.reducedMotion ? 1 : 1 - Math.pow(1 - 0.06, delta * 60)
    const pointerDamp = experienceState.reducedMotion ? 12 : 4.5

    experienceState.scrollProgress = THREE.MathUtils.lerp(
      experienceState.scrollProgress,
      experienceState.targetScrollProgress,
      lerpAlpha,
    )

    const sp = experienceState.scrollProgress

    // Mechanical winding-gear scroll audio (micro ratchet clicks + subtle whir + Portal depth)
    if (prevScrollProgressRef.current === null) {
      prevScrollProgressRef.current = sp
    }
    const scrollDelta = Math.abs(sp - prevScrollProgressRef.current)
    prevScrollProgressRef.current = sp
    const instantVelNorm = Math.min(1, scrollDelta / Math.max(0.004, delta * 0.42))
    smoothedScrollVelRef.current = THREE.MathUtils.damp(
      smoothedScrollVelRef.current,
      instantVelNorm,
      instantVelNorm > smoothedScrollVelRef.current ? 14 : 7,
      delta,
    )
    // Strict gate: scroll gear audio plays EXCLUSIVELY inside Section 3 (Portal)
    const portalAudioGate =
      smoothstep(0.48, 0.53, sp) *
      (1 - smoothstep(0.71, 0.76, sp))
    audioEngine.updateScrollGears(scrollDelta, smoothedScrollVelRef.current, portalAudioGate)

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

    // Single C1-continuous camera Z-trajectory across all 4 phases (zero kinks/branches):
    //   sp = 0.00 ->  8.00  (Hero gallery)
    //   sp = 0.34 ->  4.77  (Crystal macro)
    //   sp = 0.50 ->  3.25  (Dive into sapphire)
    //   sp = 0.58 -> -1.83  (Portal entrance framing all 8 layers)
    //   sp = 0.75 -> -20.23 (Portal core flash)
    //   sp = 0.92 -> -22.54 (Phase 4 Anatomy)
    const portalFly = THREE.MathUtils.smoothstep(sp, 0.5, 0.78)
    const targetZ = 8.0 - sp * 9.5 - 21.8 * portalFly

    const portalTighten = 1 - smoothstep(0.55, 0.75, sp) * 0.55
    const parallaxScale = (experienceState.reducedMotion ? 0.15 : 1.0) * portalTighten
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
  const device = useDeviceProfile()

  return (
    <div className="fixed inset-x-0 top-0 z-0 h-[100dvh] bg-obsidian" aria-hidden="true">
      <Canvas
        dpr={device.dpr}
        camera={{ position: [0, 0, 8], fov: 42, near: 0.1, far: 45 }}
        gl={{
          antialias: true,
          powerPreference: 'high-performance',
          toneMapping: THREE.ACESFilmicToneMapping,
          toneMappingExposure: 1.08,
        }}
      >
        <color attach="background" args={['#0A0B0E']} />
        <fog attach="fog" args={['#0A0B0E', 9.0, 28]} />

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

        {/* Subtle cinematic post-processing tuned for 60+ FPS */}
        <EffectComposer multisampling={0} frameBufferType={THREE.HalfFloatType}>
          <Bloom
            mipmapBlur
            levels={device.isMobile ? 4 : 8}
            luminanceThreshold={0.75}
            luminanceSmoothing={0.22}
            intensity={0.45}
          />
          <Noise opacity={0.035} blendFunction={BlendFunction.SOFT_LIGHT} />
          <Vignette eskil={false} offset={0.22} darkness={0.58} />
        </EffectComposer>
      </Canvas>
    </div>
  )
}
