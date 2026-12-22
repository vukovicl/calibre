import { useEffect, useRef } from 'react'
import { EXPERIENCE_PHASES, experienceState, smoothstep } from '../utils/experienceState'

export function HeroOverlay() {
  const heroRef = useRef<HTMLDivElement>(null)
  const chapterRefs = useRef<Array<HTMLDivElement | null>>([null, null, null])

  useEffect(() => {
    let rafId = 0

    const tick = () => {
      const sp = experienceState.scrollProgress
      const motionScale = experienceState.reducedMotion ? 0 : 1

      // Phase 1 Hero Typography
      const heroEl = heroRef.current
      if (heroEl) {
        const exit = smoothstep(0.015, 0.2, sp)
        const opacity = 1 - exit
        const translateY = -exit * 38 * motionScale
        const scale = 1 + exit * 0.055 * motionScale

        heroEl.style.opacity = opacity.toFixed(4)
        heroEl.style.transform = `translate3d(0, ${translateY.toFixed(2)}px, 0) scale(${scale.toFixed(4)})`
        heroEl.style.visibility = opacity < 0.01 ? 'hidden' : 'visible'
      }

      // Placeholder chapter editorial overlays for Phases 2, 3, and 4
      const bands: Array<[number, number, number, number]> = [
        [0.2, 0.31, 0.44, 0.53], // 02 MECHANISM
        [0.45, 0.55, 0.69, 0.78], // 03 PORTAL
        [0.7, 0.81, 1.05, 1.15], // 04 ANATOMY
      ]

      bands.forEach(([inStart, inEnd, outStart, outEnd], idx) => {
        const el = chapterRefs.current[idx]
        if (!el) return
        const enter = smoothstep(inStart, inEnd, sp)
        const leave = 1 - smoothstep(outStart, outEnd, sp)
        const opacity = enter * leave
        const yOffset = (1 - enter) * 24 * motionScale - (1 - leave) * 24 * motionScale

        el.style.opacity = opacity.toFixed(4)
        el.style.transform = `translate3d(0, ${yOffset.toFixed(2)}px, 0)`
        el.style.visibility = opacity < 0.01 ? 'hidden' : 'visible'
      })

      rafId = window.requestAnimationFrame(tick)
    }

    rafId = window.requestAnimationFrame(tick)
    return () => window.cancelAnimationFrame(rafId)
  }, [])

  return (
    <div className="fixed inset-0 z-10 pointer-events-none select-none overflow-hidden">
      {/* Phase 1 — Monumental Hero Typography */}
      <div
        ref={heroRef}
        className="absolute inset-0 flex flex-col items-center justify-center px-6 text-center will-change-transform"
      >
        <div className="calibre-title-scrim relative flex flex-col items-center px-8 py-12 sm:px-14 sm:py-16">
          <p className="mb-4 font-mono text-[10px] tracking-[0.38em] text-rosegold/85 uppercase sm:text-[11px]">
            CAL. 01 // ANATOMY OF MECHANICAL TIME
          </p>

          <p className="mb-2 font-editorial text-xl italic tracking-[0.06em] text-ivory/90 sm:mb-3 sm:text-2xl md:text-3xl">
            Precision beyond the dial
          </p>

          <h1
            className="font-display text-5xl font-normal leading-none tracking-[0.26em] text-ivory sm:text-7xl md:text-8xl lg:text-[7.2rem]"
            style={{
              textShadow:
                '0 10px 42px rgba(10, 11, 14, 0.9), 0 2px 18px rgba(212, 155, 106, 0.16)',
            }}
          >
            CALIBRE
          </h1>

          <div
            className="mt-6 h-px w-24 bg-gradient-to-r from-transparent via-rosegold/60 to-transparent sm:w-32"
            aria-hidden="true"
          />

          <p className="mt-4 font-mono text-[10px] tracking-[0.32em] text-ivory/50 uppercase">
            Scroll to enter
          </p>
        </div>
      </div>

      {/* Phases 2-4 — Understated editorial placeholder titles */}
      {EXPERIENCE_PHASES.slice(1).map((phase, idx) => (
        <div
          key={phase.code}
          ref={(node) => {
            chapterRefs.current[idx] = node
          }}
          className="absolute inset-0 flex flex-col items-center justify-center px-6 text-center will-change-transform"
          style={{ opacity: 0, visibility: 'hidden' }}
          aria-hidden="true"
        >
          <p className="mb-3 font-mono text-[10px] tracking-[0.42em] text-rosegold/85 uppercase sm:text-[11px]">
            {phase.code} // {phase.label}
          </p>
          <h2 className="font-display text-3xl font-normal tracking-[0.24em] text-ivory/92 sm:text-5xl md:text-6xl">
            {phase.label}
          </h2>
          <p className="mt-3 font-editorial text-lg italic tracking-[0.06em] text-ivory/65 sm:text-xl">
            {phase.subtitle} — Chapter awaiting assembly
          </p>
        </div>
      ))}
    </div>
  )
}
