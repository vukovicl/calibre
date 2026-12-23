export const HERO_CLOCK_QUAD_VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;

  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`

export const HERO_CLOCK_INIT_POS_FRAGMENT_SHADER = /* glsl */ `
  uniform sampler2D uTargetTex;

  varying vec2 vUv;

  void main() {
    vec3 targetPos = texture2D(uTargetTex, vUv).xyz;
    gl_FragColor = vec4(targetPos, 1.0);
  }
`

export const HERO_CLOCK_INIT_VEL_FRAGMENT_SHADER = /* glsl */ `
  varying vec2 vUv;

  void main() {
    gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);
  }
`

export const HERO_CLOCK_VELOCITY_FRAGMENT_SHADER = /* glsl */ `
  uniform sampler2D uPositionTex;
  uniform sampler2D uVelocityTex;
  uniform sampler2D uTargetTex;
  uniform sampler2D uRandomTex;

  uniform float uTime;
  uniform float uDt;
  uniform float uReducedMotion;

  uniform mat4 uMeshMVP;
  uniform vec3 uLocalRight;
  uniform vec3 uLocalUp;
  uniform vec3 uLocalFwd;

  uniform vec2 uMouseNdc;
  uniform vec2 uMouseVelNdc;
  uniform float uAspect;

  varying vec2 vUv;

  vec3 curlField(vec3 p) {
    float a = sin(p.y * 1.4 + p.z * 0.8);
    float b = cos(p.z * 1.3 - p.x * 0.9);
    float c = sin(p.x * 1.2 + p.y * 1.0);
    vec3 v1 = vec3(a - b, b - c, c - a);

    vec3 p2 = p * 2.1 + vec3(3.1, 7.4, 2.9);
    float d = sin(p2.y + p2.z * 0.6);
    float e = cos(p2.z - p2.x * 0.7);
    float f = sin(p2.x + p2.y * 0.8);
    return normalize(v1 + 0.45 * vec3(d - e, e - f, f - d) + vec3(0.0001));
  }

  void main() {
    float dt = clamp(uDt, 0.001, 0.033);

    vec3 pos = texture2D(uPositionTex, vUv).xyz;
    vec3 vel = texture2D(uVelocityTex, vUv).xyz;
    vec3 targetPos = texture2D(uTargetTex, vUv).xyz;
    vec4 rnd = texture2D(uRandomTex, vUv);

    // 1. Velocity-gated screen-space cursor/touch impulse (strictly 0.0 at rest)
    float mouseSpeed = length(uMouseVelNdc);
    float cursorGate = smoothstep(0.001, 0.014, mouseSpeed);
    if (cursorGate > 0.0001 && uReducedMotion < 0.5) {
      vec4 clip = uMeshMVP * vec4(pos, 1.0);
      if (clip.w > 0.05) {
        vec2 screenPos = clip.xy / clip.w;
        vec2 diff = (screenPos - uMouseNdc) * vec2(uAspect, 1.0);
        float dist = length(diff);
        float radius = 0.18;

        if (dist < radius) {
          float falloff = smoothstep(radius, 0.0, dist);
          float f2 = falloff * falloff;
          vec2 radDir = dist > 0.0001 ? diff / dist : vec2(1.0, 0.0);

          vec3 sweepDir = uLocalRight * (uMouseVelNdc.x * 135.0) + uLocalUp * (uMouseVelNdc.y * 110.0);
          vec3 radialPush = (uLocalRight * radDir.x + uLocalUp * radDir.y) * (mouseSpeed * 24.0);
          vec3 zScatter = uLocalFwd * ((rnd.w - 0.5) * mouseSpeed * 32.0);

          float variance = 0.65 + rnd.y * 0.85;
          vel += (sweepDir + radialPush + zScatter) * f2 * variance * cursorGate * clamp(dt * 60.0, 0.25, 1.5);
        }
      }
    }

    vec3 toTarget = targetPos - pos;
    float dist = length(toTarget);
    float speed = length(vel);

    // 2. Speed-gated curl noise: strictly 0.0 once particles decelerate
    float curlFactor = smoothstep(1.0, 4.5, speed);
    if (curlFactor > 0.0001) {
      vel += curlField(pos * 1.45 + vec3(uTime * 0.45)) * curlFactor * 3.4 * dt;
    }

    // 3. Dynamic spring-damper return (weaker in flight, crisp lock-in when slowing)
    float returnStiffness = mix(15.0, 2.2, smoothstep(1.2, 7.5, speed));
    vel += toTarget * (returnStiffness * (0.85 + rnd.x * 0.35)) * dt;

    float damping = mix(5.8, 2.0, smoothstep(0.06, 0.85, dist));
    vel *= exp(-damping * dt);

    // Numerical stability clamp
    float postSpeed = length(vel);
    if (postSpeed > 13.0) {
      vel = (vel / postSpeed) * 13.0;
    }

    gl_FragColor = vec4(vel, 1.0);
  }
