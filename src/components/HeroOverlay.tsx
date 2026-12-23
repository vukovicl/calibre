import { useEffect, useRef } from 'react'
import { experienceState, smoothstep } from '../utils/experienceState'

export function HeroOverlay() {
  const heroRef = useRef<HTMLDivElement>(null)
  const hintRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let rafId = 0

    const tick = () => {
      const sp = experienceState.scrollProgress
      const motionScale = experienceState.reducedMotion ? 0 : 1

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

      const hintEl = hintRef.current
      if (hintEl) {
        const exit = smoothstep(0.015, 0.16, sp)
        const opacity = 1 - exit
        const translateY = -exit * 14 * motionScale
        hintEl.style.opacity = opacity.toFixed(4)
        hintEl.style.transform = `translate3d(0, ${translateY.toFixed(2)}px, 0)`
        hintEl.style.visibility = opacity < 0.01 ? 'hidden' : 'visible'
      }

      rafId = window.requestAnimationFrame(tick)
    }

    rafId = window.requestAnimationFrame(tick)
    return () => window.cancelAnimationFrame(rafId)
  }, [])

  return (
    <div className="fixed inset-x-0 top-0 z-10 h-[100dvh] pointer-events-none select-none overflow-hidden">
      {/* Phase 1 — Monumental Hero Typography lifted above the live GPGPU particle clock */}
      <div
        ref={heroRef}
        className="absolute inset-0 flex flex-col items-center justify-center px-6 text-center will-change-transform"
      >
        <div className="calibre-title-scrim relative flex -translate-y-12 flex-col items-center px-8 py-10 sm:-translate-y-16 sm:px-14 sm:py-12">
          <p className="mb-3 font-mono text-[10px] tracking-[0.38em] text-rosegold/85 uppercase sm:mb-4 sm:text-[11px]">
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
        </div>
      </div>

      {/* Bottom cue positioned cleanly below the HH:MM:SS particle clock */}
      <div
        ref={hintRef}
        className="absolute inset-x-0 bottom-[max(5.25rem,calc(env(safe-area-inset-bottom)+4.5rem))] flex flex-col items-center px-6 text-center will-change-transform sm:bottom-24"
      >
        <div
          className="h-px w-24 bg-gradient-to-r from-transparent via-rosegold/60 to-transparent sm:w-32"
          aria-hidden="true"
        />
        <p className="mt-3 font-mono text-[10px] tracking-[0.32em] text-ivory/50 uppercase">
          Scroll to enter
        </p>
      </div>
    </div>
  )
}
