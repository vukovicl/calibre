export const CRYSTAL_REVEAL_VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;

  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`

export const CRYSTAL_REVEAL_FRAGMENT_SHADER = /* glsl */ `
  uniform sampler2D uTextureA;
  uniform sampler2D uTextureB;
  uniform sampler2D uMask;
  uniform float uChapterMix;
  uniform float uTime;
  uniform float uOpacity;
  uniform float uReducedMotion;
  uniform float uPlaneAspect;
  uniform float uAspectA;
  uniform float uAspectB;

  varying vec2 vUv;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float valueNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);

    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));

    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  float fbm(vec2 p) {
    float value = 0.0;
    float amp = 0.5;
    mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
    for (int i = 0; i < 4; i++) {
      value += amp * valueNoise(p);
      p = rot * p * 2.02 + vec2(17.1, 31.7);
      amp *= 0.5;
    }
    return value;
  }

  vec2 coverUv(vec2 uv, float planeAspect, float texAspect) {
    vec2 centered = uv - 0.5;
    if (planeAspect > texAspect) {
      centered.y *= texAspect / planeAspect;
    } else {
      centered.x *= planeAspect / texAspect;
    }
    return clamp(centered + 0.5, vec2(0.002), vec2(0.998));
  }

  void main() {
    float motion = mix(1.0, 0.15, uReducedMotion);
    float t = uTime * motion;

    // 1. Pure dark-gold atmospheric environment by default (0% macro photo visible)
    vec3 edgeAnthracite = vec3(0.031, 0.035, 0.047);   // #08090C
    vec3 centerBronze = vec3(0.114, 0.086, 0.067);     // #1D1611

    vec2 aspectPos = (vUv - 0.5) * vec2(uPlaneAspect, 1.0);
    float radial = length(aspectPos);
    float centerGlow = smoothstep(0.92, 0.06, radial);
    vec3 envColor = mix(edgeAnthracite, centerBronze, pow(centerGlow, 1.35));

    // Gentle dark drifting atmospheric depth
    float mist = fbm(vUv * 2.8 + vec2(t * 0.035, -t * 0.025));
    envColor += vec3(0.024, 0.017, 0.012) * (mist - 0.45) * centerGlow;

    // Subtle diagonal volumetric god-ray from upper-right corner toward crystal
    vec2 rayOrigin = vec2(0.95, 1.05);
    vec2 rayDir = normalize(vec2(-0.62, -0.78));
    vec2 rel = vUv - rayOrigin;
    float along = dot(rel, rayDir);
    float across = dot(rel, vec2(-rayDir.y, rayDir.x));
    float rayWidth = mix(0.06, 0.36, clamp(along * 0.85, 0.0, 1.0));
    float rayEnvelope = smoothstep(rayWidth, 0.0, abs(across));
    float rayLength = smoothstep(-0.05, 0.18, along) * smoothstep(1.38, 0.45, along);
    float rayStriation = 0.72 + 0.28 * sin(across * 42.0 + t * 0.22);
    float godRay = rayEnvelope * rayLength * rayStriation;
    envColor += vec3(0.86, 0.63, 0.38) * godRay * 0.11;
    envColor += vec3(1.0, 0.92, 0.80) * pow(godRay, 2.2) * 0.05;

    // 2. Domain-warped flowing smoke & airy cursor reveal (0.0 strictly when idle)
    vec2 flow = vec2(t * 0.14, -t * 0.11);
    vec2 warp = vec2(
      fbm(vUv * 4.5 + flow),
      fbm(vUv * 4.5 - flow + vec2(5.2, 1.3))
    ) - 0.5;

    // Calmer warp for the macro photo reveal, freer warp for airy smoke wisps
    float revealMaskRaw = clamp(texture2D(uMask, clamp(vUv + warp * 0.025, 0.0, 1.0)).r, 0.0, 1.0);
    float n = fbm(vUv * 5.8 + warp * 1.4 + flow);
    float organicMask = revealMaskRaw * (0.68 + 0.64 * n);
    float reveal = smoothstep(0.16, 0.62, organicMask);

    float warpedMask = clamp(texture2D(uMask, clamp(vUv + warp * 0.055, 0.0, 1.0)).r, 0.0, 1.0);
    float smokeBand = smoothstep(0.03, 0.28, warpedMask) * (1.0 - smoothstep(0.28, 0.72, warpedMask));

    // Break density into airy wisps & fine filaments so the rim is never a solid ring
    float coarseWisps = smoothstep(0.28, 0.78, fbm(vUv * 6.5 + warp * 2.2 - flow * 1.4));
    float fineFilaments = smoothstep(0.32, 0.82, fbm(vUv * 14.0 - warp * 1.8 + flow * 2.1));
    float airySmoke = smokeBand * coarseWisps * mix(0.55, 1.15, fineFilaments);

    // Subtle heat-air UV warp strictly within smokeBand
    vec2 macroUv = vUv + warp * smokeBand * 0.014;

    // Sample crossfaded macro photography (01 Tourbillon <-> 02 Engraving)
    vec3 texA = texture2D(uTextureA, coverUv(macroUv, uPlaneAspect, uAspectA)).rgb;
    vec3 texB = texture2D(uTextureB, coverUv(macroUv, uPlaneAspect, uAspectB)).rgb;
    vec3 macroColor = mix(texA, texB, clamp(uChapterMix, 0.0, 1.0));

    // Blend pure environment and macro photography exclusively by organic reveal mask
    vec3 finalColor = mix(envColor, macroColor * 0.88, reveal);

    // Translucent warm bronze-gold smoke mist
    finalColor += vec3(0.76, 0.56, 0.36) * airySmoke * 0.28;

    // Sparse, fine golden dust motes floating freely outside the rim
    float sparseSparks = pow(fbm(vUv * 38.0 + warp * 3.0 - t * 0.45), 4.0) * smokeBand * 0.85;
    finalColor += vec3(0.88, 0.67, 0.42) * sparseSparks;

    // Protect HUD readability against blowout
    finalColor = min(finalColor, vec3(0.88));

    gl_FragColor = vec4(finalColor, uOpacity);
  }
