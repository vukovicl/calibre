export const GPGPU_QUAD_VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;

  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`

export const GPGPU_INIT_POS_FRAGMENT_SHADER = /* glsl */ `
  uniform sampler2D uTargetA;

  varying vec2 vUv;

  void main() {
    vec3 restLocal = texture2D(uTargetA, vUv).xyz;
    gl_FragColor = vec4(restLocal, 1.0);
  }
`

export const GPGPU_INIT_VEL_FRAGMENT_SHADER = /* glsl */ `
  varying vec2 vUv;

  void main() {
    gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);
  }
`

export const GPGPU_VELOCITY_FRAGMENT_SHADER = /* glsl */ `
  uniform sampler2D uPositionTex;
  uniform sampler2D uVelocityTex;
  uniform sampler2D uTargetA;
  uniform sampler2D uTargetB;
  uniform sampler2D uRandomTex;

  uniform float uMorphProgress;
  uniform float uBalanceWeight;
  uniform float uTime;
  uniform float uDt;
  uniform float uReducedMotion;

  uniform mat4 uMeshMVP;
  uniform vec3 uLocalRight;
  uniform vec3 uLocalUp;
  uniform vec3 uLocalFwd;

  uniform vec2 uMouseNdc;
  uniform vec2 uMouseVelNdc;
  uniform float uIsDragging;
  uniform float uAspect;

  varying vec2 vUv;

  // Compact, artifact-free 3D trigonometric curl-like turbulence field
  vec3 curlField(vec3 p) {
    float a = sin(p.y * 1.3 + p.z * 0.7);
    float b = cos(p.z * 1.2 - p.x * 0.8);
    float c = sin(p.x * 1.1 + p.y * 0.9);
    vec3 v1 = vec3(a - b, b - c, c - a);

    vec3 p2 = p * 2.13 + vec3(1.7, 9.2, 4.3);
    float d = sin(p2.y + p2.z * 0.5);
    float e = cos(p2.z - p2.x * 0.6);
    float f = sin(p2.x + p2.y * 0.7);
    return normalize(v1 + 0.45 * vec3(d - e, e - f, f - d) + vec3(0.0001));
  }

  void main() {
    float dt = clamp(uDt, 0.001, 0.033);
    float motion = mix(1.0, 0.2, uReducedMotion);

    // Strictly local sculpture coordinate space
    vec3 pos = texture2D(uPositionTex, vUv).xyz;
    vec3 vel = texture2D(uVelocityTex, vUv).xyz;
    vec4 rnd = texture2D(uRandomTex, vUv); // x: color/stiffness, y: size/variance, z: stagger, w: hairspringMask

    // 1. Staggered morph between Target A and Target B in local space
    float stagger = rnd.z * 0.16;
    float localT = smoothstep(stagger, 0.84 + stagger, uMorphProgress);
    vec3 targetA = texture2D(uTargetA, vUv).xyz;
    vec3 targetB = texture2D(uTargetB, vUv).xyz;
    vec3 targetPos = mix(targetA, targetB, localT);

    float burst = pow(max(0.0, sin(localT * 3.14159265)), 1.35);

    // Balance Wheel hairspring rhythmic watch-beat oscillation
    float springActive = rnd.w * uBalanceWeight * (1.0 - burst);
    if (springActive > 0.001) {
      float beat = sin(uTime * 4.2 * motion);
      float breathe = beat * 0.045;
      float rLen = max(0.05, length(targetPos.xy));
      float twist = beat * (0.038 * (1.0 - smoothstep(0.2, 1.2, rLen)));
      float ct = cos(twist);
      float st = sin(twist);
      targetPos.xy = vec2(
        targetPos.x * ct - targetPos.y * st,
        targetPos.x * st + targetPos.y * ct
      ) * (1.0 + breathe);
      targetPos.z += beat * 0.02;
    }

    // Gentle swirl impulse strictly mid-morph so physics fluidly reassembles
    if (burst > 0.005) {
      vec3 tangent = normalize(vec3(-pos.z, pos.y * 0.35 + (rnd.x - 0.5) * 0.6, pos.x) + vec3(0.001));
      vel += tangent * burst * (5.8 + rnd.y * 4.8) * dt;
    }

    // 2. Velocity-gated, depth-independent screen-space cursor impulse
    // Strictly 0.0 when mouse is stationary, outside canvas, or while dragging
    float mouseSpeed = length(uMouseVelNdc);
    float cursorGate = smoothstep(0.001, 0.015, mouseSpeed) * (1.0 - uIsDragging);
    if (cursorGate > 0.0001) {
      vec4 clip = uMeshMVP * vec4(pos, 1.0);
      if (clip.w > 0.05) {
        vec2 screenPos = clip.xy / clip.w;
        vec2 diff = (screenPos - uMouseNdc) * vec2(uAspect, 1.0);
        float dist = length(diff);
        float radius = 0.24;

        if (dist < radius) {
          float falloff = smoothstep(radius, 0.0, dist);
          float f2 = falloff * falloff;
          vec2 radDir = dist > 0.0001 ? diff / dist : vec2(1.0, 0.0);

          // Sweep vector projected into local sculpture basis
          vec3 sweepDir = uLocalRight * (uMouseVelNdc.x * 160.0) + uLocalUp * (uMouseVelNdc.y * 125.0);
          vec3 radialPush = (uLocalRight * radDir.x + uLocalUp * radDir.y) * (mouseSpeed * 32.0);
          vec3 zScatter = uLocalFwd * ((rnd.x - 0.5) * mouseSpeed * 42.0);

          float variance = 0.68 + rnd.y * 0.85;
          vel += (sweepDir + radialPush + zScatter) * f2 * variance * cursorGate * clamp(dt * 60.0, 0.25, 1.5);
        }
      }
    }

    // 3. Curl noise strictly gated by speed so swirling drops to 0.0 as particles slow near the wall
    vec3 toTarget = targetPos - pos;
    float dist = length(toTarget);
    float speed = length(vel);

    float curlFactor = smoothstep(1.2, 5.5, speed);
    if (curlFactor > 0.0001) {
      vel += curlField(pos * 1.2 + vec3(uTime * 0.4)) * curlFactor * 3.8 * dt;
    }

    // 4. Dynamic two-phase spring-damper return (gentle glide back ~2.5-3s, no oscillation)
    float returnStiffness = mix(6.5, 1.1, smoothstep(1.2, 8.0, speed));
    returnStiffness = mix(returnStiffness, 2.4, burst);
    vel += toTarget * (returnStiffness * (0.85 + rnd.x * 0.35)) * dt;

    // Gentle damping in flight, stronger damping near target to prevent endless oscillation
    float damping = mix(4.2, 1.65, smoothstep(0.08, 1.1, dist));
    vel *= exp(-damping * dt);

    // Clamp max speed for rock-solid numerical stability
    float postSpeed = length(vel);
    if (postSpeed > 14.0) {
      vel = (vel / postSpeed) * 14.0;
    }

    // 5. Local containment cylinder (models normalized <= 1.62, zero contact at rest)
    float cylRadius = 2.25;
    float floorY = -1.9;
    float ceilY = 1.9;

    vec3 nextPos = pos + vel * dt;
    float xzDist = length(nextPos.xz);
    if (xzDist > cylRadius) {
      vec2 radN = nextPos.xz / max(0.0001, xzDist);
      float vOut = dot(vel.xz, radN);
      if (vOut > 0.0) {
        vel.xz -= radN * vOut * 1.25;
      }
    }

    if (nextPos.y < floorY && vel.y < 0.0) {
      vel.y = -vel.y * 0.25;
    } else if (nextPos.y > ceilY && vel.y > 0.0) {
      vel.y = -vel.y * 0.25;
    }

    gl_FragColor = vec4(vel, 1.0);
  }
