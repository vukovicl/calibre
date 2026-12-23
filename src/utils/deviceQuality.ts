import { getDeviceProfile } from './device'

/**
 * Clean client-side mobile flag aligned with getDeviceProfile().isMobile
 * for static particle budgets and shader quality defaults.
 */
export const IS_MOBILE = getDeviceProfile().isMobile

/**
 * Resolves the parent portfolio URL when CALIBRE is deployed on a subdomain
 * (e.g. calibre.domain.com -> https://domain.com), supporting VITE_PORTFOLIO_URL override.
 */
export function getPortfolioUrl(): string {
  const configured = import.meta.env.VITE_PORTFOLIO_URL as string | undefined
  if (configured && configured.trim().length > 0) {
    return configured.trim()
  }
  if (typeof window === 'undefined') return 'https://lvukovic.com'

  const { hostname, protocol } = window.location
  const isIp = /^(\d{1,3}\.){3}\d{1,3}$/.test(hostname)
  if (!isIp && hostname !== 'localhost') {
    const parts = hostname.split('.')
    if (parts.length >= 3) {
      return `${protocol}//${parts.slice(1).join('.')}`
    }
  }
  return 'https://lvukovic.com'
}