`

export const CRYSTAL_GEM_VERTEX_SHADER = /* glsl */ `
  varying vec4 vClipPos;
  varying vec3 vViewNormal;
  varying vec3 vViewDir;

  void main() {
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    vViewNormal = normalize(normalMatrix * normal);
    vViewDir = normalize(-mvPosition.xyz);
    vClipPos = projectionMatrix * mvPosition;
    gl_Position = vClipPos;
  }
`

export const CRYSTAL_GEM_FRAGMENT_SHADER = /* glsl */ `
  uniform sampler2D uTextureA;
  uniform sampler2D uTextureB;
  uniform float uChapterMix;
  uniform float uTime;
  uniform float uOpacity;
  uniform float uViewportAspect;
  uniform float uAspectA;
  uniform float uAspectB;
  uniform float uEnableChromatic;

  varying vec4 vClipPos;
  varying vec3 vViewNormal;
  varying vec3 vViewDir;

  vec2 coverUv(vec2 uv, float viewportAspect, float texAspect) {
    vec2 centered = (uv - 0.5) * 0.84;
    if (viewportAspect > texAspect) {
      centered.y *= texAspect / viewportAspect;
    } else {
      centered.x *= viewportAspect / texAspect;
    }
    return clamp(centered + 0.5, vec2(0.004), vec2(0.996));
  }

  vec3 sampleMacro(vec2 screenUv, float mixVal) {
    vec3 a = texture2D(uTextureA, coverUv(screenUv, uViewportAspect, uAspectA)).rgb;
    vec3 b = texture2D(uTextureB, coverUv(screenUv, uViewportAspect, uAspectB)).rgb;
    return mix(a, b, mixVal);
  }

  void main() {
    vec2 screenUv = (vClipPos.xy / vClipPos.w) * 0.5 + 0.5;
    vec3 N = normalize(vViewNormal);
    vec3 V = normalize(vViewDir);
    float ndotv = max(dot(N, V), 0.0);
    float fresnel = pow(1.0 - ndotv, 2.8);
    float mixVal = clamp(uChapterMix, 0.0, 1.0);

    // Strong flat-facet normal refraction (chromatic aberration skipped on mobile for stability)
    vec2 refractUv = screenUv + N.xy * 0.14;
    vec3 refracted;
    if (uEnableChromatic > 0.5) {
      float ca = 0.011 + fresnel * 0.016;
      vec2 offset = N.xy * ca;
      float r = sampleMacro(refractUv + offset, mixVal).r;
      float g = sampleMacro(refractUv, mixVal).g;
      float b = sampleMacro(refractUv - offset, mixVal).b;
      refracted = vec3(r, g, b);
    } else {
      refracted = sampleMacro(refractUv, mixVal);
    }

    // Rich, warm, crisp watch interior seen directly through the sapphire dome
    vec3 interior = refracted * vec3(1.16, 1.06, 0.94) + vec3(0.03, 0.02, 0.012);

    // Subtle crisp facet flashes from two studio lights as the crystal rotates
    vec3 keyLightDir = normalize(vec3(0.68, 0.72, 0.58));
    vec3 fillLightDir = normalize(vec3(-0.75, 0.15, 0.5));
    vec3 halfKey = normalize(keyLightDir + V);
    vec3 halfFill = normalize(fillLightDir + V);

    float specKey = pow(max(dot(N, halfKey), 0.0), 44.0);
    float specFill = pow(max(dot(N, halfFill), 0.0), 28.0);
    float facetDiff = max(dot(N, keyLightDir), 0.0);

    // Subtle per-facet sapphire body sheen
    vec3 warmTint = vec3(1.0, 0.96, 0.92); // #fff5eb
    vec3 goldRim = vec3(0.89, 0.69, 0.46);
    vec3 color = interior * mix(vec3(0.88), warmTint, 0.65 + facetDiff * 0.35);

    // Subtle rainbow dispersion glint along crisp grazing facet edges (desktop only)
    if (uEnableChromatic > 0.5) {
      vec3 prism = vec3(
        0.5 + 0.5 * sin(N.x * 8.0 + N.y * 5.0 + uTime * 0.35),
        0.5 + 0.5 * sin(N.x * 8.0 + N.y * 5.0 + 2.094 + uTime * 0.35),
        0.5 + 0.5 * sin(N.x * 8.0 + N.y * 5.0 + 4.188 + uTime * 0.35)
      );
      color += mix(goldRim, prism, 0.28) * fresnel * 0.42;
    }
    color += goldRim * fresnel * mix(0.82, 0.52, uEnableChromatic);
    color += vec3(1.0, 0.95, 0.87) * specKey * 0.92;
    color += vec3(0.86, 0.63, 0.38) * specFill * 0.42;

    // Slight crystalline depth edge darkening right before golden Fresnel highlight
    color *= mix(0.92, 1.04, smoothstep(0.0, 0.45, ndotv));

    gl_FragColor = vec4(color, uOpacity);
  }
