export const CRYSTAL_REVEAL_VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;

  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`

export const CRYSTAL_REVEAL_FRAGMENT_SHADER = /* glsl */ `
  uniform sampler2D uTexTourbillon;
  uniform sampler2D uTexEngraving;
  uniform sampler2D uMaskTex;
  uniform float uChapterMix;
  uniform float uTime;
  uniform float uSceneAlpha;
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
    for (int i = 0; i < 3; i++) {
      value += amp * valueNoise(p);
      p = rot * p * 2.03 + vec2(17.1, 31.7);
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
    return centered + 0.5;
  }

  void main() {
    float motion = mix(1.0, 0.15, uReducedMotion);
    float t = uTime * motion;

    vec2 uvA = coverUv(vUv, uPlaneAspect, uAspectA);
    vec2 uvB = coverUv(vUv, uPlaneAspect, uAspectB);

    vec3 texA = texture2D(uTexTourbillon, uvA).rgb;
    vec3 texB = texture2D(uTexEngraving, uvB).rgb;
    vec3 macroColor = mix(texA, texB, uChapterMix);

    // Subtle molten shimmer impulse at midpoint of 01 <-> 02 crossfade
    float switchPulse = sin(clamp(uChapterMix, 0.0, 1.0) * 3.14159265);
    macroColor *= 1.0 + switchPulse * 0.28;

    // Slow atmospheric mist in dark anthracite base
    float mist = fbm(vec2(vUv.x * 2.8, vUv.y * 2.2) + vec2(t * 0.045, -t * 0.03));
    vec3 obsidian = vec3(0.039, 0.043, 0.055);     // #0A0B0E
    vec3 anthracite = vec3(0.078, 0.090, 0.122);   // #14171F
    vec3 baseLayer = mix(obsidian, anthracite, smoothstep(0.2, 0.85, mist) * 0.65);

    // Barely perceptible macro silhouette through the darkness
    float macroLuma = dot(macroColor, vec3(0.299, 0.587, 0.114));
    vec3 ghostMacro = mix(vec3(macroLuma), macroColor, 0.45) * 0.14;
    baseLayer += ghostMacro;

    // Soft centered optical backlight behind the sapphire crystal so refraction
    // gleams with warm horological detail even before the cursor sweeps across
    vec2 aspectCentered = (vUv - 0.5) * vec2(uPlaneAspect, 1.0);
    float centerDist = length(aspectCentered);
    float crystalBacklight = smoothstep(0.46, 0.03, centerDist);
    vec3 backlitMacro = macroColor * vec3(1.16, 1.03, 0.9) * 0.42;
    baseLayer += backlitMacro * crystalBacklight;
    baseLayer += vec3(0.831, 0.608, 0.416) * pow(crystalBacklight, 2.2) * 0.09;

    // Cursor reveal mask perturbed with organic molten noise
    float rawMask = texture2D(uMaskTex, vUv).r;
    float edgeNoise = fbm(vUv * 11.0 + vec2(t * 0.28, -t * 0.22));
    float noiseOffset = (edgeNoise - 0.42) * 0.2 * smoothstep(0.02, 0.22, rawMask);
    float field = clamp(rawMask + noiseOffset, 0.0, 1.0);
    float reveal = smoothstep(0.14, 0.62, field);

    // Full sharp, warmly lit macro photograph inside revealed pool
    vec3 revealedColor = macroColor * vec3(1.16, 1.05, 0.94);
    revealedColor += vec3(0.831, 0.608, 0.416) * 0.045 * reveal;

    vec3 finalColor = mix(baseLayer, revealedColor, reveal);

    // Thin molten rose-gold edge band between dark anthracite and revealed macro
    float edgeBand = smoothstep(0.06, 0.24, field) * (1.0 - smoothstep(0.24, 0.52, field));
    float meltLine = pow(max(0.0, edgeBand), 1.65);

    vec3 copper = vec3(0.722, 0.420, 0.263);       // #B86B43
    vec3 roseGold = vec3(0.831, 0.608, 0.416);     // #D49B6A
    vec3 champagne = vec3(1.0, 0.949, 0.871);      // #FFF2DE

    float emberNoise = valueNoise(vUv * 42.0 + vec2(t * 0.9, -t * 1.1));
    vec3 edgeColor = mix(copper, roseGold, smoothstep(0.15, 0.72, edgeBand));
    edgeColor = mix(edgeColor, champagne, smoothstep(0.45, 0.95, meltLine * (0.75 + emberNoise * 0.5)));

    // Fine crackling golden micro-sparks strictly along the melting contour
    float sparkA = valueNoise(vUv * 135.0 + vec2(t * 2.4, -t * 1.9));
    float sparkB = valueNoise(vUv * 215.0 + vec2(-t * 3.1, t * 2.1));
    float sparks = smoothstep(0.78, 0.96, sparkA * sparkB + edgeBand * 0.16) * edgeBand * 2.6;

    finalColor += edgeColor * meltLine * 1.25;
    finalColor += mix(roseGold, champagne, 0.72) * sparks;

    // Gentle transition warmth while switching 01 <-> 02
    finalColor += mix(copper, roseGold, 0.65) * switchPulse * 0.08 * crystalBacklight;

    // Deep obsidian outer vignette
    float vignette = smoothstep(1.12, 0.28, length((vUv - 0.5) * vec2(1.12, 1.0)));
    finalColor = mix(obsidian, finalColor, clamp(vignette, 0.18, 1.0));

    gl_FragColor = vec4(finalColor, uSceneAlpha);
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
