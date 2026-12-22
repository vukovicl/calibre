import { useEffect, useRef, useState } from 'react'
import { ArrowUpRight } from 'lucide-react'
import {
  CRYSTAL_CHAPTERS,
  experienceState,
  scrollToPhase,
  setCrystalChapter,
  smoothstep,
  subscribeCrystalChapter,
  type CrystalChapterIndex,
} from '../utils/experienceState'

export function CrystalOverlay() {
  const [chapterIndex, setChapterIndex] = useState<CrystalChapterIndex>(
    experienceState.crystalChapter,
  )
  const [isInteractive, setIsInteractive] = useState(false)

  const containerRef = useRef<HTMLDivElement>(null)
  const leftCalloutRef = useRef<HTMLDivElement>(null)
  const rightCalloutRef = useRef<HTMLDivElement>(null)
  const interactiveRef = useRef(false)

  useEffect(() => {
    return subscribeCrystalChapter(setChapterIndex)
  }, [])

  useEffect(() => {
    let rafId = 0

    const tick = () => {
      const sp = experienceState.scrollProgress
      const enter = smoothstep(0.2, 0.3, sp)
      const leave = 1 - smoothstep(0.44, 0.52, sp)
      const opacity = enter * leave
      const motionScale = experienceState.reducedMotion ? 0 : 1

      const container = containerRef.current
      if (container) {
        container.style.opacity = opacity.toFixed(4)
        container.style.visibility = opacity < 0.01 ? 'hidden' : 'visible'
      }

      if (leftCalloutRef.current) {
        const xOff = (-(1 - enter) * 20 + (1 - leave) * -14) * motionScale
        leftCalloutRef.current.style.transform = `translate3d(${xOff.toFixed(2)}px, 0, 0)`
      }

      if (rightCalloutRef.current) {
        const xOff = ((1 - enter) * 20 + (1 - leave) * 14) * motionScale
        rightCalloutRef.current.style.transform = `translate3d(${xOff.toFixed(2)}px, 0, 0)`
      }

      const nextInteractive = opacity > 0.35
      if (nextInteractive !== interactiveRef.current) {
        interactiveRef.current = nextInteractive
        setIsInteractive(nextInteractive)
      }

      rafId = window.requestAnimationFrame(tick)
    }

    rafId = window.requestAnimationFrame(tick)
    return () => window.cancelAnimationFrame(rafId)
  }, [])

  const activeChapter = CRYSTAL_CHAPTERS[chapterIndex]

  return (
    <div
      ref={containerRef}
      className="fixed inset-0 z-20 pointer-events-none select-none overflow-hidden"
      style={{ opacity: 0, visibility: 'hidden' }}
      inert={!isInteractive}
    >
      {/* Left technical callout pointing to the crown of the sapphire crystal */}
      <div
        ref={leftCalloutRef}
        className="absolute top-[22%] left-6 flex items-start will-change-transform sm:top-[24%] sm:left-10 md:left-[7%] lg:left-[8%]"
      >
        <div className="relative max-w-[16rem] sm:max-w-[19rem]">
          <p className="font-mono text-[10px] tracking-[0.3em] text-rosegold uppercase sm:text-[11px]">
            CALIBRE {activeChapter.code} / {activeChapter.total}
          </p>

          <h2
            key={activeChapter.code}
            className="mt-2 font-display text-2xl font-normal leading-tight tracking-[0.2em] text-ivory sm:text-4xl lg:text-[2.75rem]"
            style={{
              textShadow: '0 6px 28px rgba(10, 11, 14, 0.85)',
            }}
          >
            {activeChapter.title}
          </h2>

          <p className="mt-2 font-editorial text-base italic tracking-[0.04em] text-ivory/78 sm:text-lg">
            {activeChapter.subtitle}
          </p>

          <p className="mt-3 font-mono text-[9px] tracking-[0.26em] text-ivory/48 uppercase sm:text-[10px]">
            {activeChapter.spec}
          </p>
        </div>

        {/* Crisp 1px rose-gold leader line aiming toward the top facet of the crystal */}
        <svg
          className="mt-2 hidden h-12 w-28 shrink-0 text-rosegold/75 md:block lg:w-44 xl:w-56"
          viewBox="0 0 220 48"
          fill="none"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <path d="M0 10 H148 L210 38" stroke="currentColor" strokeWidth="0.9" />
          <circle cx="212" cy="39" r="3" stroke="currentColor" strokeWidth="0.9" />
          <circle cx="212" cy="39" r="1.2" fill="currentColor" />
        </svg>
      </div>

      {/* Bottom-right technical leader line, action CTA & 01 / 02 calibre switcher */}
      <div
        ref={rightCalloutRef}
        className="absolute right-6 bottom-24 flex flex-col items-end will-change-transform sm:right-10 sm:bottom-28 md:right-[7%] lg:right-[8%]"
      >
        <div className="flex items-start">
          {/* Crisp 1px rose-gold leader line descending from lower-right crystal edge */}
          <svg
            className="mr-3 -mt-6 hidden h-14 w-28 shrink-0 text-rosegold/70 md:block lg:w-40 xl:w-52"
            viewBox="0 0 200 56"
            fill="none"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            <circle cx="8" cy="9" r="3" stroke="currentColor" strokeWidth="0.9" />
            <circle cx="8" cy="9" r="1.2" fill="currentColor" />
            <path d="M11 10 L76 42 H200" stroke="currentColor" strokeWidth="0.9" />
          </svg>

          <div className="flex flex-col items-end gap-4">
            <button
              type="button"
              onClick={() => scrollToPhase(2)}
              className="group pointer-events-auto inline-flex min-h-[38px] cursor-pointer items-center gap-2.5 border border-rosegold/45 bg-obsidian/70 px-5 py-2 font-mono text-[11px] tracking-[0.2em] text-ivory uppercase backdrop-blur-sm transition-colors duration-200 hover:border-rosegold hover:bg-rosegold/12 hover:text-rosegold"
            >
              <span>Enter mechanism</span>
              <ArrowUpRight
                className="h-3.5 w-3.5 text-rosegold transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5"
                aria-hidden="true"
              />
            </button>

            <div className="flex items-center gap-3">
              <span className="font-mono text-[9px] tracking-[0.28em] text-ivory/45 uppercase sm:text-[10px]">
                View
              </span>

              <div
                role="group"
                aria-label="Calibre chapter"
                className="pointer-events-auto inline-flex items-center gap-1 border border-ivory/15 bg-obsidian/65 p-1 backdrop-blur-sm"
              >
                {CRYSTAL_CHAPTERS.map((chapter) => {
                  const isActive = chapterIndex === chapter.index
                  return (
                    <button
                      key={chapter.code}
                      type="button"
                      onClick={() => setCrystalChapter(chapter.index)}
                      aria-pressed={isActive}
                      aria-label={`Calibre ${chapter.code} ${chapter.title}`}
                      className={`relative min-h-[28px] min-w-[40px] cursor-pointer px-2.5 font-mono text-[10px] tracking-[0.22em] transition-colors duration-200 sm:text-[11px] ${
                        isActive
                          ? 'bg-rosegold/15 text-rosegold'
                          : 'text-ivory/55 hover:text-ivory'
                      }`}
                    >
                      {chapter.code}
                      {isActive && (
                        <span
                          className="absolute inset-x-1.5 bottom-0 h-px bg-rosegold"
                          aria-hidden="true"
                        />
                      )}
                    </button>
                  )
                })}
              </div>
            </div>
          </div>
        </div>

        <p className="mt-3 hidden font-mono text-[9px] tracking-[0.24em] text-ivory/38 uppercase sm:block">
          Sweep cursor to reveal engraving
        </p>
      </div>
    </div>
  )
}
