import { useEffect } from 'react'
import Lenis from 'lenis'
import { AnatomyOverlay } from './components/AnatomyOverlay'
import { CrystalOverlay } from './components/CrystalOverlay'
import { ExperienceCanvas } from './components/ExperienceCanvas'
import { HeroOverlay } from './components/HeroOverlay'
import { Hud } from './components/Hud'
import { PortalOverlay } from './components/PortalOverlay'
import { Preloader } from './components/Preloader'
import { clamp01, EXPERIENCE_PHASES, experienceState } from './utils/experienceState'

function App() {
  useEffect(() => {
    const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)')
    const syncReducedMotion = () => {
      experienceState.reducedMotion = motionQuery.matches
    }
    syncReducedMotion()
    motionQuery.addEventListener('change', syncReducedMotion)

    const lenis = new Lenis({
      duration: 1.25,
      smoothWheel: !motionQuery.matches,
      syncTouch: false,
      wheelMultiplier: 0.9,
      touchMultiplier: 1.5,
      easing: (t: number) => 1 - Math.pow(1 - t, 3),
    })
    experienceState.lenis = lenis

    const updateProgressFromScroll = () => {
      const limit = Math.max(
        1,
        document.documentElement.scrollHeight - window.innerHeight,
      )
      experienceState.targetScrollProgress = clamp01(window.scrollY / limit)
    }

    lenis.on('scroll', (instance) => {
      const limit = instance.limit > 0 ? instance.limit : 1
      experienceState.targetScrollProgress = clamp01(instance.scroll / limit)
      experienceState.scrollVelocity = instance.velocity
    })

    updateProgressFromScroll()

    let rafId = 0
    const onFrame = (time: number) => {
      lenis.raf(time)
      rafId = window.requestAnimationFrame(onFrame)
    }
    rafId = window.requestAnimationFrame(onFrame)

    const handlePointerMove = (event: PointerEvent) => {
      experienceState.pointer.x = (event.clientX / window.innerWidth) * 2 - 1
      experienceState.pointer.y = -(event.clientY / window.innerHeight) * 2 + 1
      experienceState.pointerActive = true
    }

    const handlePointerLeave = () => {
      experienceState.pointerActive = false
    }

    window.addEventListener('pointermove', handlePointerMove, { passive: true })
    window.addEventListener('resize', updateProgressFromScroll, { passive: true })
    document.addEventListener('pointerleave', handlePointerLeave)

    return () => {
      window.cancelAnimationFrame(rafId)
      motionQuery.removeEventListener('change', syncReducedMotion)
      window.removeEventListener('pointermove', handlePointerMove)
      window.removeEventListener('resize', updateProgressFromScroll)
      document.removeEventListener('pointerleave', handlePointerLeave)
      lenis.destroy()
      experienceState.lenis = null
    }
  }, [])

  return (
    <div className="relative min-h-[100dvh] bg-obsidian text-ivory">
      {/* Luxury 1.5s preloader with golden 00% -> 100% counter */}
      <Preloader />

      {/* Single fullscreen fixed 3D Canvas */}
      <ExperienceCanvas />

      {/* Fixed minimalist HUD & top-layer navigation drawer */}
      <Hud />

      {/* Main scroll-driven editorial layer */}
      <main className="relative z-10">
        <section className="sr-only" aria-label="About CALIBRE">
          <h2>CALIBRE — Anatomy of Mechanical Time</h2>
          <p>
            An interactive 3D horology showcase crafted by{' '}
            <a href="https://lvukovic.com/" rel="noopener">
              Luka Vuković
            </a>
            , exploring mechanical watchmaking across four chapters.
          </p>
          <ol>
            <li>01 INTRO — Blueprint Gallery and live GPGPU particle digital clock.</li>
            <li>
              02 MECHANISM — Faceted sapphire crystal optical window with Tourbillon and Engraving
              macro chapters and organic cursor reveal.
            </li>
            <li>
              03 PORTAL — Concentric haute horlogerie escapement gear tunnel with brushed titanium,
              rose gold, blued screws, and synthetic ruby chatons.
            </li>
            <li>
              04 ANATOMY — Interactive GPGPU particle sculptures morphing between the Chronograph
              Calibre, Flying Tourbillon, and Balance Wheel.
            </li>
          </ol>
        </section>

        <HeroOverlay />
        <CrystalOverlay />
        <PortalOverlay />
        <AnatomyOverlay />

        {/* 500svh scroll track mapped linearly to scrollProgress (0.0 -> 1.0) */}
        <div className="pointer-events-none h-[500svh]" aria-hidden="true">
          {EXPERIENCE_PHASES.map((phase) => (
            <div key={phase.code} id={`phase-${phase.code}`} className="h-[125svh]" />
          ))}
        </div>
      </main>
    </div>
  )
}

export default App