`

export const HERO_CLOCK_POSITION_FRAGMENT_SHADER = /* glsl */ `
  uniform sampler2D uPositionTex;
  uniform sampler2D uVelocityTex;
  uniform sampler2D uTargetTex;
  uniform float uDt;

  varying vec2 vUv;

  void main() {
    float dt = clamp(uDt, 0.001, 0.033);
    vec3 pos = texture2D(uPositionTex, vUv).xyz;
    vec3 vel = texture2D(uVelocityTex, vUv).xyz;
    vec3 targetPos = texture2D(uTargetTex, vUv).xyz;

    vec3 nextPos = pos + vel * dt;

    // Generous local containment so digits scatter cleanly without flying off-world
    nextPos.x = clamp(nextPos.x, -3.6, 3.6);
    nextPos.y = clamp(nextPos.y, -2.1, 2.1);
    nextPos.z = clamp(nextPos.z, -1.8, 1.8);

    // Exact magnetic settle & lock so digits return 100% razor-sharp in ~1-1.5s
    float speed = length(vel);
    float dist = length(targetPos - nextPos);
    if (dist < 0.035 && speed < 0.25) {
      nextPos = mix(nextPos, targetPos, clamp(dt * 12.0, 0.0, 1.0));
    }
    if (length(targetPos - nextPos) < 0.01 && speed < 0.15) {
      nextPos = targetPos;
    }

    gl_FragColor = vec4(nextPos, 1.0);
  }
`

export const HERO_CLOCK_RENDER_VERTEX_SHADER = /* glsl */ `
  uniform sampler2D uPositionTex;
  uniform sampler2D uVelocityTex;
  uniform sampler2D uTargetTex;

  uniform float uPixelRatio;
  uniform float uPointSizeScale;
  uniform float uHeroExit;
  uniform float uSecondPhase;
  uniform float uOpacity;

  attribute vec2 aSimUv;
  attribute vec4 aRandom;

  varying float vColorMix;
  varying float vEnergy;
  varying float vColonPulse;
  varying float vAlpha;

  void main() {
    vec3 pos = texture2D(uPositionTex, aSimUv).xyz;
    vec3 vel = texture2D(uVelocityTex, aSimUv).xyz;
    vec3 targetPos = texture2D(uTargetTex, aSimUv).xyz;

    float speed = length(vel);
    float dist = length(pos - targetPos);
    float energy = smoothstep(0.08, 0.95, speed * 0.42 + dist * 0.65);

    // Gentle upward lift & dispersion as user scrolls from Phase 1 into Phase 2 (0.08 -> 0.24)
    float exitEase = uHeroExit * uHeroExit;
    pos.y += exitEase * (0.65 + aRandom.w * 1.15);
    pos.x += (aRandom.x - 0.5) * exitEase * 1.4;
    pos.z += (aRandom.y - 0.35) * exitEase * 0.95;

    vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
    gl_Position = projectionMatrix * mvPosition;

    float baseSize = (13.5 + aRandom.y * 9.5) * uPointSizeScale;
    float energySize = mix(1.0, 1.65, energy);
    float atten = 1.0 / max(1.6, -mvPosition.z);
    gl_PointSize = clamp(baseSize * energySize * atten * uPixelRatio, 1.4, 34.0);

    // Subtle 1 Hz breathing brightness strictly on colon ':' slots (aRandom.z > 0.5)
    float colonBreath = mix(1.0, 0.72 + 0.28 * cos(uSecondPhase * 6.2831853), aRandom.z);

    vColorMix = aRandom.x;
    vEnergy = energy;
    vColonPulse = colonBreath;
    vAlpha = uOpacity * (1.0 - smoothstep(0.0, 0.96, uHeroExit));
  }
