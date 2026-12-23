export const ANATOMY_PARTICLES_VERTEX_SHADER = /* glsl */ `
  uniform sampler2D uPositionTex;
  uniform sampler2D uVelocityTex;
  uniform sampler2D uTargetA;
  uniform sampler2D uTargetB;
  uniform float uMorphProgress;
  uniform float uPixelRatio;
  uniform float uFocusZ;
  uniform float uPointSizeScale;

  attribute vec2 aSimUv;
  attribute vec4 aRandom;

  varying float vLight;
  varying float vColorMix;
  varying float vEnergy;
  varying float vBgBlur;
  varying float vFgSharp;

  void main() {
    // Both pos and targetPos live in the same local sculpture coordinate space
    vec3 pos = texture2D(uPositionTex, aSimUv).xyz;
    vec3 vel = texture2D(uVelocityTex, aSimUv).xyz;

    float stagger = aRandom.z * 0.16;
    float localT = smoothstep(stagger, 0.84 + stagger, uMorphProgress);
    vec3 targetPos = mix(
      texture2D(uTargetA, aSimUv).xyz,
      texture2D(uTargetB, aSimUv).xyz,
      localT
    );

    float speed = length(vel);
    float dist = length(pos - targetPos);
    // Clean deadzone so resting particles NEVER flash white or trigger Bloom
    float energy = smoothstep(0.12, 1.15, speed * 0.4 + dist * 0.55);

    // Directional 3D lighting from upper-right key light using rotated world-space normal
    vec3 localNormal = normalize(pos + vec3(0.0001, 0.0002, 0.0001));
    vec3 worldNormal = normalize((modelMatrix * vec4(localNormal, 0.0)).xyz);
    vec3 lightDir = normalize(vec3(0.75, 0.65, 0.55));
    float lightFactor = clamp(dot(worldNormal, lightDir) * 0.5 + 0.5, 0.0, 1.0);
    vLight = pow(lightFactor, 1.8);

    vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
    gl_Position = projectionMatrix * mvPosition;

    // Fake Depth-of-Field relative to sculpture center
    float depthDelta = -mvPosition.z - uFocusZ;
    float bgBlur = clamp(max(0.0, depthDelta) / 2.4, 0.0, 1.0);
    float fgSharp = clamp(max(0.0, -depthDelta) / 1.9, 0.0, 1.0);

    float baseSize = (13.5 + aRandom.y * 12.5) * uPointSizeScale;
    float dofSize = mix(1.0 - fgSharp * 0.12, 1.68, bgBlur);
    float energySize = 1.0 + energy * 0.62;
    float atten = 1.0 / max(2.2, -mvPosition.z);
    gl_PointSize = clamp(baseSize * dofSize * energySize * atten * uPixelRatio, 1.35, 28.0);

    vColorMix = aRandom.x;
    vEnergy = energy;
    vBgBlur = bgBlur;
    vFgSharp = fgSharp;
  }
`

export const ANATOMY_PARTICLES_FRAGMENT_SHADER = /* glsl */ `
  uniform float uOpacity;

  varying float vLight;
  varying float vColorMix;
  varying float vEnergy;
  varying float vBgBlur;
  varying float vFgSharp;

  void main() {
    vec2 centered = gl_PointCoord - vec2(0.5);
    float dist = length(centered);
    if (dist > 0.5) discard;

    // Crisp compact disc at rest, soft glowing halo when energized/flying
    float innerEdge = mix(0.24, 0.03, max(vBgBlur, vEnergy * 0.72));
    float disc = smoothstep(0.5, innerEdge, dist);
    float core = exp(-dist * dist * mix(24.0, 10.0, vBgBlur));
    float halo = pow(max(0.0, 1.0 - dist * 2.0), 2.0) * vEnergy * 0.68;

    // Rest state (energy == 0): solid dense metal capped strictly below Bloom threshold (0.75)
    vec3 shadowDark = vec3(0.141, 0.118, 0.098);     // #241E19
    vec3 shadowBronze = vec3(0.245, 0.184, 0.135);
    vec3 shadowTitanium = vec3(0.205, 0.220, 0.255);
    vec3 shadowCol = mix(shadowDark, shadowBronze, vColorMix);
    shadowCol = mix(shadowCol, shadowTitanium, smoothstep(0.7, 0.96, vColorMix) * 0.45);

    vec3 litRose = vec3(0.680, 0.495, 0.320);        // muted rose gold below bloom
    vec3 litChampagne = vec3(0.720, 0.570, 0.405);
    vec3 litCol = mix(litRose, litChampagne, smoothstep(0.35, 0.95, vLight * 0.7 + vColorMix * 0.35));

    vec3 restColor = mix(shadowCol, litCol, vLight);
    restColor += vec3(0.72, 0.58, 0.42) * core * vLight * (0.10 + vFgSharp * 0.08);
    restColor = min(restColor, vec3(0.72));

    // High-energy flying state (energy > 0): champagne-gold to warm white glow
    vec3 hotGold = vec3(1.0, 0.886, 0.690);          // #FFE2B0
    vec3 hotWhite = vec3(1.0, 0.973, 0.925);         // #FFF8EC
    vec3 energyColor = mix(hotGold, hotWhite, smoothstep(0.22, 0.92, vEnergy) * (0.55 + core * 0.45));
    energyColor *= (1.15 + vEnergy * 0.65);

    vec3 color = mix(restColor, energyColor, vEnergy);

    float restAlpha = mix(0.62, 0.95, vLight);
    float dofAlpha = mix(1.0, 0.54, vBgBlur);
    float alpha = (disc * 0.86 + halo) * mix(restAlpha, 0.98, vEnergy) * dofAlpha * uOpacity;
    alpha = clamp(alpha, 0.0, 0.98);

    if (alpha < 0.008) discard;

    gl_FragColor = vec4(color, alpha);
  }
`

