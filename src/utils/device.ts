import { useEffect, useState } from 'react'

export interface DeviceProfile {
  readonly isMobile: boolean
  readonly isPortrait: boolean
  readonly dpr: [number, number]
}

const DESKTOP_DPR: [number, number] = [1, 2]
const MOBILE_DPR: [number, number] = [1, 1.5]

export function getDeviceProfile(): DeviceProfile {
  if (typeof window === 'undefined') {
    return { isMobile: false, isPortrait: false, dpr: DESKTOP_DPR }
  }

  const coarsePointer = window.matchMedia?.('(pointer: coarse)').matches ?? false
  const isMobile = window.innerWidth < 768 || coarsePointer
  const isPortrait = window.innerHeight > window.innerWidth

  return {
    isMobile,
    isPortrait,
    dpr: isMobile ? MOBILE_DPR : DESKTOP_DPR,
  }
}

/**
 * Reactive device profile hook tracking viewport size, orientation, and pointer coarseness.
 */
export function useDeviceProfile(): DeviceProfile {
  const [profile, setProfile] = useState<DeviceProfile>(() => getDeviceProfile())

  useEffect(() => {
    const coarseQuery = window.matchMedia?.('(pointer: coarse)')

    const sync = () => {
      const next = getDeviceProfile()
      setProfile((prev) =>
        prev.isMobile === next.isMobile && prev.isPortrait === next.isPortrait ? prev : next,
      )
    }

    sync()
    window.addEventListener('resize', sync, { passive: true })
    window.addEventListener('orientationchange', sync, { passive: true })
    coarseQuery?.addEventListener('change', sync)

    return () => {
      window.removeEventListener('resize', sync)
      window.removeEventListener('orientationchange', sync)
      coarseQuery?.removeEventListener('change', sync)
    }
  }, [])

  return profile
}