`

export const CRYSTAL_DUST_VERTEX_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uPixelRatio;
  uniform float uReducedMotion;

  attribute vec4 aSeed;

  varying float vAlpha;
  varying float vWarmth;

  void main() {
    float motion = mix(1.0, 0.12, uReducedMotion);
    float t = uTime * motion;
    float phase = aSeed.x * 6.28318;
    float speed = 0.14 + aSeed.y * 0.2;

    vec3 pos = position;
    pos.x += sin(t * speed + phase) * 0.22;
    pos.y += cos(t * speed * 0.82 + phase * 1.3) * 0.18 + sin(t * 0.08 + aSeed.z * 6.0) * 0.12;
    pos.z += sin(t * speed * 0.6 + phase * 0.7) * 0.14;

    vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
    gl_Position = projectionMatrix * mvPosition;

    float atten = 1.0 / max(1.5, -mvPosition.z);
    gl_PointSize = clamp((10.0 + aSeed.w * 18.0) * atten * uPixelRatio, 1.2, 12.0);

    float twinkle = 0.55 + 0.45 * sin(t * (0.9 + aSeed.y * 1.4) + phase * 2.0);
    vAlpha = twinkle * (0.18 + aSeed.w * 0.24);
    vWarmth = aSeed.z;
  }
`

export const CRYSTAL_DUST_FRAGMENT_SHADER = /* glsl */ `
  uniform float uOpacity;

  varying float vAlpha;
  varying float vWarmth;

  void main() {
    vec2 centered = gl_PointCoord - vec2(0.5);
    float dist = length(centered);
    if (dist > 0.5) discard;

    float glow = pow(max(0.0, 1.0 - dist * 2.0), 2.4);
    vec3 copper = vec3(0.722, 0.420, 0.263);
    vec3 gold = vec3(0.92, 0.74, 0.52);
    vec3 color = mix(copper, gold, vWarmth);

    float alpha = glow * vAlpha * uOpacity;
    if (alpha < 0.002) discard;

    gl_FragColor = vec4(color, alpha);
  }
`

export const CRYSTAL_SHADOW_VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;

  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`

export const CRYSTAL_SHADOW_FRAGMENT_SHADER = /* glsl */ `
  uniform float uOpacity;
  uniform float uFloatPhase;
  uniform float uTime;

  varying vec2 vUv;

  void main() {
    vec2 p = (vUv - 0.5) * 2.0;
    float r = length(p);
    if (r > 1.0) discard;

    // Soft dark contact core beneath the floating sapphire
    float coreShadow = exp(-r * r * 6.5) * 0.52;

    // Subtle concentric rose-gold / champagne caustic rings
    float breathe = 1.0 + uFloatPhase * 0.045;
    float r1 = exp(-pow((r - 0.34 * breathe) * 24.0, 2.0));
    float r2 = exp(-pow((r - 0.58 * breathe) * 30.0, 2.0));
    float r3 = exp(-pow((r - 0.80 * breathe) * 36.0, 2.0));

    // Gentle angular caustic modulation
    float angle = atan(p.y, p.x);
    float shimmer = 0.72 + 0.28 * sin(angle * 6.0 + uTime * 0.45);
    float ringEnergy = (r1 * 0.42 + r2 * 0.26 * shimmer + r3 * 0.14) * smoothstep(1.0, 0.25, r);

    vec3 roseGold = vec3(0.831, 0.608, 0.416);
    vec3 champagne = vec3(0.969, 0.875, 0.761);
    vec3 causticColor = mix(roseGold, champagne, r1 * 0.55);

    vec3 col = causticColor * ringEnergy * 0.9;
    float alpha = clamp((coreShadow + ringEnergy) * uOpacity, 0.0, 1.0);

    gl_FragColor = vec4(col, alpha);
  }
`