export const ANATOMY_VITRINE_VERTEX_SHADER = /* glsl */ `
  varying vec3 vNormalView;
  varying vec3 vViewDir;
  varying vec2 vUv;

  void main() {
    vUv = uv;
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    vNormalView = normalize(normalMatrix * normal);
    vViewDir = normalize(-mvPosition.xyz);
    gl_Position = projectionMatrix * mvPosition;
  }
`

export const ANATOMY_VITRINE_FRAGMENT_SHADER = /* glsl */ `
  uniform float uOpacity;

  varying vec3 vNormalView;
  varying vec3 vViewDir;
  varying vec2 vUv;

  void main() {
    vec3 N = normalize(vNormalView);
    vec3 V = normalize(vViewDir);
    float fresnel = pow(1.0 - abs(dot(N, V)), 3.8);

    // Subtle soft vertical fade near open top & floor base
    float vFade = smoothstep(0.0, 0.14, vUv.y) * smoothstep(1.0, 0.82, vUv.y);

    // Warm champagne rim on the right (key light side), cool titanium rim on the left
    float side = clamp(N.x * 0.5 + 0.5, 0.0, 1.0);
    vec3 coolRim = vec3(0.56, 0.61, 0.70);
    vec3 warmRim = vec3(0.95, 0.80, 0.58);
    vec3 color = mix(coolRim, warmRim, side);

    float alpha = fresnel * vFade * uOpacity * 0.16;
    if (alpha < 0.002) discard;

    gl_FragColor = vec4(color, clamp(alpha, 0.0, 0.11));
  }
`

export const ANATOMY_BACKDROP_VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;

  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`

export const ANATOMY_BACKDROP_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uOpacity;
  uniform float uReducedMotion;
  uniform float uPlaneAspect;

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
    float v = 0.0;
    float a = 0.5;
    mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
    for (int i = 0; i < 3; i++) {
      v += a * valueNoise(p);
      p = rot * p * 2.02 + vec2(11.3, 27.1);
      a *= 0.5;
    }
    return v;
  }

  void main() {
    float motion = mix(1.0, 0.12, uReducedMotion);
    float t = uTime * motion;

    vec3 edgeAnthracite = vec3(0.031, 0.035, 0.047); // #08090C
    vec3 warmSepia = vec3(0.106, 0.082, 0.063);      // #1B1510

    vec2 centered = (vUv - vec2(0.52, 0.5)) * vec2(uPlaneAspect * 0.72, 1.0);
    float radial = length(centered);
    float centerMask = smoothstep(0.95, 0.08, radial);
    vec3 bg = mix(edgeAnthracite, warmSepia, pow(centerMask, 1.3));

    // Soft diagonal volumetric beam entering from upper-right at ~38°
    vec2 beamOrigin = vec2(0.98, 1.04);
    vec2 beamDir = normalize(vec2(-0.788, -0.616));
    vec2 rel = vec2((vUv.x - beamOrigin.x) * uPlaneAspect * 0.68, vUv.y - beamOrigin.y);
    float along = dot(rel, beamDir);
    float across = dot(rel, vec2(-beamDir.y, beamDir.x));

    float beamWidth = mix(0.14, 0.52, clamp(along * 0.72, 0.0, 1.0));
    float beamEnvelope = smoothstep(beamWidth, 0.0, abs(across));
    float beamLength = smoothstep(-0.1, 0.25, along) * smoothstep(1.65, 0.55, along);

    float dustNoise = fbm(vec2(across * 9.5 + t * 0.04, along * 3.2 - t * 0.06));
    float rayStriation = mix(0.65, 1.0, dustNoise);
    float beam = beamEnvelope * beamLength * rayStriation;

    vec3 rayGold = vec3(0.910, 0.737, 0.541);    // #E8BC8A
    vec3 rayWarm = vec3(1.0, 0.925, 0.808);
    bg += rayGold * beam * 0.14;
    bg += rayWarm * pow(beam, 2.3) * 0.065;

    float haze = fbm(vUv * 2.4 + vec2(t * 0.02, -t * 0.015));
    bg += vec3(0.022, 0.016, 0.012) * haze * centerMask;

    gl_FragColor = vec4(bg, uOpacity);
  }
`

