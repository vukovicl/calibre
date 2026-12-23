export const GOLD_SPARKS_VERTEX_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uPixelRatio;
  uniform vec4 uHeroTrail[8]; // .xy NDC, .z fading strength (0..1), .w move speed
  uniform vec2 uMouseVel;
  uniform float uAspect;
  uniform float uHeroExit;
  uniform float uReducedMotion;

  attribute vec4 aSeed;
  attribute float aColorMix;

  varying float vAlpha;
  varying float vColorMix;
  varying float vTwinkle;
  varying float vHoverEnergy;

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

    // Project base spark position into screen-space NDC for 8-point inertial wake & swirl
    vec4 baseClip = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
    vec2 screenNdc = baseClip.xy / max(0.001, baseClip.w);

    vec2 wakeOffset = vec2(0.0);
    float zLift = 0.0;
    float hoverEnergy = 0.0;
    float particleScale = 0.6 + aColorMix * 0.8;

    for (int i = 0; i < 8; i++) {
      vec4 tp = uHeroTrail[i];
      if (tp.z > 0.002) {
        vec2 diff = (screenNdc - tp.xy) * vec2(uAspect, 1.0);
        float dist = length(diff);
        float falloff = smoothstep(0.22, 0.0, dist) * tp.z;

        if (falloff > 0.001) {
          vec2 dir = dist > 0.0001 ? diff / dist : vec2(0.0, 1.0);
          vec2 tangent = vec2(-dir.y, dir.x);
          float f2 = falloff * falloff;

          // 1. Soft outward parting to clear a clean path through the gold dust
          vec2 part = dir * (f2 * 0.36);
          // 2. Tangential swirl curling edge sparks gracefully
          vec2 swirl = tangent * (f2 * (0.28 + tp.w * 0.34));
          // 3. Gentle drag along current cursor movement vector
          vec2 drag = uMouseVel * (falloff * 4.2);

          wakeOffset += (part + swirl + drag) * particleScale;
          zLift += f2 * 0.22;
          hoverEnergy = max(hoverEnergy, falloff * (0.75 + tp.w * 0.45));
        }
      }
    }

    float hoverMask = 1.0 - smoothstep(0.0, 0.85, uHeroExit);
    pos.xy += wakeOffset * hoverMask;
    pos.z += zLift * hoverMask;
    hoverEnergy = clamp(hoverEnergy * hoverMask, 0.0, 1.0);

    // Radial dispersion outward as user scrolls from Phase 1 into Phase 2
    float exitEase = uHeroExit * uHeroExit;
    vec2 outward = length(pos.xy) > 0.001 ? normalize(pos.xy) : vec2(0.0, -1.0);
    pos.xy += outward * (exitEase * (1.8 + abs(spread) * 2.4));
    pos.z += exitEase * (1.6 * sizeSeed);

    vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
    gl_Position = projectionMatrix * mvPosition;

    float hoverShimmer = 1.0 + sin(uTime * 12.0 + aColorMix * 40.0) * 0.14 * hoverEnergy;
    float hoverScale = mix(1.0, 1.75, hoverEnergy) * hoverShimmer;
    float baseSize = (18.0 + sizeSeed * 26.0) * (1.0 - life * 0.32) * hoverScale;
    float atten = 1.0 / max(1.5, -mvPosition.z);
    gl_PointSize = clamp(baseSize * atten * uPixelRatio, 1.5, 52.0);

    // Smooth lifecycle fade-in near title and fade-out near bottom
    float fadeIn = smoothstep(0.0, 0.08, life);
    float fadeOut = 1.0 - smoothstep(0.68, 1.0, life);
    float twinkle = 0.72 + 0.28 * sin(uTime * (2.1 + sizeSeed * 2.4) * motionScale + phase * 42.0);

    vAlpha = fadeIn * fadeOut * (1.0 - smoothstep(0.0, 0.92, uHeroExit));
    vColorMix = aColorMix;
    vTwinkle = twinkle;
    vHoverEnergy = hoverEnergy;
  }
`

export const GOLD_SPARKS_FRAGMENT_SHADER = /* glsl */ `
  varying float vAlpha;
  varying float vColorMix;
  varying float vTwinkle;
  varying float vHoverEnergy;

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
    vec3 hotChampagne = vec3(1.0, 0.902, 0.737);  // #FFE6BC (bloom-kissed hover glow)

    vec3 color = mix(copper, roseGold, smoothstep(0.0, 0.58, vColorMix));
    color = mix(color, champagne, smoothstep(0.55, 1.0, vColorMix));
    color = mix(color, champagne, core * 0.52);

    // Warm up cleanly toward incandescent champagne gold when swept by the cursor
    color = mix(color, hotChampagne, vHoverEnergy * (0.68 + core * 0.32));
    float energyBoost = (1.0 + core * 0.45) * (1.0 + vHoverEnergy * 0.62);

    float alpha = glow * vAlpha * mix(vTwinkle, 1.0, vHoverEnergy * 0.7) * mix(0.86, 1.0, vHoverEnergy);
    if (alpha < 0.004) discard;

    gl_FragColor = vec4(color * energyBoost, clamp(alpha, 0.0, 0.98));
  }
`
