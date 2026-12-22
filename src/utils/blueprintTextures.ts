import * as THREE from 'three'

export type BlueprintVariant = 0 | 1 | 2

export interface BlueprintTextureHandle {
  texture: THREE.CanvasTexture
  dispose: () => void
}

const VARIANT_LABELS: Record<BlueprintVariant, { code: string; spec: string; ref: string }> = {
  0: {
    code: 'CAL. 01-A // 28,800 VPH',
    spec: 'MAINPLATE & GEAR TRAIN',
    ref: 'SCALE 4:1 · REV 09',
  },
  1: {
    code: 'TOURBILLON // 42 JEWELS',
    spec: 'ESCAPEMENT GEOMETRY',
    ref: 'TOL ±0.002 MM',
  },
  2: {
    code: 'CHRONO // 72H RES.',
    spec: 'BALANCE & BRIDGE ARCH.',
    ref: 'GR.5 TITANIUM',
  },
}

function drawInnerBorderAndVignette(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
): void {
  const grad = ctx.createRadialGradient(
    width * 0.5,
    height * 0.5,
    Math.min(width, height) * 0.24,
    width * 0.5,
    height * 0.5,
    Math.max(width, height) * 0.68,
  )
  grad.addColorStop(0, 'rgba(10, 11, 14, 0)')
  grad.addColorStop(1, 'rgba(6, 7, 10, 0.52)')
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, width, height)

  const pad = Math.round(Math.min(width, height) * 0.032)
  ctx.strokeStyle = 'rgba(212, 155, 106, 0.28)'
  ctx.lineWidth = 1.5
  ctx.strokeRect(pad, pad, width - pad * 2, height - pad * 2)

  // Corner registration ticks
  const tick = Math.round(pad * 0.72)
  ctx.strokeStyle = 'rgba(242, 237, 230, 0.42)'
  ctx.lineWidth = 1.25
  const corners: Array<[number, number, number, number]> = [
    [pad, pad, 1, 1],
    [width - pad, pad, -1, 1],
    [pad, height - pad, 1, -1],
    [width - pad, height - pad, -1, -1],
  ]
  for (const [cx, cy, dx, dy] of corners) {
    ctx.beginPath()
    ctx.moveTo(cx, cy + dy * tick)
    ctx.lineTo(cx, cy)
    ctx.lineTo(cx + dx * tick, cy)
    ctx.stroke()
  }
}

