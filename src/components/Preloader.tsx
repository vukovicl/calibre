import { useEffect, useState } from 'react'

const PRELOAD_ASSETS: readonly string[] = [
  '/images/bp-01.webp',
  '/images/bp-02.webp',
  '/images/bp-03.webp',
  '/images/macro-tourbillon.webp',
  '/images/macro-engraving.webp',
] as const

function preloadImage(url: string): Promise<void> {
  return new Promise((resolve) => {
    const img = new Image()
    img.onload = () => resolve()
    img.onerror = () => resolve()
    img.src = url
  })
}

/**
 * Elegant 1.5s horological preloader with thin golden progress counter (00% -> 100%)
 * synchronized with the 5 WebP texture assets, fading out cleanly once complete.
 */
export function Preloader() {
  const [percent, setPercent] = useState(0)
  const [fading, setFading] = useState(false)
  const [mounted, setMounted] = useState(true)

  useEffect(() => {
    let cancelled = false
    let rafId = 0
    let hideTimer = 0
    let fadeTimer = 0

    const reducedMotion =
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
    const minDuration = reducedMotion ? 250 : 1500
    const startTime = performance.now()

    let loadedCount = 0
    let assetsReady = false

    const assetPromises = PRELOAD_ASSETS.map((url) =>
      preloadImage(url).then(() => {
        loadedCount++
      }),
    )
    void Promise.all(assetPromises).then(() => {
      assetsReady = true
    })

    const tick = (now: number) => {
      if (cancelled) return
      const timeProgress = Math.min(1, (now - startTime) / minDuration)
      const assetProgress = loadedCount / PRELOAD_ASSETS.length
      // Smoothly pace counter to both elapsed 1.5s duration and actual asset readiness
      const target = assetsReady ? timeProgress : Math.min(timeProgress, Math.max(assetProgress, timeProgress * 0.85))
      const display = Math.min(100, Math.round(target * 100))
      setPercent(display)

      if (timeProgress >= 1 && assetsReady) {
        setPercent(100)
        fadeTimer = window.setTimeout(() => {
          if (cancelled) return
          setFading(true)
          hideTimer = window.setTimeout(() => {
            if (!cancelled) setMounted(false)
          }, 520)
        }, 120)
        return
      }

      rafId = window.requestAnimationFrame(tick)
    }

    rafId = window.requestAnimationFrame(tick)

    return () => {
      cancelled = true
      window.cancelAnimationFrame(rafId)
      window.clearTimeout(fadeTimer)
      window.clearTimeout(hideTimer)
    }
  }, [])

  if (!mounted) return null

  const formatted = `${String(percent).padStart(2, '0')}%`

  return (
    <div
      className={`fixed inset-x-0 top-0 z-50 flex h-[100dvh] flex-col items-center justify-center bg-obsidian transition-opacity duration-500 ease-out ${
        fading ? 'pointer-events-none opacity-0' : 'opacity-100'
      }`}
      aria-live="polite"
      aria-label="Loading CALIBRE experience"
    >
      <div className="flex flex-col items-center px-6 text-center">
        <p className="font-mono text-[10px] tracking-[0.38em] text-rosegold/80 uppercase">
          CAL. 01 // INITIALIZING
        </p>

        <p className="mt-3 font-display text-2xl font-normal tracking-[0.36em] text-ivory sm:text-3xl">
          CALIBRE
        </p>

        <div className="relative mt-8 h-px w-48 overflow-hidden bg-ivory/12 sm:w-64">
          <div
            className="h-full w-full origin-left bg-gradient-to-r from-copper via-rosegold to-ivory transition-transform duration-150 ease-out"
            style={{ transform: `scaleX(${Math.max(0.01, percent / 100)})` }}
          />
        </div>

        <p className="mt-4 font-mono text-[11px] font-light tracking-[0.3em] tabular-nums text-rosegold">
          {formatted}
        </p>
      </div>
    </div>
  )
}
