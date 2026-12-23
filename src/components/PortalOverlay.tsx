import { useEffect, useRef } from 'react'
import { clamp01, experienceState, smoothstep } from '../utils/experienceState'

export function PortalOverlay() {
  const promptRef = useRef<HTMLDivElement>(null)
  const flashRef = useRef<HTMLDivElement>(null)
  const leftHudRef = useRef<HTMLDivElement>(null)
  const rightHudRef = useRef<HTMLDivElement>(null)
  const depthTickRef = useRef<HTMLDivElement>(null)
  const rotValueRef = useRef<HTMLSpanElement>(null)

  useEffect(() => {
    let rafId = 0

    const tick = () => {
      const sp = experienceState.scrollProgress
      const motionScale = experienceState.reducedMotion ? 0 : 1

      // Side technical HUD visible before deep tunnel dive (0.47 -> 0.69)
      const sideEnter = smoothstep(0.47, 0.56, sp)
      const sideDiveOut = smoothstep(0.6, 0.69, sp)
      const sideOpacity = sideEnter * (1 - sideDiveOut) * 0.48
      const sideSlide = sideDiveOut * 36 * motionScale

      if (leftHudRef.current) {
        leftHudRef.current.style.opacity = sideOpacity.toFixed(4)
        leftHudRef.current.style.transform = `translate3d(${(-sideSlide).toFixed(2)}px, -50%, 0)`
        leftHudRef.current.style.visibility = sideOpacity < 0.01 ? 'hidden' : 'visible'
      }

      if (rightHudRef.current) {
        rightHudRef.current.style.opacity = sideOpacity.toFixed(4)
        rightHudRef.current.style.transform = `translate3d(${sideSlide.toFixed(2)}px, -50%, 0)`
        rightHudRef.current.style.visibility = sideOpacity < 0.01 ? 'hidden' : 'visible'
      }

      if (depthTickRef.current) {
        const depthT = clamp01((sp - 0.5) / 0.25)
        depthTickRef.current.style.transform = `translate3d(0, ${(depthT * 96).toFixed(1)}px, 0)`
      }

      if (rotValueRef.current && sideOpacity > 0.01) {
        rotValueRef.current.textContent = `ROT ${experienceState.portalRotationDeg.toFixed(1).padStart(5, '0')}°`
      }

      // Subtle italic bottom prompt fading in cleanly after the sapphire dive (0.53 -> 0.59)
      const promptEl = promptRef.current
      if (promptEl) {
        const enter = smoothstep(0.53, 0.59, sp)
        const leave = 1 - smoothstep(0.7, 0.74, sp)
        const opacity = enter * leave
        const yOff = ((1 - enter) * 14 - (1 - leave) * 10) * motionScale

        promptEl.style.opacity = opacity.toFixed(4)
        promptEl.style.transform = `translate3d(0, ${yOff.toFixed(2)}px, 0)`
        promptEl.style.visibility = opacity < 0.01 ? 'hidden' : 'visible'
      }

      // Warm white-gold transition flash bridging the deep portal core into Phase 4
      const flashEl = flashRef.current
      if (flashEl) {
        const rise = smoothstep(0.68, 0.748, sp)
        const fall = 1 - smoothstep(0.752, 0.815, sp)
        const flashOpacity = rise * fall * 0.78

        flashEl.style.opacity = flashOpacity.toFixed(4)
        flashEl.style.visibility = flashOpacity < 0.005 ? 'hidden' : 'visible'
      }

      rafId = window.requestAnimationFrame(tick)
    }

    rafId = window.requestAnimationFrame(tick)
    return () => window.cancelAnimationFrame(rafId)
  }, [])

  return (
    <div
      className="fixed inset-x-0 top-0 z-20 h-[100dvh] pointer-events-none select-none overflow-hidden"
      style={{ textShadow: '0 2px 16px rgba(10, 11, 14, 0.95)' }}
    >
      {/* Left edge technical telemetry & vertical depth scale */}
      <div
        ref={leftHudRef}
        className="absolute top-1/2 left-6 hidden flex-col items-start gap-4 font-mono text-[9px] tracking-[0.26em] text-ivory uppercase will-change-transform md:flex lg:left-9"
        style={{ opacity: 0, visibility: 'hidden' }}
        aria-hidden="true"
      >
        <div className="flex flex-col gap-1.5">
          <span className="text-rosegold">CALIBRE // 03</span>
          <span className="text-ivory/80">FREQ 28,800 VPH</span>
        </div>

        <div className="relative ml-1 h-28 w-px bg-ivory/22">
          <div
            ref={depthTickRef}
            className="absolute top-0 -left-[3px] h-2 w-[7px] border border-rosegold bg-rosegold/40"
          />
        </div>
      </div>

      {/* Right edge technical telemetry & live rotation readout */}
      <div
        ref={rightHudRef}
        className="absolute top-1/2 right-6 hidden flex-col items-end gap-2 font-mono text-[9px] tracking-[0.26em] text-ivory uppercase will-change-transform md:flex lg:right-9"
        style={{ opacity: 0, visibility: 'hidden' }}
        aria-hidden="true"
      >
        <span className="text-rosegold">JEWELS 38</span>
        <span className="text-ivory/80">ESCAPE GEAR TRAIN</span>
        <span ref={rotValueRef} className="mt-1 tabular-nums text-ivory/72">
          ROT 000.0°
        </span>
      </div>

      {/* Subtle italic bottom prompt */}
      <div
        ref={promptRef}
        className="absolute inset-x-0 bottom-[max(5.25rem,calc(env(safe-area-inset-bottom)+4.5rem))] flex items-center justify-center gap-4 px-6 will-change-transform sm:bottom-24"
        style={{ opacity: 0, visibility: 'hidden' }}
      >
        <span
          className="h-px w-8 bg-gradient-to-r from-transparent to-rosegold/55 sm:w-14"
          aria-hidden="true"
        />
        <p className="font-editorial text-lg italic tracking-[0.08em] text-ivory/82 sm:text-xl">
          Scroll through the calibre
        </p>
        <span
          className="h-px w-8 bg-gradient-to-l from-transparent to-rosegold/55 sm:w-14"
          aria-hidden="true"
        />
      </div>

      {/* Central white-gold transition flash into Phase 4 */}
      <div
        ref={flashRef}
        className="absolute inset-0 will-change-opacity"
        style={{
          opacity: 0,
          visibility: 'hidden',
          background:
            'radial-gradient(circle at 50% 50%, rgba(255, 248, 236, 0.96) 0%, rgba(246, 216, 174, 0.72) 28%, rgba(212, 155, 106, 0.34) 58%, rgba(10, 11, 14, 0) 88%)',
        }}
        aria-hidden="true"
      />
    </div>
  )
}
