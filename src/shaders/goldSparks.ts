export const GOLD_SPARKS_VERTEX_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uPixelRatio;
  uniform vec3 uMouseWorld;
  uniform float uMouseActive;
  uniform float uRepelRadius;
  uniform float uRepelStrength;
  uniform float uHeroExit;
  uniform float uReducedMotion;

  attribute vec4 aSeed;
  attribute float aColorMix;

  varying float vAlpha;
  varying float vColorMix;
  varying float vTwinkle;

  void main() {
    float phase = aSeed.x;
    float speed = aSeed.y;
    float spread = aSeed.z;
    float sizeSeed = aSeed.w;

    float motionScale = mix(1.0, 0.15, uReducedMotion);
    float life = fract(phase + uTime * 0.115 * speed * motionScale);

    vec3 pos = position;

    // Continuous gravitational cascade from lower half of CALIBRE title
    pos.y -= (life * 1.9 + life * life * 3.35);

    // Subtle turbulence and widening dispersion downward
    float driftTime = uTime * (0.55 + speed * 0.35) * motionScale;
    float widen = life * 1.35 + life * life * 1.1;
    pos.x += spread * widen;
    pos.x += sin(driftTime + phase * 18.0 + pos.y * 0.65) * (0.14 + life * 0.28);
    pos.z += cos(driftTime * 0.8 + phase * 24.0) * (0.12 + life * 0.22);

    // Gentle cursor repulsion on nearby sparks
    vec2 toParticle = pos.xy - uMouseWorld.xy;
    float dist = length(toParticle);
    float repelMask = smoothstep(uRepelRadius, 0.0, dist) * uMouseActive;
    vec2 repelDir = dist > 0.0001 ? toParticle / dist : vec2(0.0, 1.0);
    float repelFalloff = repelMask * repelMask;
    pos.xy += repelDir * (repelFalloff * uRepelStrength);
    pos.z += repelFalloff * 0.38;

    // Radial dispersion outward as user scrolls from Phase 1 into Phase 2
    float exitEase = uHeroExit * uHeroExit;
    vec2 outward = length(pos.xy) > 0.001 ? normalize(pos.xy) : vec2(0.0, -1.0);
    pos.xy += outward * (exitEase * (1.8 + abs(spread) * 2.4));
    pos.z += exitEase * (1.6 * sizeSeed);

    vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
    gl_Position = projectionMatrix * mvPosition;

    float baseSize = (18.0 + sizeSeed * 26.0) * (1.0 - life * 0.32);
    float atten = 1.0 / max(1.5, -mvPosition.z);
    gl_PointSize = clamp(baseSize * atten * uPixelRatio, 1.5, 42.0);

    // Smooth lifecycle fade-in near title and fade-out near bottom
    float fadeIn = smoothstep(0.0, 0.08, life);
    float fadeOut = 1.0 - smoothstep(0.68, 1.0, life);
    float twinkle = 0.72 + 0.28 * sin(uTime * (2.1 + sizeSeed * 2.4) * motionScale + phase * 42.0);

    vAlpha = fadeIn * fadeOut * (1.0 - smoothstep(0.0, 0.92, uHeroExit));
    vColorMix = aColorMix;
    vTwinkle = twinkle;
  }
`

export const GOLD_SPARKS_FRAGMENT_SHADER = /* glsl */ `
  varying float vAlpha;
  varying float vColorMix;
  varying float vTwinkle;

  void main() {
    vec2 centered = gl_PointCoord - vec2(0.5);
    float dist = length(centered);
    if (dist > 0.5) discard;

    // Bright hot gold core + soft silky radial halo
    float core = exp(-dist * dist * 26.0);
    float aura = pow(max(0.0, 1.0 - dist * 2.0), 2.3) * 0.55;
    float glow = core + aura;

    vec3 copper = vec3(0.722, 0.420, 0.263);      // #B86B43
    vec3 roseGold = vec3(0.831, 0.608, 0.416);    // #D49B6A
    vec3 champagne = vec3(0.969, 0.875, 0.761);   // #F7DFC2

    vec3 color = mix(copper, roseGold, smoothstep(0.0, 0.58, vColorMix));
    color = mix(color, champagne, smoothstep(0.55, 1.0, vColorMix));
    // Hot center leans warm champagne ivory
    color = mix(color, champagne, core * 0.52);

    float alpha = glow * vAlpha * vTwinkle * 0.86;
    if (alpha < 0.004) discard;

    gl_FragColor = vec4(color * (1.0 + core * 0.45), alpha);
  }
`