`

export const HERO_CLOCK_RENDER_FRAGMENT_SHADER = /* glsl */ `
  varying float vColorMix;
  varying float vEnergy;
  varying float vColonPulse;
  varying float vAlpha;

  void main() {
    vec2 centered = gl_PointCoord - vec2(0.5);
    float dist = length(centered);
    if (dist > 0.5) discard;

    float core = exp(-dist * dist * mix(26.0, 12.0, vEnergy));
    float aura = pow(max(0.0, 1.0 - dist * 2.0), 2.1) * mix(0.32, 0.72, vEnergy);
    float glow = core + aura;

    // Rest state: refined rose gold #D49B6A -> champagne #E8C294 (capped below Bloom threshold)
    vec3 roseGold = vec3(0.655, 0.478, 0.325);
    vec3 champagne = vec3(0.735, 0.610, 0.460);
    vec3 restColor = mix(roseGold, champagne, vColorMix);
    restColor = min(restColor, vec3(0.74));

    // Energized state when swept: warm glowing champagne-white #FFE8C4 (kisses Bloom)
    vec3 hotChampagne = vec3(1.0, 0.910, 0.769);
    vec3 energyColor = hotChampagne * (1.18 + vEnergy * 0.55);

    vec3 color = mix(restColor, energyColor, vEnergy);
    float alpha = glow * vAlpha * vColonPulse * mix(0.84, 0.98, vEnergy);
    if (alpha < 0.004) discard;

    gl_FragColor = vec4(color, clamp(alpha, 0.0, 0.98));
  }
`

export const HERO_AMBIENT_DUST_VERTEX_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uPixelRatio;
  uniform float uReducedMotion;
  uniform float uOpacity;

  attribute vec4 aSeed;

  varying float vAlpha;

  void main() {
    float motion = mix(1.0, 0.12, uReducedMotion);
    float t = uTime * motion;
    float phase = aSeed.x * 6.28318;
    float speed = 0.06 + aSeed.y * 0.1;

    vec3 pos = position;
    pos.x += sin(t * speed + phase) * 0.28;
    pos.y += cos(t * speed * 0.72 + phase * 1.3) * 0.22;
    pos.z += sin(t * speed * 0.48 + phase * 0.9) * 0.16;

    vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
    gl_Position = projectionMatrix * mvPosition;

    float atten = 1.0 / max(1.8, -mvPosition.z);
    gl_PointSize = clamp((10.0 + aSeed.w * 14.0) * atten * uPixelRatio, 1.2, 10.0);

    float twinkle = 0.65 + 0.35 * sin(t * (0.45 + aSeed.y * 0.55) + phase);
    vAlpha = twinkle * (0.11 + aSeed.z * 0.12) * uOpacity;
  }
`

export const HERO_AMBIENT_DUST_FRAGMENT_SHADER = /* glsl */ `
  varying float vAlpha;

  void main() {
    vec2 centered = gl_PointCoord - vec2(0.5);
    float dist = length(centered);
    if (dist > 0.5) discard;

    float soft = pow(max(0.0, 1.0 - dist * 2.0), 2.4);
    vec3 color = vec3(0.82, 0.64, 0.44);
    float alpha = soft * vAlpha;
    if (alpha < 0.002) discard;

    gl_FragColor = vec4(color, alpha);
  }
`