function drawProceduralBlueprint(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  variant: BlueprintVariant,
): void {
  ctx.fillStyle = '#0B0D12'
  ctx.fillRect(0, 0, width, height)

  // Subtle architectural grid
  const majorStep = Math.round(Math.min(width, height) / 10)
  const minorStep = majorStep / 2

  ctx.strokeStyle = 'rgba(212, 155, 106, 0.06)'
  ctx.lineWidth = 1
  for (let x = minorStep; x < width; x += minorStep) {
    ctx.beginPath()
    ctx.moveTo(x, 0)
    ctx.lineTo(x, height)
    ctx.stroke()
  }
  for (let y = minorStep; y < height; y += minorStep) {
    ctx.beginPath()
    ctx.moveTo(0, y)
    ctx.lineTo(width, y)
    ctx.stroke()
  }

  ctx.strokeStyle = 'rgba(212, 155, 106, 0.11)'
  for (let x = majorStep; x < width; x += majorStep) {
    ctx.beginPath()
    ctx.moveTo(x, 0)
    ctx.lineTo(x, height)
    ctx.stroke()
  }
  for (let y = majorStep; y < height; y += majorStep) {
    ctx.beginPath()
    ctx.moveTo(0, y)
    ctx.lineTo(width, y)
    ctx.stroke()
  }

  const cx = width * 0.5
  const cy = height * 0.5
  const baseR = Math.min(width, height) * 0.36

  // Axis crosshairs
  ctx.strokeStyle = 'rgba(242, 237, 230, 0.14)'
  ctx.setLineDash([8, 6])
  ctx.beginPath()
  ctx.moveTo(width * 0.08, cy)
  ctx.lineTo(width * 0.92, cy)
  ctx.moveTo(cx, height * 0.08)
  ctx.lineTo(cx, height * 0.92)
  ctx.stroke()
  ctx.setLineDash([])

  // Concentric calibre rings
  const ringRadii = [baseR * 1.12, baseR * 0.96, baseR * 0.72, baseR * 0.42, baseR * 0.16]
  ringRadii.forEach((r, idx) => {
    ctx.beginPath()
    ctx.arc(cx, cy, r, 0, Math.PI * 2)
    ctx.strokeStyle =
      idx === 1
        ? 'rgba(212, 155, 106, 0.65)'
        : idx === 2
          ? 'rgba(184, 107, 67, 0.42)'
          : 'rgba(242, 237, 230, 0.2)'
    ctx.lineWidth = idx === 1 ? 2.2 : 1.1
    ctx.stroke()
  })

  // Radial degree ticks
  for (let i = 0; i < 120; i++) {
    const angle = (i / 120) * Math.PI * 2
    const isMajor = i % 10 === 0
    const isMid = i % 5 === 0
    const rOuter = baseR * 0.96
    const rInner = rOuter - (isMajor ? 22 : isMid ? 14 : 7)
    ctx.beginPath()
    ctx.moveTo(cx + Math.cos(angle) * rInner, cy + Math.sin(angle) * rInner)
    ctx.lineTo(cx + Math.cos(angle) * rOuter, cy + Math.sin(angle) * rOuter)
    ctx.strokeStyle = isMajor ? 'rgba(212, 155, 106, 0.78)' : 'rgba(212, 155, 106, 0.34)'
    ctx.lineWidth = isMajor ? 1.8 : 1
    ctx.stroke()
  }

  // Stylized gear teeth
  const teeth = variant === 1 ? 32 : variant === 2 ? 40 : 48
  const gearR = variant === 1 ? baseR * 0.56 : baseR * 0.62
  ctx.beginPath()
  for (let i = 0; i < teeth; i++) {
    const a0 = (i / teeth) * Math.PI * 2
    const a1 = ((i + 0.3) / teeth) * Math.PI * 2
    const a2 = ((i + 0.55) / teeth) * Math.PI * 2
    const a3 = ((i + 0.82) / teeth) * Math.PI * 2
    const rIn = gearR - 12
    const rOut = gearR + 10
    if (i === 0) ctx.moveTo(cx + Math.cos(a0) * rIn, cy + Math.sin(a0) * rIn)
    else ctx.lineTo(cx + Math.cos(a0) * rIn, cy + Math.sin(a0) * rIn)
    ctx.lineTo(cx + Math.cos(a1) * rOut, cy + Math.sin(a1) * rOut)
    ctx.lineTo(cx + Math.cos(a2) * rOut, cy + Math.sin(a2) * rOut)
    ctx.lineTo(cx + Math.cos(a3) * rIn, cy + Math.sin(a3) * rIn)
  }
  ctx.closePath()
  ctx.strokeStyle = 'rgba(212, 155, 106, 0.62)'
  ctx.lineWidth = 1.4
  ctx.stroke()

  // Bridge spokes
  const spokes = variant === 0 ? 3 : variant === 1 ? 4 : 5
  for (let i = 0; i < spokes; i++) {
    const angle = (i / spokes) * Math.PI * 2 - Math.PI / 2 + variant * 0.35
    ctx.beginPath()
    ctx.moveTo(cx + Math.cos(angle) * baseR * 0.16, cy + Math.sin(angle) * baseR * 0.16)
    ctx.lineTo(cx + Math.cos(angle) * baseR * 0.88, cy + Math.sin(angle) * baseR * 0.88)
    ctx.strokeStyle = 'rgba(242, 237, 230, 0.4)'
    ctx.lineWidth = 2.6
    ctx.stroke()

    // Jewel screw node
    const jx = cx + Math.cos(angle) * baseR * 0.82
    const jy = cy + Math.sin(angle) * baseR * 0.82
    ctx.beginPath()
    ctx.arc(jx, jy, 10, 0, Math.PI * 2)
    ctx.strokeStyle = 'rgba(212, 155, 106, 0.85)'
    ctx.lineWidth = 1.4
    ctx.stroke()
  }

  // Secondary planetary gear for visual interest
  const subCx = cx + (variant === 2 ? baseR * 0.46 : -baseR * 0.46)
  const subCy = cy + baseR * 0.24
  ctx.beginPath()
  ctx.arc(subCx, subCy, baseR * 0.21, 0, Math.PI * 2)
  ctx.strokeStyle = 'rgba(184, 107, 67, 0.5)'
  ctx.lineWidth = 1.2
  ctx.stroke()

  // Technical annotations
  const meta = VARIANT_LABELS[variant]
  ctx.fillStyle = 'rgba(212, 155, 106, 0.78)'
  ctx.font = '400 18px "JetBrains Mono", ui-monospace, monospace'
  ctx.textBaseline = 'top'
  ctx.fillText(meta.code, width * 0.06, height * 0.06)

  ctx.fillStyle = 'rgba(242, 237, 230, 0.46)'
  ctx.font = '300 14px "JetBrains Mono", ui-monospace, monospace'
  ctx.textBaseline = 'bottom'
  ctx.fillText(meta.spec, width * 0.06, height * 0.94)

  ctx.textAlign = 'right'
  ctx.fillText(meta.ref, width * 0.94, height * 0.94)
  ctx.textAlign = 'left'

  drawInnerBorderAndVignette(ctx, width, height)
}

