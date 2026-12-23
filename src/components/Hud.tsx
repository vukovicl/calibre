import { useCallback, useEffect, useRef, useState, type MouseEvent } from 'react'
import { ArrowUpRight, Menu, Volume2, VolumeX, X } from 'lucide-react'
import { audioEngine } from '../utils/audio'
import { getPortfolioUrl } from '../utils/deviceQuality'
import {
  EXPERIENCE_PHASES,
  experienceState,
  getPhaseIndex,
  scrollToPhase,
} from '../utils/experienceState'

export function Hud() {
  const [activePhase, setActivePhase] = useState<number>(0)
  const [soundPlaying, setSoundPlaying] = useState<boolean>(() => audioEngine.getIsPlaying())
  const [menuOpen, setMenuOpen] = useState<boolean>(false)
  const [portfolioUrl] = useState<string>(() => getPortfolioUrl())

  useEffect(() => {
    const unsubscribe = audioEngine.subscribe(setSoundPlaying)
    audioEngine.initAutoUnlock()
    return unsubscribe
  }, [])

  const progressBarRef = useRef<HTMLDivElement>(null)
  const dialogRef = useRef<HTMLDialogElement>(null)
  const sheetRef = useRef<HTMLDivElement>(null)
  const activePhaseRef = useRef<number>(0)

  // Drive hairline progress bar via transform and only update React state on phase change
  useEffect(() => {
    let rafId = 0

    const syncHud = () => {
      const sp = experienceState.scrollProgress
      if (progressBarRef.current) {
        progressBarRef.current.style.transform = `scaleX(${Math.max(0.012, sp).toFixed(4)})`
      }

      const nextPhase = getPhaseIndex(sp)
      if (nextPhase !== activePhaseRef.current) {
        activePhaseRef.current = nextPhase
        setActivePhase(nextPhase)
      }

      rafId = window.requestAnimationFrame(syncHud)
    }

    rafId = window.requestAnimationFrame(syncHud)
    return () => window.cancelAnimationFrame(rafId)
  }, [])

  const toggleSound = useCallback(() => {
    audioEngine.toggle()
  }, [])

  const openMenu = useCallback(() => {
    const dialog = dialogRef.current
    if (!dialog || dialog.open) return
    audioEngine.playClick()
    dialog.showModal()
    setMenuOpen(true)
  }, [])

  const closeMenu = useCallback(() => {
    const dialog = dialogRef.current
    if (!dialog || !dialog.open) return
    audioEngine.playClick()
    dialog.close()
    setMenuOpen(false)
  }, [])

  const handleDialogBackdropClick = useCallback(
    (event: MouseEvent<HTMLDialogElement>) => {
      if (sheetRef.current && !sheetRef.current.contains(event.target as Node)) {
        closeMenu()
      }
    },
    [closeMenu],
  )

  const handleNavigatePhase = useCallback(
    (phaseIndex: number) => {
      audioEngine.playClick()
      closeMenu()
      scrollToPhase(phaseIndex)
    },
    [closeMenu],
  )

  return (
    <>
      <div className="calibre-hud-safe fixed inset-x-0 top-0 z-30 h-[100dvh] pointer-events-none flex flex-col justify-between px-4 sm:px-8 md:px-10">
        {/* Top Minimalist Bar */}
        <header
          className="flex items-center justify-between gap-4"
          style={{ textShadow: '0 2px 16px rgba(10, 11, 14, 0.95)' }}
        >
          <div className="flex items-baseline gap-5">
            <button
              type="button"
              onClick={() => scrollToPhase(0)}
              className="pointer-events-auto min-h-[28px] cursor-pointer font-display text-sm tracking-[0.35em] text-ivory transition-colors duration-200 hover:text-rosegold sm:text-base"
            >
              CALIBRE
            </button>
            <span className="hidden font-mono text-[10px] tracking-[0.24em] text-ivory/40 sm:inline">
              46°12&apos;N · 06°08&apos;E
            </span>
          </div>

          <div className="pointer-events-auto flex items-center gap-2 sm:gap-4">
            <button
              type="button"
              data-sound-toggle="true"
              onClick={toggleSound}
              aria-pressed={soundPlaying}
              className="group inline-flex min-h-[32px] cursor-pointer items-center gap-2 border border-transparent px-2.5 py-1.5 font-mono text-[11px] tracking-[0.2em] text-ivory/80 uppercase transition-colors duration-200 hover:border-rosegold/30 hover:text-ivory"
            >
              {soundPlaying ? (
                <Volume2 className="h-3.5 w-3.5 text-rosegold" aria-hidden="true" />
              ) : (
                <VolumeX className="h-3.5 w-3.5 text-ivory/60 group-hover:text-rosegold" aria-hidden="true" />
              )}
              <span className="hidden sm:inline">Sound</span>
              <span
                className={`h-1.5 w-1.5 rounded-full transition-colors duration-200 ${
                  soundPlaying ? 'bg-rosegold shadow-[0_0_8px_#D49B6A]' : 'bg-ivory/25'
                }`}
                aria-hidden="true"
              />
            </button>

            <span className="h-4 w-px bg-ivory/15" aria-hidden="true" />

            <button
              type="button"
              onClick={openMenu}
              aria-expanded={menuOpen}
              aria-controls="calibre-menu-drawer"
              className="group inline-flex min-h-[32px] cursor-pointer items-center gap-2 border border-transparent px-2.5 py-1.5 font-mono text-[11px] tracking-[0.2em] text-ivory/85 uppercase transition-colors duration-200 hover:border-rosegold/30 hover:text-rosegold"
            >
              <span className="hidden sm:inline">Menu</span>
              <Menu className="h-4 w-4 text-ivory/85 group-hover:text-rosegold" aria-hidden="true" />
            </button>
          </div>
        </header>

        {/* Bottom 4-Phase Progress Indicator + discreet Portfolio return link */}
        <div className="relative flex w-full flex-col items-center sm:flex-row sm:items-end sm:justify-center">
          {/* Discreet floating link back to main portfolio domain (above bar on mobile, right-corner on >= sm) */}
          <a
            href={portfolioUrl}
            rel="noopener"
            aria-label="Back to Luka Vuković portfolio"
            onClick={() => audioEngine.playClick()}
            style={{ textShadow: '0 2px 16px rgba(10, 11, 14, 0.95)' }}
            className="pointer-events-auto mb-2 inline-flex min-h-[30px] self-end items-center gap-1.5 border border-ivory/15 bg-obsidian/65 px-3 py-1 font-mono text-[10px] tracking-[0.18em] text-ivory/75 uppercase backdrop-blur-sm transition-colors duration-200 hover:border-rosegold/55 hover:text-rosegold sm:mb-0 sm:self-auto sm:absolute sm:right-0 sm:bottom-0"
          >
            <span aria-hidden="true">←</span>
            <span>Portfolio</span>
          </a>

          <nav
            aria-label="Experience chapters"
            className="w-full max-w-xl sm:pr-28 md:pr-0 lg:max-w-2xl xl:max-w-3xl"
            style={{ textShadow: '0 2px 16px rgba(10, 11, 14, 0.95)' }}
          >
            <div className="mb-2.5 flex items-center justify-between gap-1 sm:grid sm:grid-cols-4 sm:gap-4">
              {EXPERIENCE_PHASES.map((phase, index) => {
                const isActive = activePhase === index
                return (
                  <button
                    key={phase.code}
                    type="button"
                    onClick={() => {
                      audioEngine.playClick()
                      scrollToPhase(index)
                    }}
                    aria-current={isActive ? 'step' : undefined}
                    className={`pointer-events-auto flex min-h-[28px] cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap font-mono text-[9px] tracking-[0.18em] uppercase transition-colors duration-200 sm:justify-start sm:text-[10px] sm:tracking-[0.22em] ${
                      isActive ? 'text-rosegold' : 'text-ivory/48 hover:text-ivory/90'
                    }`}
                  >
                    <span className={isActive ? 'text-rosegold' : 'text-ivory/35'}>{phase.code}</span>
                    <span className={isActive ? 'inline' : 'hidden sm:inline'}>{phase.label}</span>
                  </button>
                )
              })}
            </div>

            <div className="relative h-px w-full overflow-hidden bg-ivory/15" aria-hidden="true">
              <div
                ref={progressBarRef}
                className="h-full w-full origin-left bg-gradient-to-r from-copper via-rosegold to-ivory will-change-transform"
                style={{ transform: 'scaleX(0.012)' }}
              />
            </div>
          </nav>
        </div>
      </div>

      {/* Native top-layer navigation drawer */}
      <dialog
        ref={dialogRef}
        id="calibre-menu-drawer"
        aria-label="Navigation menu"
        className="calibre-drawer"
        onClick={handleDialogBackdropClick}
        onClose={() => setMenuOpen(false)}
      >
        <div
          ref={sheetRef}
          className="calibre-drawer-sheet flex flex-col justify-between p-7 sm:p-10"
        >
          <div>
            <div className="flex items-center justify-between border-b border-rosegold/20 pb-6">
              <div>
                <p className="font-mono text-[10px] tracking-[0.3em] text-rosegold uppercase">
                  Index · Cal. 01
                </p>
                <p className="mt-1 font-display text-lg tracking-[0.28em] text-ivory">CALIBRE</p>
              </div>
              <button
                type="button"
                onClick={closeMenu}
                aria-label="Close menu"
                autoFocus
                className="inline-flex h-10 w-10 cursor-pointer items-center justify-center border border-ivory/15 text-ivory/80 transition-colors duration-200 hover:border-rosegold/50 hover:text-rosegold"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <nav aria-label="Chapters" className="mt-10">
              <ul className="space-y-2">
                {EXPERIENCE_PHASES.map((phase, index) => {
                  const isActive = activePhase === index
                  return (
                    <li key={phase.code}>
                      <button
                        type="button"
                        onClick={() => handleNavigatePhase(index)}
                        aria-current={isActive ? 'step' : undefined}
                        className={`group flex w-full cursor-pointer items-center justify-between border-b border-ivory/10 py-4 text-left transition-colors duration-200 hover:border-rosegold/40 ${
                          isActive ? 'text-rosegold' : 'text-ivory/85 hover:text-ivory'
                        }`}
                      >
                        <div>
                          <div className="flex items-baseline gap-3">
                            <span className="font-mono text-[11px] tracking-[0.22em] text-rosegold/80">
                              {phase.code}
                            </span>
                            <span className="font-display text-lg tracking-[0.2em]">
                              {phase.label}
                            </span>
                          </div>
                          <p className="mt-1 pl-8 font-editorial text-lg italic text-ivory/55">
                            {phase.subtitle}
                          </p>
                        </div>
                        <ArrowUpRight
                          className={`h-4 w-4 transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 ${
                            isActive ? 'text-rosegold' : 'text-ivory/35 group-hover:text-rosegold'
                          }`}
                          aria-hidden="true"
                        />
                      </button>
                    </li>
                  )
                })}
              </ul>
            </nav>
          </div>

          <div className="space-y-5 border-t border-rosegold/20 pt-6">
            <div className="flex items-center justify-between">
              <span className="font-mono text-[10px] tracking-[0.26em] text-ivory/50 uppercase">
                Ambient Acoustics
              </span>
              <button
                type="button"
                data-sound-toggle="true"
                onClick={toggleSound}
                aria-pressed={soundPlaying}
                className="inline-flex min-h-[30px] cursor-pointer items-center gap-2 border border-rosegold/30 px-3 py-1 font-mono text-[10px] tracking-[0.2em] text-ivory/90 uppercase transition-colors duration-200 hover:border-rosegold hover:text-rosegold"
              >
                {soundPlaying ? (
                  <Volume2 className="h-3.5 w-3.5 text-rosegold" aria-hidden="true" />
                ) : (
                  <VolumeX className="h-3.5 w-3.5 text-ivory/55" aria-hidden="true" />
                )}
                <span>{soundPlaying ? 'On' : 'Off'}</span>
              </button>
            </div>

            <div className="flex items-center justify-between font-mono text-[10px] tracking-[0.2em] text-ivory/40">
              <span>28,800 VPH</span>
              <span>42 JEWELS · 72H</span>
            </div>
          </div>
        </div>
      </dialog>
    </>
  )
}
