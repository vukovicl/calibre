export const PORTAL_GLOW_VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;

  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`

export const PORTAL_GLOW_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uOpacity;
  uniform float uFlashBoost;
  uniform float uReducedMotion;

  varying vec2 vUv;

  void main() {
    vec2 p = (vUv - 0.5) * 2.0;
    float r = length(p);
    if (r > 1.0) discard;

    float motion = mix(1.0, 0.15, uReducedMotion);
    float t = uTime * motion;
    float angle = atan(p.y, p.x);

    // Hot white-gold core expanding smoothly with flash boost toward Phase 4
    float coreRadius = mix(0.24, 0.56, uFlashBoost);
    float core = exp(-pow(r / coreRadius, 2.0) * 2.2);
    float halo = pow(max(0.0, 1.0 - r), 2.15) * 0.72;

    // Delicate rotating horological light rays radiating from the aperture
    float raysA = pow(0.5 + 0.5 * sin(angle * 12.0 + t * 0.35), 4.0);
    float raysB = pow(0.5 + 0.5 * sin(angle * 24.0 - t * 0.22), 6.0);
    float rays = (raysA * 0.55 + raysB * 0.3) * smoothstep(0.95, 0.15, r) * (0.28 + uFlashBoost * 0.4);

    // Concentric atmospheric mist shimmer
    float mist = 0.88 + 0.12 * sin(r * 16.0 - t * 0.8);

    vec3 copper = vec3(0.722, 0.420, 0.263);       // #B86B43
    vec3 roseGold = vec3(0.831, 0.608, 0.416);     // #D49B6A
    vec3 champagne = vec3(0.965, 0.847, 0.682);    // #F6D8AE
    vec3 whiteGold = vec3(1.0, 0.973, 0.925);      // #FFF8EC

    vec3 color = mix(copper, roseGold, smoothstep(0.95, 0.42, r));
    color = mix(color, champagne, smoothstep(0.55, 0.18, r));
    color = mix(color, whiteGold, clamp(core + uFlashBoost * 0.45, 0.0, 1.0));

    float intensity = (core * (1.25 + uFlashBoost * 1.1) + halo + rays) * mist;
    float alpha = clamp(intensity * uOpacity, 0.0, 1.0);

    gl_FragColor = vec4(color * (1.0 + uFlashBoost * 0.85), alpha);
  }
`

export const PORTAL_DUST_VERTEX_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uPixelRatio;
  uniform float uScrollBoost;
  uniform float uReducedMotion;
  uniform vec2 uPointer;

  attribute vec4 aSeed;
  attribute float aColorMix;

  varying float vAlpha;
  varying float vColorMix;

  void main() {
    float phase = aSeed.x;
    float speed = aSeed.y;
    float radiusOffset = aSeed.z;
    float sizeSeed = aSeed.w;

    float motion = mix(1.0, 0.15, uReducedMotion);
    float angularSpeed = (0.08 + speed * 0.16) * (1.0 + uScrollBoost * 1.35) * motion;
    float angle = atan(position.y, position.x) + uTime * angularSpeed * (mod(phase * 100.0, 2.0) < 1.0 ? 1.0 : -1.0);
    float r = max(0.35, length(position.xy) + sin(uTime * 0.4 * motion + phase * 18.0) * radiusOffset * 0.16);

    // Subtle cyclical Z drift across full tunnel + viewport span
    float zRange = 17.4;
    float zBase = position.z;
    float zShift = fract((zBase + 14.2) / zRange + uTime * (0.013 + speed * 0.016) * (1.0 + uScrollBoost * 0.85) * motion);
    float zPos = -14.2 + zShift * zRange;

    vec3 pos = vec3(cos(angle) * r, sin(angle) * r, zPos);
    // Gentle depth-weighted mouse parallax across the full viewport
    pos.xy += uPointer * (0.32 + radiusOffset * 0.28) * motion;

    vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
    gl_Position = projectionMatrix * mvPosition;

    float atten = 1.0 / max(1.0, -mvPosition.z);
    gl_PointSize = clamp((13.0 + sizeSeed * 19.0) * atten * uPixelRatio, 1.3, 22.0);

    float edgeFade = smoothstep(0.0, 0.1, zShift) * (1.0 - smoothstep(0.88, 1.0, zShift));
    float twinkle = 0.65 + 0.35 * sin(uTime * (1.7 + speed * 1.9) * motion + phase * 36.0);
    vAlpha = edgeFade * twinkle * (0.42 + 0.58 * smoothstep(3.2, -14.0, zPos));
    vColorMix = aColorMix;
  }
`

export const PORTAL_DUST_FRAGMENT_SHADER = /* glsl */ `
  uniform float uOpacity;

  varying float vAlpha;
  varying float vColorMix;

  void main() {
    vec2 centered = gl_PointCoord - vec2(0.5);
    float dist = length(centered);
    if (dist > 0.5) discard;

    float core = exp(-dist * dist * 24.0);
    float glow = pow(max(0.0, 1.0 - dist * 2.0), 2.1) * 0.45;

    vec3 titanium = vec3(0.62, 0.66, 0.74);
    vec3 roseGold = vec3(0.831, 0.608, 0.416);
    vec3 whiteGold = vec3(1.0, 0.955, 0.875);

    vec3 color = mix(titanium, roseGold, smoothstep(0.1, 0.62, vColorMix));
    color = mix(color, whiteGold, smoothstep(0.68, 1.0, vColorMix));

    float alpha = (core + glow) * vAlpha * uOpacity;
    if (alpha < 0.004) discard;

    gl_FragColor = vec4(color * 1.25, alpha);
  }
`
