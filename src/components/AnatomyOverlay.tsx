import { useEffect, useRef, useState } from 'react'
import { MoveLeft, MoveRight } from 'lucide-react'
import { audioEngine } from '../utils/audio'
import {
  ANATOMY_MODELS,
  experienceState,
  setAnatomyModel,
  smoothstep,
  stepAnatomyModel,
  subscribeAnatomyModel,
  subscribeAnatomySwipeHint,
  type AnatomyModelIndex,
} from '../utils/experienceState'

const TEXT_SHADOW = '0 2px 16px rgba(10, 11, 14, 0.95)'

export function AnatomyOverlay() {
  const [activeIndex, setActiveIndex] = useState<AnatomyModelIndex>(experienceState.anatomyModel)
  const [isInteractive, setIsInteractive] = useState(false)
  const [hintDismissed, setHintDismissed] = useState(experienceState.anatomySwipeHintDismissed)

  const containerRef = useRef<HTMLDivElement>(null)
  const interactiveRef = useRef(false)

  useEffect(() => {
    const unsubModel = subscribeAnatomyModel(setActiveIndex)
    const unsubHint = subscribeAnatomySwipeHint(setHintDismissed)
    return () => {
      unsubModel()
      unsubHint()
    }
  }, [])

  // Keyboard ArrowLeft / ArrowRight navigation while Phase 4 is active
  useEffect(() => {
    if (!isInteractive) return

    const handleKeyDown = (event: KeyboardEvent) => {
      if (document.querySelector('dialog[open]')) return
      if (event.key === 'ArrowRight') {
        audioEngine.playClick()
        stepAnatomyModel(1)
      } else if (event.key === 'ArrowLeft') {
        audioEngine.playClick()
        stepAnatomyModel(-1)
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isInteractive])

  useEffect(() => {
    let rafId = 0

    const tick = () => {
      const sp = experienceState.scrollProgress
      // Smooth fade-in after exiting the Phase 3 portal glow
      const enter = smoothstep(0.75, 0.83, sp)
      const motionScale = experienceState.reducedMotion ? 0 : 1
      const yOff = (1 - enter) * 16 * motionScale

      const container = containerRef.current
      if (container) {
        container.style.opacity = enter.toFixed(4)
        container.style.transform = `translate3d(0, ${yOff.toFixed(2)}px, 0)`
        container.style.visibility = enter < 0.01 ? 'hidden' : 'visible'
      }

      const nextInteractive = enter > 0.35
      if (nextInteractive !== interactiveRef.current) {
        interactiveRef.current = nextInteractive
        setIsInteractive(nextInteractive)
      }

      rafId = window.requestAnimationFrame(tick)
    }

    rafId = window.requestAnimationFrame(tick)
    return () => window.cancelAnimationFrame(rafId)
  }, [])

  const activeModel = ANATOMY_MODELS[activeIndex]

  return (
    <div
      ref={containerRef}
      className="fixed inset-x-0 top-0 z-20 h-[100dvh] pointer-events-none select-none overflow-hidden"
      style={{ opacity: 0, visibility: 'hidden', textShadow: TEXT_SHADOW }}
      inert={!isInteractive}
    >
      {/* Left & Right edge arrow navigation (44x44px hit-box, comfortable thumb height on mobile) */}
      <button
        type="button"
        onClick={() => {
          audioEngine.playClick()
          stepAnatomyModel(-1)
        }}
        aria-label="Previous sculpture"
        className="group pointer-events-auto absolute top-[56%] left-3 flex h-11 w-11 -translate-y-1/2 cursor-pointer items-center justify-center text-ivory/60 transition-colors duration-200 hover:text-rosegold sm:left-7 md:top-1/2 md:left-10"
      >
        <MoveLeft
          className="h-5 w-5 stroke-[1.2] transition-transform duration-200 group-hover:-translate-x-1"
          aria-hidden="true"
        />
      </button>

      <button
        type="button"
        onClick={() => {
          audioEngine.playClick()
          stepAnatomyModel(1)
        }}
        aria-label="Next sculpture"
        className="group pointer-events-auto absolute top-[56%] right-3 flex h-11 w-11 -translate-y-1/2 cursor-pointer items-center justify-center text-ivory/60 transition-colors duration-200 hover:text-rosegold sm:right-7 md:top-1/2 md:right-10"
      >
        <MoveRight
          className="h-5 w-5 stroke-[1.2] transition-transform duration-200 group-hover:translate-x-1"
          aria-hidden="true"
        />
      </button>

      {/* Bottom minimalist museum gallery strip */}
      <div className="absolute inset-x-0 bottom-[max(5.5rem,calc(env(safe-area-inset-bottom)+4.75rem))] px-4 sm:bottom-24 sm:px-8 md:px-10">
        <div className="mx-auto grid w-full max-w-6xl grid-cols-1 items-end gap-3 md:grid-cols-[1fr_auto_1fr]">
          {/* Bottom-left counter in Cormorant Garamond italic */}
          <div className="hidden flex-col items-start md:flex">
            <p className="font-editorial text-2xl italic tracking-[0.06em] text-rosegold">
              {activeModel.code} <span className="text-ivory/35">/ {activeModel.total}</span>
            </p>
            <p className="mt-0.5 font-mono text-[9px] tracking-[0.24em] text-ivory/45 uppercase">
              {activeModel.spec}
            </p>
          </div>

          {/* Bottom-center serif italic title above [ CHRONOGRAPH ] TOURBILLON BALANCE WHEEL */}
          <div className="flex flex-col items-center text-center">
            <p
              className={`mb-2 font-mono text-[9px] tracking-[0.28em] text-rosegold/75 uppercase transition-opacity duration-500 md:hidden ${
                hintDismissed ? 'opacity-0' : 'opacity-100'
              }`}
              aria-hidden={hintDismissed}
            >
              Swipe to scatter
            </p>

            <p className="mb-1 font-editorial text-lg italic tracking-[0.06em] text-rosegold md:hidden">
              {activeModel.code} / {activeModel.total}
            </p>

            <h2
              key={activeModel.code}
              className="font-editorial text-2xl italic tracking-[0.04em] text-ivory sm:text-4xl"
              style={{ textShadow: '0 2px 18px rgba(10, 11, 14, 0.96)' }}
            >
              {activeModel.title}
            </h2>

            <div
              role="group"
              aria-label="Anatomy sculptures"
              className="pointer-events-auto mt-2.5 flex flex-nowrap items-center justify-center gap-3 whitespace-nowrap sm:gap-5"
            >
              {ANATOMY_MODELS.map((model) => {
                const isActive = activeIndex === model.index
                return (
                  <button
                    key={model.code}
                    type="button"
                    onClick={() => {
                      audioEngine.playClick()
                      setAnatomyModel(model.index)
                    }}
                    aria-pressed={isActive}
                    style={{ textShadow: TEXT_SHADOW }}
                    className={`min-h-[32px] cursor-pointer px-1 py-1 font-mono text-[10px] tracking-[0.16em] uppercase transition-colors duration-200 sm:px-1.5 sm:text-[11px] sm:tracking-[0.2em] ${
                      isActive ? 'text-rosegold' : 'text-ivory/52 hover:text-ivory'
                    }`}
                  >
                    <span className="sm:hidden">
                      {isActive ? `[ ${model.mobileLabel} ]` : model.mobileLabel}
                    </span>
                    <span className="hidden sm:inline">
                      {isActive ? `[ ${model.shortLabel} ]` : model.shortLabel}
                    </span>
                  </button>
                )
              })}
            </div>
          </div>

          {/* Bottom-right understated drag hint */}
          <div className="hidden justify-end md:flex">
            <p className="font-mono text-[9px] tracking-[0.26em] text-ivory/40 uppercase">
              Grab to rotate
            </p>
          </div>
        </div>
      </div>
    </div>
  )
}