`

export const GPGPU_POSITION_FRAGMENT_SHADER = /* glsl */ `
  uniform sampler2D uPositionTex;
  uniform sampler2D uVelocityTex;
  uniform sampler2D uTargetA;
  uniform sampler2D uTargetB;
  uniform sampler2D uRandomTex;
  uniform float uMorphProgress;
  uniform float uBalanceWeight;
  uniform float uTime;
  uniform float uReducedMotion;
  uniform float uDt;

  varying vec2 vUv;

  void main() {
    float dt = clamp(uDt, 0.001, 0.033);
    float motion = mix(1.0, 0.2, uReducedMotion);
    vec3 pos = texture2D(uPositionTex, vUv).xyz;
    vec3 vel = texture2D(uVelocityTex, vUv).xyz;
    vec4 rnd = texture2D(uRandomTex, vUv);

    pos += vel * dt;

    // Local containment cylinder strictly matching velocity shader
    float cylRadius = 2.25;
    float floorY = -1.9;
    float ceilY = 1.9;

    float xzDist = length(pos.xz);
    if (xzDist > cylRadius) {
      pos.xz = (pos.xz / max(0.0001, xzDist)) * cylRadius;
    }
    pos.y = clamp(pos.y, floorY, ceilY);

    // Reconstruct exact local targetPos (matching velocity & render shaders)
    float stagger = rnd.z * 0.16;
    float localT = smoothstep(stagger, 0.84 + stagger, uMorphProgress);
    vec3 targetPos = mix(
      texture2D(uTargetA, vUv).xyz,
      texture2D(uTargetB, vUv).xyz,
      localT
    );

    float burst = pow(max(0.0, sin(localT * 3.14159265)), 1.35);
    float springActive = rnd.w * uBalanceWeight * (1.0 - burst);
    if (springActive > 0.001) {
      float beat = sin(uTime * 4.2 * motion);
      float breathe = beat * 0.045;
      float rLen = max(0.05, length(targetPos.xy));
      float twist = beat * (0.038 * (1.0 - smoothstep(0.2, 1.2, rLen)));
      float ct = cos(twist);
      float st = sin(twist);
      targetPos.xy = vec2(
        targetPos.x * ct - targetPos.y * st,
        targetPos.x * st + targetPos.y * ct
      ) * (1.0 + breathe);
      targetPos.z += beat * 0.02;
    }

    // HalfFloat ULP settle guard so slow nearly-home particles snap cleanly to targetPos
    float speed = length(vel);
    float dist = length(targetPos - pos);
    if (burst < 0.01 && dist < 0.03 && speed < 0.2) {
      pos = mix(pos, targetPos, clamp(dt * 8.0, 0.0, 1.0));
      if (dist < 0.004 && speed < 0.06) {
        pos = targetPos;
      }
    }

    gl_FragColor = vec4(pos, 1.0);
  }
`