export const ANATOMY_BOKEH_DUST_VERTEX_SHADER = /* glsl */ `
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
    float speed = 0.08 + aSeed.y * 0.14;

    vec3 pos = position;
    pos.x += sin(t * speed + phase) * 0.45;
    pos.y += cos(t * speed * 0.78 + phase * 1.4) * 0.35;
    pos.z += sin(t * speed * 0.5 + phase * 0.8) * 0.25;

    vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
    gl_Position = projectionMatrix * mvPosition;

    float atten = 1.0 / max(1.8, -mvPosition.z);
    gl_PointSize = clamp((28.0 + aSeed.w * 48.0) * atten * uPixelRatio, 3.0, 26.0);

    float inBeam = smoothstep(-2.8, 2.6, pos.x * 0.7 + pos.y * 0.8);
    float twinkle = 0.55 + 0.45 * sin(t * (0.5 + aSeed.y * 0.9) + phase);
    vAlpha = twinkle * (0.08 + aSeed.w * 0.11) * mix(0.65, 1.45, inBeam);
    vWarmth = aSeed.z;
  }
`

export const ANATOMY_BOKEH_DUST_FRAGMENT_SHADER = /* glsl */ `
  uniform float uOpacity;

  varying float vAlpha;
  varying float vWarmth;

  void main() {
    vec2 centered = gl_PointCoord - vec2(0.5);
    float dist = length(centered);
    if (dist > 0.5) discard;

    float soft = pow(max(0.0, 1.0 - dist * 2.0), 2.8);
    vec3 bronze = vec3(0.722, 0.420, 0.263);
    vec3 champagne = vec3(0.953, 0.812, 0.627);
    vec3 color = mix(bronze, champagne, vWarmth);

    float alpha = soft * vAlpha * uOpacity;
    if (alpha < 0.002) discard;

    gl_FragColor = vec4(color, alpha);
  }
`

export const ANATOMY_FLOOR_VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;

  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`

export const ANATOMY_FLOOR_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uOpacity;

  varying vec2 vUv;

  float ringBand(float r, float radius, float width) {
    return smoothstep(width, 0.0, abs(r - radius));
  }

  void main() {
    vec2 p = (vUv - 0.5) * 2.0;
    float r = length(p);
    if (r > 1.0) discard;

    float angle = atan(p.y, p.x);

    float specTopRight = pow(max(0.0, cos(angle - 0.72)), 5.0);
    float specFront = pow(max(0.0, cos(angle + 1.57)), 4.0) * 0.62;
    float arcMod = 0.14 + specTopRight * 1.15 + specFront;

    float r1 = ringBand(r, 0.24, 0.009);
    float r2 = ringBand(r, 0.42, 0.008);
    float r3 = ringBand(r, 0.62, 0.007);
    float r4 = ringBand(r, 0.84, 0.006);

    float outerFade = smoothstep(1.0, 0.72, r);
    float ringEnergy = (r1 * 1.0 + r2 * 0.82 + r3 * 0.64 + r4 * 0.48) * outerFade * arcMod;

    float pool = exp(-r * r * 9.5) * (0.14 + 0.03 * sin(uTime * 0.7));
    float darkDisk = smoothstep(0.95, 0.2, r) * 0.22;

    vec3 darkAnthracite = vec3(0.045, 0.046, 0.056);
    vec3 roseGold = vec3(0.910, 0.737, 0.541);    // #E8BC8A
    vec3 whiteGold = vec3(1.0, 0.961, 0.894);     // #FFF5E4

    vec3 ringColor = mix(roseGold, whiteGold, clamp(specTopRight * 0.82 + r1 * 0.2, 0.0, 1.0));
    vec3 color = darkAnthracite * darkDisk + ringColor * ringEnergy + roseGold * pool * 0.58;

    float alpha = clamp((ringEnergy * 0.92 + pool + darkDisk) * uOpacity, 0.0, 0.92);
    if (alpha < 0.004) discard;

    gl_FragColor = vec4(color, alpha);
  }
`
