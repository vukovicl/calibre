import * as THREE from 'three'

/**
 * Seamless 512x512 brushed-metal texture used as both roughnessMap and bumpMap
 * on extruded watch gears, bezels, and bridges for authentic machined metallic sheen.
 */
export function createBrushedMetalTexture(): THREE.CanvasTexture {
  const size = 512
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')

  if (ctx) {
    ctx.fillStyle = '#808080'
    ctx.fillRect(0, 0, size, size)

    // Fine directional machined grain + subtle circular turning streaks
    let state = 7102026 >>> 0
    const rand = () => {
      state = (state + 0x6d2b79f5) >>> 0
      let t = Math.imul(state ^ (state >>> 15), 1 | state)
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }

    for (let i = 0; i < 900; i++) {
      const y = rand() * size
      const shade = Math.floor(96 + rand() * 76)
      const alpha = 0.08 + rand() * 0.14
      ctx.strokeStyle = `rgba(${shade}, ${shade}, ${shade}, ${alpha.toFixed(3)})`
      ctx.lineWidth = 0.6 + rand() * 1.1
      ctx.beginPath()
      ctx.moveTo(0, y)
      ctx.lineTo(size, y + (rand() - 0.5) * 1.5)
      ctx.stroke()
    }

    const cx = size * 0.5
    const cy = size * 0.5
    for (let r = 8; r < size * 0.72; r += 3) {
      const shade = Math.floor(104 + rand() * 64)
      const alpha = 0.05 + rand() * 0.09
      ctx.strokeStyle = `rgba(${shade}, ${shade}, ${shade}, ${alpha.toFixed(3)})`
      ctx.lineWidth = 0.8 + rand() * 0.8
      ctx.beginPath()
      ctx.arc(cx, cy, r, 0, Math.PI * 2)
      ctx.stroke()
    }
  }

  const texture = new THREE.CanvasTexture(canvas)
  texture.wrapS = THREE.RepeatWrapping
  texture.wrapT = THREE.RepeatWrapping
  texture.repeat.set(0.38, 0.38)
  texture.anisotropy = 4
  texture.needsUpdate = true
  return texture
}

/**
 * 1024x1024 dark anthracite titanium mainplate texture with subtle Côtes de Genève
 * stripes, concentric calibration arcs, and smooth edge vignette into #08090C.
 */
export function createMainplateTexture(): THREE.CanvasTexture {
  const size = 1024
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')

  if (ctx) {
    ctx.fillStyle = '#111318'
    ctx.fillRect(0, 0, size, size)

    // Subtle vertical Côtes de Genève satin striping
    const stripeCount = 26
    const stripeW = size / stripeCount
    for (let i = 0; i < stripeCount; i++) {
      const x = i * stripeW
      const grad = ctx.createLinearGradient(x, 0, x + stripeW, 0)
      grad.addColorStop(0, 'rgba(255, 245, 232, 0.006)')
      grad.addColorStop(0.28, 'rgba(212, 155, 106, 0.028)')
      grad.addColorStop(0.5, 'rgba(255, 250, 242, 0.042)')
      grad.addColorStop(0.75, 'rgba(18, 20, 26, 0.035)')
      grad.addColorStop(1, 'rgba(8, 9, 12, 0.06)')
      ctx.fillStyle = grad
      ctx.fillRect(x, 0, stripeW, size)

      // Crisp micro bevel divider line between Geneva stripes
      ctx.strokeStyle = 'rgba(212, 155, 106, 0.035)'
      ctx.lineWidth = 1
      ctx.beginPath()
      ctx.moveTo(x, 0)
      ctx.lineTo(x, size)
      ctx.stroke()
    }

    const cx = size * 0.5
    const cy = size * 0.5

    // Concentric machined technical arcs
    const radii = [165, 215, 275, 345, 420, 485]
    for (let i = 0; i < radii.length; i++) {
      ctx.beginPath()
      ctx.arc(cx, cy, radii[i], 0, Math.PI * 2)
      ctx.strokeStyle =
        i % 2 === 0 ? 'rgba(212, 155, 106, 0.12)' : 'rgba(242, 237, 230, 0.055)'
      ctx.lineWidth = i === 2 ? 1.5 : 0.9
      ctx.stroke()
    }

    // Subtle radial calibration hairlines
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2
      ctx.beginPath()
      ctx.moveTo(cx + Math.cos(a) * 145, cy + Math.sin(a) * 145)
      ctx.lineTo(cx + Math.cos(a) * 500, cy + Math.sin(a) * 500)
      ctx.strokeStyle = i % 6 === 0 ? 'rgba(212, 155, 106, 0.11)' : 'rgba(242, 237, 230, 0.035)'
      ctx.lineWidth = i % 6 === 0 ? 1.2 : 0.7
      ctx.stroke()
    }

    // Smooth dark vignette blending outer rim into obsidian #08090C
    const vig = ctx.createRadialGradient(cx, cy, size * 0.12, cx, cy, size * 0.5)
    vig.addColorStop(0, 'rgba(8, 9, 12, 0.15)')
    vig.addColorStop(0.65, 'rgba(8, 9, 12, 0.45)')
    vig.addColorStop(1, 'rgba(8, 9, 12, 0.96)')
    ctx.fillStyle = vig
    ctx.fillRect(0, 0, size, size)
  }

  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 4
  texture.needsUpdate = true
  return texture
}