function drawCoverImage(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  width: number,
  height: number,
): void {
  const imgRatio = img.naturalWidth / img.naturalHeight
  const canvasRatio = width / height
  let drawWidth = width
  let drawHeight = height
  let offsetX = 0
  let offsetY = 0

  if (imgRatio > canvasRatio) {
    drawHeight = height
    drawWidth = height * imgRatio
    offsetX = (width - drawWidth) * 0.5
  } else {
    drawWidth = width
    drawHeight = width / imgRatio
    offsetY = (height - drawHeight) * 0.5
  }

  ctx.fillStyle = '#0A0B0E'
  ctx.fillRect(0, 0, width, height)
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(img, offsetX, offsetY, drawWidth, drawHeight)
  drawInnerBorderAndVignette(ctx, width, height)
}

/**
 * Creates a crisp CanvasTexture immediately populated with a procedural
 * horological blueprint fallback, then asynchronously upgrades it when the
 * target blueprint image loads (trying `.webp` fallback suffix if needed).
 */
export function createBlueprintTexture(
  primaryUrl: string,
  variant: BlueprintVariant,
  aspectRatio = 4 / 3,
): BlueprintTextureHandle {
  const width = 1280
  const height = Math.max(512, Math.round(width / aspectRatio))
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height

  const ctx = canvas.getContext('2d')
  if (ctx) {
    drawProceduralBlueprint(ctx, width, height, variant)
  }

  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 8
  texture.minFilter = THREE.LinearMipmapLinearFilter
  texture.magFilter = THREE.LinearFilter
  texture.needsUpdate = true

  let disposed = false
  const loadAttempt = (url: string, allowFallbackSuffix: boolean) => {
    const img = new Image()
    img.decoding = 'async'
    img.onload = () => {
      if (disposed || !ctx) return
      drawCoverImage(ctx, img, width, height)
      texture.needsUpdate = true
    }
    img.onerror = () => {
      if (disposed) return
      if (allowFallbackSuffix && !url.endsWith('.webp.webp')) {
        loadAttempt(`${url}.webp`, false)
      }
      // Otherwise retain procedural blueprint fallback silently
    }
    img.src = url
  }

  loadAttempt(primaryUrl, true)

  return {
    texture,
    dispose: () => {
      disposed = true
      texture.dispose()
    },
  }
}
