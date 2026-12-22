import * as THREE from 'three'

export type MacroVariant = 'tourbillon' | 'engraving'

export interface MacroTextureHandle {
  texture: THREE.CanvasTexture
  aspectRef: { value: number }
  dispose: () => void
}

function drawMacroFallback(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  variant: MacroVariant,
): void {
  const cx = width * 0.5
  const cy = height * 0.5
  const baseR = Math.min(width, height) * 0.42

  const bgGrad = ctx.createRadialGradient(cx, cy, baseR * 0.1, cx, cy, Math.max(width, height) * 0.68)
  if (variant === 'tourbillon') {
    bgGrad.addColorStop(0, '#2C241E')
    bgGrad.addColorStop(0.5, '#17191E')
    bgGrad.addColorStop(1, '#0A0B0E')
  } else {
    bgGrad.addColorStop(0, '#26211D')
    bgGrad.addColorStop(0.55, '#14171D')
    bgGrad.addColorStop(1, '#090A0D')
  }
  ctx.fillStyle = bgGrad
  ctx.fillRect(0, 0, width, height)

  // Subtle brushed titanium radial streaks
  ctx.save()
  ctx.strokeStyle = 'rgba(212, 155, 106, 0.06)'
  ctx.lineWidth = 1
  for (let i = 0; i < 64; i++) {
    const a = (i / 64) * Math.PI * 2
    ctx.beginPath()
    ctx.moveTo(cx + Math.cos(a) * baseR * 0.25, cy + Math.sin(a) * baseR * 0.25)
    ctx.lineTo(cx + Math.cos(a) * baseR * 1.45, cy + Math.sin(a) * baseR * 1.45)
    ctx.stroke()
  }
  ctx.restore()

  // Concentric calibre bridge rings
  const rings = [1.05, 0.88, 0.68, 0.46, 0.22]
  rings.forEach((factor, idx) => {
    ctx.beginPath()
    ctx.arc(cx, cy, baseR * factor, 0, Math.PI * 2)
    ctx.strokeStyle =
      idx % 2 === 0 ? 'rgba(212, 155, 106, 0.58)' : 'rgba(242, 237, 230, 0.24)'
    ctx.lineWidth = idx === 1 ? 3 : 1.5
    ctx.stroke()
  })

  // Procedural gear teeth
  const teeth = variant === 'tourbillon' ? 44 : 56
  const gearR = baseR * (variant === 'tourbillon' ? 0.64 : 0.74)
  ctx.beginPath()
  for (let i = 0; i < teeth; i++) {
    const a0 = (i / teeth) * Math.PI * 2
    const a1 = ((i + 0.28) / teeth) * Math.PI * 2
    const a2 = ((i + 0.55) / teeth) * Math.PI * 2
    const a3 = ((i + 0.82) / teeth) * Math.PI * 2
    const rIn = gearR - 14
    const rOut = gearR + 12
    if (i === 0) ctx.moveTo(cx + Math.cos(a0) * rIn, cy + Math.sin(a0) * rIn)
    else ctx.lineTo(cx + Math.cos(a0) * rIn, cy + Math.sin(a0) * rIn)
    ctx.lineTo(cx + Math.cos(a1) * rOut, cy + Math.sin(a1) * rOut)
    ctx.lineTo(cx + Math.cos(a2) * rOut, cy + Math.sin(a2) * rOut)
    ctx.lineTo(cx + Math.cos(a3) * rIn, cy + Math.sin(a3) * rIn)
  }
  ctx.closePath()
  ctx.strokeStyle = 'rgba(212, 155, 106, 0.76)'
  ctx.lineWidth = 2
  ctx.stroke()

  // Decorative guilloché / engraving arcs
  const spokes = variant === 'tourbillon' ? 3 : 6
  for (let i = 0; i < spokes; i++) {
    const angle = (i / spokes) * Math.PI * 2 + (variant === 'engraving' ? 0.25 : 0)
    const jx = cx + Math.cos(angle) * baseR * 0.58
    const jy = cy + Math.sin(angle) * baseR * 0.58

    ctx.beginPath()
    ctx.moveTo(cx, cy)
    ctx.lineTo(cx + Math.cos(angle) * baseR * 0.96, cy + Math.sin(angle) * baseR * 0.96)
    ctx.strokeStyle = 'rgba(242, 237, 230, 0.35)'
    ctx.lineWidth = 3
    ctx.stroke()

    ctx.beginPath()
    ctx.arc(jx, jy, 18, 0, Math.PI * 2)
    ctx.fillStyle = variant === 'tourbillon' ? 'rgba(184, 72, 92, 0.75)' : 'rgba(184, 107, 67, 0.55)'
    ctx.fill()
    ctx.strokeStyle = 'rgba(212, 155, 106, 0.9)'
    ctx.lineWidth = 2
    ctx.stroke()
  }

  // Fine engraving scrollwork arcs for engraving variant
  if (variant === 'engraving') {
    for (let k = 0; k < 24; k++) {
      const a = (k / 24) * Math.PI * 2
      const rx = cx + Math.cos(a) * baseR * 0.38
      const ry = cy + Math.sin(a) * baseR * 0.38
      ctx.beginPath()
      ctx.arc(rx, ry, 28, a, a + Math.PI * 1.15)
      ctx.strokeStyle = 'rgba(212, 155, 106, 0.3)'
      ctx.lineWidth = 1.2
      ctx.stroke()
    }
  }
}

/**
 * Loads high-resolution macro photography for Phase 2's Cursor Reveal shader,
 * starting immediately with a rich procedural horological fallback canvas
 * and seamlessly upgrading when the WebP image finishes loading.
 */
export function createMacroTexture(primaryUrl: string, variant: MacroVariant): MacroTextureHandle {
  const fallbackWidth = 1024
  const fallbackHeight = 768
  const canvas = document.createElement('canvas')
  canvas.width = fallbackWidth
  canvas.height = fallbackHeight

  const ctx = canvas.getContext('2d')
  if (ctx) {
    drawMacroFallback(ctx, fallbackWidth, fallbackHeight, variant)
  }

  const aspectRef = { value: fallbackWidth / fallbackHeight }

  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 8
  texture.minFilter = THREE.LinearMipmapLinearFilter
  texture.magFilter = THREE.LinearFilter
  texture.wrapS = THREE.ClampToEdgeWrapping
  texture.wrapT = THREE.ClampToEdgeWrapping
  texture.needsUpdate = true

  let disposed = false

  const loadAttempt = (url: string, allowFallbackSuffix: boolean) => {
    const img = new Image()
    img.decoding = 'async'
    img.onload = () => {
      if (disposed || !ctx) return
      const natW = Math.max(1, img.naturalWidth)
      const natH = Math.max(1, img.naturalHeight)
      const targetW = Math.min(1920, natW)
      const targetH = Math.max(1, Math.round(targetW * (natH / natW)))

      canvas.width = targetW
      canvas.height = targetH
      ctx.imageSmoothingEnabled = true
      ctx.imageSmoothingQuality = 'high'
      ctx.drawImage(img, 0, 0, targetW, targetH)

      aspectRef.value = natW / natH
      texture.needsUpdate = true
    }
    img.onerror = () => {
      if (disposed) return
      if (allowFallbackSuffix && !url.endsWith('.webp.webp')) {
        loadAttempt(`${url}.webp`, false)
      }
      // Keep procedural macro fallback silently
    }
    img.src = url
  }

  loadAttempt(primaryUrl, true)

  return {
    texture,
    aspectRef,
    dispose: () => {
      disposed = true
      texture.dispose()
    },
  }
}
