// MI Visual Studio — 16-Scene 4D-Periodic Seamless Loopable WebGL Shaders
// Every animation parameter is mapped to S¹ (cos(2π·phase), sin(2π·phase)) or integer cycles,
// guaranteeing mathematically bit-exact seamless loops at phase 0.0 == 1.0.

window.MI_SHADERS = {
  vertex: `
    attribute vec2 a_pos;
    varying vec2 v_uv;
    void main() {
      v_uv = a_pos * 0.5 + 0.5;
      gl_Position = vec4(a_pos, 0.0, 1.0);
    }
  `,

  fragment: `
    precision highp float;

    varying vec2 v_uv;

    uniform vec2  u_res;
    uniform float u_phase;       // [0, 1) exact seamless loop phase
    uniform int   u_scene;       // 0..33
    uniform int   u_symmetry;    // 0=off, 1=mirrorX, 2=quad
    uniform vec3  u_bg;
    uniform vec3  u_primary;
    uniform vec3  u_secondary;
    uniform vec3  u_accent;
    uniform float u_density;     // 0.5 .. 2.0
    uniform float u_intensity;   // 0.25 .. 1.8
    uniform float u_grain;       // 0.0 .. 1.0
    uniform float u_vignette;    // 0.0 .. 1.0
    uniform float u_audio;       // 0.0 .. 1.0
    uniform float u_bass;        // 0.0 .. 1.0
    uniform float u_strobe;      // 0.0 .. 1.0
    uniform float u_halo;        // 0.0 .. 1.0
    uniform vec2  u_haloAspect;
    uniform vec2  u_haloCentro;  // onde fica o respiro (a frase da letra pode sair do meio)
    uniform float u_grainSteps;  // integer grain frames per loop
    uniform float u_beats;       // batidas por volta (inteiro)

    const float TAU = 6.28318530718;

    // -------------------------------------------------------------------------
    // 4D Simplex Noise (Ashima Arts)
    // -------------------------------------------------------------------------
    vec4 mod289(vec4 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
    float mod289(float x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
    vec4 permute(vec4 x) { return mod289(((x * 34.0) + 1.0) * x); }
    float permute(float x) { return mod289(((x * 34.0) + 1.0) * x); }
    vec4 taylorInvSqrt(vec4 r) { return 1.79284291400159 - 0.85373472095314 * r; }
    float taylorInvSqrt(float r) { return 1.79284291400159 - 0.85373472095314 * r; }

    vec4 grad4(float j, vec4 ip) {
      const vec4 ones = vec4(1.0, 1.0, 1.0, -1.0);
      vec4 p, s;
      p.xyz = floor(fract(vec3(j) * ip.xyz) * 7.0) * ip.z - 1.0;
      p.w = 1.5 - dot(abs(p.xyz), ones.xyz);
      s = vec4(lessThan(p, vec4(0.0)));
      p.xyz = p.xyz + (s.xyz * 2.0 - 1.0) * s.www;
      return p;
    }

    float snoise(vec4 v) {
      const vec4 C = vec4(
        0.138196601125011,
        0.276393202250021,
        0.414589803375032,
       -0.447213595499958
      );
      vec4 i  = floor(v + dot(v, vec4(0.309016994374947451)));
      vec4 x0 = v - i + dot(i, C.xxxx);

      vec4 i0;
      vec3 isX = step(x0.yzw, x0.xxx);
      vec3 isYZ = step(x0.zww, x0.yyz);
      i0.x = isX.x + isX.y + isX.z;
      i0.yzw = 1.0 - isX;
      i0.y += isYZ.x + isYZ.y;
      i0.zw += 1.0 - isYZ.xy;
      i0.z += isYZ.z;
      i0.w += 1.0 - isYZ.z;

      vec4 i3 = clamp(i0, 0.0, 1.0);
      vec4 i2 = clamp(i0 - 1.0, 0.0, 1.0);
      vec4 i1 = clamp(i0 - 2.0, 0.0, 1.0);

      vec4 x1 = x0 - i1 + C.xxxx;
      vec4 x2 = x0 - i2 + C.yyyy;
      vec4 x3 = x0 - i3 + C.zzzz;
      vec4 x4 = x0 + C.wwww;

      i = mod289(i);
      float j0 = permute(permute(permute(permute(i.w) + i.z) + i.y) + i.x);
      vec4 j1 = permute(permute(permute(permute(
                i.w + vec4(i1.w, i2.w, i3.w, 1.0))
              + i.z + vec4(i1.z, i2.z, i3.z, 1.0))
              + i.y + vec4(i1.y, i2.y, i3.y, 1.0))
              + i.x + vec4(i1.x, i2.x, i3.x, 1.0));

      vec4 ip = vec4(1.0 / 294.0, 1.0 / 49.0, 1.0 / 7.0, 0.0);
      vec4 p0 = grad4(j0,   ip);
      vec4 p1 = grad4(j1.x, ip);
      vec4 p2 = grad4(j1.y, ip);
      vec4 p3 = grad4(j1.z, ip);
      vec4 p4 = grad4(j1.w, ip);

      vec4 norm = taylorInvSqrt(vec4(dot(p0,p0), dot(p1,p1), dot(p2,p2), dot(p3,p3)));
      p0 *= norm.x; p1 *= norm.y; p2 *= norm.z; p3 *= norm.w;
      p4 *= taylorInvSqrt(dot(p4,p4));

      vec3 m0 = max(0.6 - vec3(dot(x0,x0), dot(x1,x1), dot(x2,x2)), 0.0);
      vec2 m1 = max(0.6 - vec2(dot(x3,x3), dot(x4,x4)), 0.0);
      m0 = m0 * m0;
      m1 = m1 * m1;
      return 49.0 * (
        dot(m0 * m0, vec3(dot(p0, x0), dot(p1, x1), dot(p2, x2))) +
        dot(m1 * m1, vec2(dot(p3, x3), dot(p4, x4)))
      );
    }

    float loopNoise(vec2 p, float phase, float radius, float freqMult) {
      float a = phase * TAU * freqMult;
      return snoise(vec4(p, radius * cos(a), radius * sin(a)));
    }

    float loopFbm(vec2 p, float phase, float radius) {
      float f = 0.0;
      f += 0.56 * loopNoise(p, phase, radius, 1.0);
      f += 0.28 * loopNoise(p * 2.03 + vec2(11.4, -7.2), phase, radius * 1.15, 2.0);
      f += 0.16 * loopNoise(p * 4.11 + vec2(-5.8, 13.7), phase, radius * 0.9, 3.0);
      return f;
    }

    float bayer8(vec2 p) {
      vec2 c = mod(floor(p), 8.0);
      float v = 0.0;
      for (int i = 0; i < 3; i++) {
        vec2 b = mod(floor(c), 2.0);
        float q = b.x * 2.0 + b.y;
        float d = (q == 0.0) ? 0.0 : (q == 1.0 ? 2.0 : (q == 2.0 ? 3.0 : 1.0));
        v = v * 4.0 + d;
        c = floor(c * 0.5);
      }
      return (v + 0.5) / 64.0;
    }

    float hash12(vec2 p) {
      vec3 p3 = fract(vec3(p.xyx) * 0.1031);
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z);
    }

    float logoClearMask(vec2 p) {
      if (u_halo <= 0.001) return 0.0;
      vec2 q = (p - u_haloCentro) / max(u_haloAspect, vec2(0.15));
      float d = length(q);
      return u_halo * (1.0 - smoothstep(0.55, 1.28, d));
    }

    // Apply optional VJ symmetry mirroring
    vec2 applySymmetryPx(vec2 fragPx) {
      vec2 center = 0.5 * u_res;
      vec2 d = fragPx - center;
      if (u_symmetry == 1) {
        d.x = abs(d.x);
      } else if (u_symmetry == 2) {
        d = abs(d);
      }
      return center + d;
    }

    // -------------------------------------------------------------------------
    // SCENE 0: HALFTONE LED (Square-Pixel Matrix Wall)
    // -------------------------------------------------------------------------
    vec3 sceneHalftoneLed(vec2 fragPx, vec2 p, float phase) {
      float minDim = min(u_res.x, u_res.y);
      float cellPx = clamp(floor(minDim / (42.0 * u_density)), 6.0, 34.0);

      vec2 cellId = floor(fragPx / cellPx);
      vec2 cellUv = fract(fragPx / cellPx) - 0.5;
      vec2 cellCenterNorm = ((cellId + 0.5) * cellPx - 0.5 * u_res) / minDim;

      float rad = 0.72 * u_intensity;
      float angle = phase * TAU;

      vec2 warp = vec2(
        loopNoise(cellCenterNorm * 1.35 + vec2(1.7, 3.1), phase, rad, 1.0),
        loopNoise(cellCenterNorm * 1.35 + vec2(-4.2, 2.4), phase, rad, 1.0)
      );

      vec2 q = cellCenterNorm * 1.55 + warp * (0.48 * u_intensity);
      float field = loopFbm(q, phase, rad * 0.95);

      float diagWave = sin(cellCenterNorm.x * 2.1 - cellCenterNorm.y * 0.9 + warp.x * 1.5 + angle) * 0.22;
      float sideMass = smoothstep(0.08, -0.98, cellCenterNorm.x + warp.y * 0.38 + 0.14 * sin(angle)) * 0.44;

      float density = 0.40 + field * 0.44 + diagWave + sideMass + u_bass * 0.22;

      float clear = logoClearMask(cellCenterNorm);
      density = mix(density, min(density * 0.32, 0.16) + 0.04, clear * 0.94);
      density = clamp(density, 0.0, 1.0);

      float sqHalf = mix(0.06, 0.52, smoothstep(0.08, 0.92, density));
      sqHalf = clamp(sqHalf + u_audio * 0.06 * smoothstep(0.25, 0.85, density), 0.0, 0.52);

      vec2 d = abs(cellUv) - vec2(sqHalf);
      float aa = 1.0 / cellPx;
      float inSquare = 1.0 - smoothstep(-aa, aa, max(d.x, d.y));

      float midBand = smoothstep(0.22, 0.42, density) * (1.0 - smoothstep(0.55, 0.75, density));
      vec3 dotCol = mix(u_primary, u_secondary, midBand * 0.42);
      dotCol = mix(dotCol, u_primary, smoothstep(0.72, 0.92, density));

      return mix(u_bg, dotCol, inSquare);
    }

    // -------------------------------------------------------------------------
    // SCENE 1: BAYER DITHER (8x8 Ordered Dithering & Light Curtains)
    // -------------------------------------------------------------------------
    vec3 sceneBayerDither(vec2 fragPx, vec2 p, float phase) {
      float minDim = min(u_res.x, u_res.y);
      float pixelScale = clamp(floor(minDim / (220.0 * u_density)), 2.0, 8.0);
      vec2 px = floor(fragPx / pixelScale);
      vec2 pn = ((px + 0.5) * pixelScale - 0.5 * u_res) / minDim;

      float rad = 0.65 * u_intensity;
      float angle = phase * TAU;

      vec2 warp = vec2(
        loopNoise(pn * vec2(1.4, 0.85) + vec2(2.3, -1.9), phase, rad, 1.0),
        loopNoise(pn * vec2(0.9, 1.6) + vec2(-3.1, 4.2), phase, rad, 1.0)
      );

      float curtain = 0.5 + 0.5 * sin(pn.x * 3.4 + warp.x * 2.4 + angle);
      float depthCloud = 0.5 + 0.5 * loopFbm(pn * 1.45 + warp * 0.42, phase, rad);

      float r = length(pn * vec2(0.85, 1.0));
      float grooves = 0.5 + 0.5 * sin(r * 24.0 - angle * 2.0 + warp.y * 1.8);
      float grooveMask = smoothstep(0.9, 0.15, r) * 0.16;

      float luma = mix(depthCloud, curtain, 0.44) + (grooves - 0.5) * grooveMask + u_bass * 0.16;
      luma = clamp(luma, 0.0, 1.0);

      float clear = logoClearMask(pn);
      luma = mix(luma, min(luma * 0.32, 0.20), clear * 0.90);

      float threshold = bayer8(px);
      vec3 col;
      if (luma < 0.5) {
        float t = smoothstep(0.06, 0.5, luma);
        col = (t > threshold) ? u_secondary : u_bg;
      } else {
        float t = smoothstep(0.5, 0.92, luma);
        col = (t > threshold) ? u_primary : u_secondary;
      }

      float scan = 0.97 + 0.03 * sin(fragPx.y * 0.65);
      return col * scan;
    }

    // -------------------------------------------------------------------------
    // SCENE 2: TÚNEL INFINITO (Concentric Oval Architecture)
    // -------------------------------------------------------------------------
    vec3 sceneTunelInfinito(vec2 fragPx, vec2 p, float phase) {
      float minDim = min(u_res.x, u_res.y);
      float angle = phase * TAU;

      vec2 sway = vec2(cos(angle), sin(angle * 2.0) * 0.5) * 0.045 * u_intensity;
      vec2 q = p + sway;

      vec2 ovalCoord = vec2(q.x / 1.55, q.y);
      float r = length(ovalCoord);
      float theta = atan(ovalCoord.y, ovalCoord.x);

      float logR = log(max(r, 0.004));
      float ringFreq = 3.2 * u_density;
      float travel = phase * 3.0;
      float z = logR * ringFreq - travel;
      float ringIdx = floor(z);

      float wobble = loopNoise(vec2(cos(theta) * 1.4, sin(theta) * 1.4), phase, 0.45 * u_intensity, 1.0);
      float ringPos = fract(z + wobble * 0.08 * u_intensity);

      float thickness = 0.14 + 0.08 * u_bass;
      float mainRing = smoothstep(thickness, thickness - 0.025, abs(ringPos - 0.5));
      float thinRing = smoothstep(0.024, 0.008, abs(fract(z * 2.0) - 0.5));

      float cellPx = clamp(floor(minDim / (52.0 * u_density)), 5.0, 24.0);
      vec2 cellUv = fract(fragPx / cellPx) - 0.5;
      float radialFade = smoothstep(0.06, 0.42, r) * (1.0 - smoothstep(0.85, 1.65, r) * 0.25);

      float bandWave = 0.5 + 0.5 * sin(ringIdx * 1.5707963 + angle);
      float sqSize = mix(0.08, 0.44, clamp(mainRing * 0.85 + bandWave * 0.25 * radialFade, 0.0, 1.0));
      vec2 sd = abs(cellUv) - vec2(sqSize);
      float dotMask = 1.0 - smoothstep(-0.04, 0.04, max(sd.x, sd.y));

      float spokes = smoothstep(0.96, 0.995, abs(cos(theta * 8.0 + sin(angle) * 0.2))) * radialFade * 0.45;

      vec3 col = u_bg;
      col = mix(col, u_secondary, dotMask * radialFade * 0.65);
      col = mix(col, u_primary, clamp(mainRing * radialFade * 0.85 + thinRing * radialFade * 0.45 + spokes, 0.0, 1.0));

      float coreMask = 1.0 - smoothstep(0.14, 0.38, r);
      col = mix(col, u_bg, coreMask * (0.6 + 0.38 * u_halo));
      return col;
    }

    // -------------------------------------------------------------------------
    // SCENE 3: MURAL CINÉTICO (Background Field for Infinite Logo Wall)
    // -------------------------------------------------------------------------
    vec3 sceneMuralBg(vec2 fragPx, vec2 p, float phase) {
      float minDim = min(u_res.x, u_res.y);
      float cellPx = clamp(floor(minDim / (48.0 * u_density)), 6.0, 28.0);
      vec2 cellId = floor(fragPx / cellPx);
      vec2 cellUv = fract(fragPx / cellPx) - 0.5;
      vec2 pn = ((cellId + 0.5) * cellPx - 0.5 * u_res) / minDim;

      float angle = phase * TAU;
      float rad = 0.6 * u_intensity;

      float n = loopFbm(pn * 1.4, phase, rad);
      float bands = 0.5 + 0.5 * sin(pn.y * 10.0 + n * 2.2 - angle * 2.0);
      float sweep = 0.5 + 0.5 * sin(pn.x * 2.6 - pn.y * 1.2 + angle);
      float d = clamp(mix(bands, sweep, 0.55) * 0.65 + u_bass * 0.2, 0.0, 1.0);

      float sqHalf = mix(0.04, 0.36, smoothstep(0.2, 0.9, d));
      vec2 sd = abs(cellUv) - vec2(sqHalf);
      float inSq = 1.0 - smoothstep(-0.04, 0.04, max(sd.x, sd.y));

      return mix(u_bg, u_secondary, inSq * 0.58);
    }

    // -------------------------------------------------------------------------
    // SCENE 4: TOPOGRAFIA DENSA (Contours & Halftone Valleys)
    // -------------------------------------------------------------------------
    vec3 sceneTopografia(vec2 fragPx, vec2 p, float phase) {
      float minDim = min(u_res.x, u_res.y);
      float rad = 0.58 * u_intensity;
      float angle = phase * TAU;

      vec2 q = p * vec2(1.15, 1.35);
      vec2 warp = vec2(
        loopNoise(q * 0.9 + vec2(3.4, -2.1), phase, rad, 1.0),
        loopNoise(q * 0.9 + vec2(-1.8, 5.2), phase, rad, 1.0)
      );
      float h = loopFbm(q + warp * (0.52 * u_intensity), phase, rad);

      float levels = 11.0 * u_density;
      float contourPhase = h * levels + phase * 2.0;
      float f = abs(fract(contourPhase) - 0.5);
      float lineW = 0.055 + u_bass * 0.04;
      float contour = 1.0 - smoothstep(lineW * 0.5, lineW * 1.3, f);

      float majorF = abs(fract(contourPhase * 0.25) - 0.5);
      float majorLine = 1.0 - smoothstep(0.015, 0.038, majorF);

      float pxScale = clamp(floor(minDim / 200.0), 2.0, 6.0);
      vec2 px = floor(fragPx / pxScale);
      float bayer = bayer8(px);
      float mist = smoothstep(-0.25, 0.55, h + 0.15 * sin(angle + p.x * 2.0));
      float ditherMist = step(bayer, mist * 0.42);

      float clear = logoClearMask(p);
      float mask = 1.0 - clear * 0.80;

      vec3 col = u_bg;
      col = mix(col, u_secondary, ditherMist * 0.42 * mask);
      col = mix(col, u_secondary, contour * 0.58 * mask);
      col = mix(col, u_primary, majorLine * 0.88 * mask);
      return col;
    }

    // -------------------------------------------------------------------------
    // SCENE 5: SCANWAVE (Layered Architectural Oscilloscope Waves)
    // -------------------------------------------------------------------------
    vec3 sceneScanwave(vec2 fragPx, vec2 p, float phase) {
      float angle = phase * TAU;
      float rad = 0.65 * u_intensity;
      float clear = logoClearMask(p);
      float mask = 1.0 - clear * 0.78;

      vec3 col = u_bg;
      float lineCount = 14.0 * u_density;

      // Continuous periodic wave ribbon field
      float yBase = p.y * lineCount;
      float bandId = floor(yBase);
      float bandLocal = fract(yBase) - 0.5;

      float wave1 = loopNoise(vec2(p.x * 1.8, bandId * 0.28), phase, rad, 1.0);
      float wave2 = sin(p.x * 4.5 + bandId * 0.65 + angle * 2.0) * 0.35;
      float amp = (0.38 * u_intensity + u_bass * 0.35) * (0.65 + 0.35 * cos(p.x * 1.4));
      float disp = (wave1 * 0.72 + wave2 * 0.28) * amp;

      float dist = abs(bandLocal - disp * 0.65);
      float thick = 0.045 + 0.03 * u_audio;
      float sharpLine = 1.0 - smoothstep(thick, thick + 0.045, dist);
      float softGlow = (1.0 - smoothstep(0.0, 0.45, dist)) * 0.32;

      // Accent every 3rd wave
      float isAccent = step(0.66, fract(bandId * 0.3333));
      float sweep = 0.55 + 0.45 * sin(p.x * 2.2 - angle + bandId * 0.2);

      col = mix(col, u_secondary, softGlow * sweep * mask);
      col = mix(col, mix(u_secondary, u_primary, isAccent * 0.85 + 0.15), sharpLine * sweep * mask);

      // Subtle vertical halftone bars in background
      float pxScale = clamp(floor(min(u_res.x, u_res.y) / 180.0), 2.0, 6.0);
      float dither = step(bayer8(floor(fragPx / pxScale)), softGlow * 0.45 * mask);
      col = mix(col, u_primary, dither * 0.22);

      return col;
    }

    // -------------------------------------------------------------------------
    // SCENE 6: GRADE PERSPECTIVA (Infinite 3D Architectural Horizon Grid)
    // -------------------------------------------------------------------------
    vec3 sceneGradePerspectiva(vec2 fragPx, vec2 p, float phase) {
      float angle = phase * TAU;
      float horizonY = 0.02 * sin(angle) * u_intensity;
      float dy = abs(p.y - horizonY);
      float depth = 0.28 / max(dy, 0.012);

      // Subtle periodic lateral drift
      float lateral = p.x * depth + sin(angle) * 0.6 * u_intensity;
      // Seamless forward motion (integer 4 grid cells per loop!)
      float zMove = depth - phase * 4.0;

      // Subtle surface ripple
      float ripple = loopNoise(vec2(lateral * 0.25, zMove * 0.2), phase, 0.4 * u_intensity, 1.0);
      float gx = abs(fract(lateral * (0.9 * u_density) + ripple * 0.08) - 0.5);
      float gz = abs(fract(zMove * (0.9 * u_density)) - 0.5);

      float lineW = clamp(0.032 + 0.018 * (1.0 / max(depth * 0.35, 0.5)) + u_bass * 0.02, 0.02, 0.09);
      float lineX = 1.0 - smoothstep(lineW * 0.4, lineW, gx);
      float lineZ = 1.0 - smoothstep(lineW * 0.4, lineW, gz);
      float grid = max(lineX, lineZ);

      // Energy pulse rings rushing smoothly from horizon toward audience
      float pulseWave = smoothstep(0.86, 1.0, 0.5 + 0.5 * sin(depth * 1.4 - angle * 2.0));

      // Fade cleanly into horizon mist
      float fog = smoothstep(0.015, 0.24, dy);
      float horizonGlow = exp(-dy * 12.0);

      // Halftone dithered sky/horizon band
      float pxScale = clamp(floor(min(u_res.x, u_res.y) / 170.0), 2.0, 6.0);
      float dither = step(bayer8(floor(fragPx / pxScale)), horizonGlow * 0.72);

      float clear = logoClearMask(p);
      float mask = 1.0 - clear * 0.78;

      vec3 col = u_bg;
      col = mix(col, u_secondary, dither * 0.55 * mask);
      col = mix(col, u_secondary, grid * fog * 0.65 * mask);
      col = mix(col, u_primary, grid * fog * (0.35 + 0.65 * pulseWave) * mask);
      return col;
    }

    // -------------------------------------------------------------------------
    // SCENE 7: VÓRTICE RADIAL (Halftone Starburst & Pulse Rings)
    // -------------------------------------------------------------------------
    vec3 sceneVorticeRadial(vec2 fragPx, vec2 p, float phase) {
      float minDim = min(u_res.x, u_res.y);
      float angle = phase * TAU;
      float r = length(p);
      float theta = atan(p.y, p.x);

      // Rotating starburst rays (exact integer rotation per loop -> 100% seamless)
      float rayCount = floor(12.0 * u_density);
      float twist = r * 2.2 * u_intensity * sin(angle);
      float rays = 0.5 + 0.5 * cos(theta * rayCount + angle + twist);
      rays = pow(rays, 2.2);

      // Expanding concentric waves
      float rings = 0.5 + 0.5 * sin(r * 16.0 * u_density - angle * 3.0);
      float noiseMod = loopNoise(vec2(cos(theta) * 1.6, sin(theta) * 1.6) + p * 0.8, phase, 0.55 * u_intensity, 1.0);

      float field = clamp(rays * 0.62 + rings * 0.28 + noiseMod * 0.22 + u_bass * 0.22, 0.0, 1.0);
      field *= smoothstep(0.06, 0.36, r);

      float clear = logoClearMask(p);
      field *= (1.0 - clear * 0.86);

      // Crisp square halftone matrix rendering of the vortex
      float cellPx = clamp(floor(minDim / (46.0 * u_density)), 5.0, 26.0);
      vec2 cellUv = fract(fragPx / cellPx) - 0.5;
      float sqHalf = mix(0.03, 0.48, smoothstep(0.08, 0.92, field));
      vec2 sd = abs(cellUv) - vec2(sqHalf);
      float aa = 1.0 / cellPx;
      float inSq = 1.0 - smoothstep(-aa, aa, max(sd.x, sd.y));

      vec3 dotCol = mix(u_secondary, u_primary, smoothstep(0.35, 0.78, field));
      return mix(u_bg, dotCol, inSq);
    }

    // -------------------------------------------------------------------------
    // SCENE 8: CHUVA LED (Architectural Pixel Streams)
    // -------------------------------------------------------------------------
    vec3 sceneChuvaLed(vec2 fragPx, vec2 p, float phase) {
      float minDim = min(u_res.x, u_res.y);
      float cellPx = clamp(floor(minDim / (44.0 * u_density)), 6.0, 28.0);
      vec2 cellId = floor(fragPx / cellPx);
      vec2 cellUv = fract(fragPx / cellPx) - 0.5;
      vec2 pn = ((cellId + 0.5) * cellPx - 0.5 * u_res) / minDim;

      float colRand = hash12(vec2(cellId.x, 7.13));
      float colRand2 = hash12(vec2(cellId.x, 31.7));
      // Integer speeds (1, 2, or 3 full passes per loop) -> 100% seamless!
      float speed = 1.0 + floor(colRand * 3.0);
      float yCoord = pn.y * (1.2 + colRand2 * 0.9) + phase * speed + colRand * 5.0;
      float trail = fract(yCoord);

      // Sharp bright head with decaying tail
      float head = smoothstep(0.08, 0.0, trail);
      float tail = pow(1.0 - trail, 2.6) * (0.45 + 0.55 * colRand2);

      // Modulate density smoothly across horizontal stage
      float wave = 0.55 + 0.45 * sin(pn.x * 2.5 + phase * TAU + colRand * 3.0);
      float energy = clamp((tail * 0.75 + head * 0.95) * wave + u_bass * 0.2, 0.0, 1.0);

      // Subtle random flicker quantized to loop steps
      float stepT = floor(phase * 24.0);
      float flick = 0.8 + 0.2 * hash12(vec2(cellId.x + stepT * 3.0, cellId.y));
      energy *= flick;

      float clear = logoClearMask(pn);
      energy *= (1.0 - clear * 0.86);

      float sqHalf = mix(0.04, 0.44, smoothstep(0.08, 0.9, energy));
      vec2 sd = abs(cellUv) - vec2(sqHalf);
      float inSq = 1.0 - smoothstep(-0.04, 0.04, max(sd.x, sd.y));

      vec3 dotCol = mix(u_secondary, u_primary, smoothstep(0.45, 0.88, energy));
      return mix(u_bg, dotCol, inSq);
    }

    // -------------------------------------------------------------------------
    // SCENE 9: COLUNAS BRUTALISTAS (Fluted Glass / Architectural Pillars)
    // -------------------------------------------------------------------------
    vec3 sceneColunasBrutalistas(vec2 fragPx, vec2 p, float phase) {
      float minDim = min(u_res.x, u_res.y);
      float angle = phase * TAU;

      float colCount = floor(18.0 * u_density);
      // Seamless horizontal drift (integer 2 columns per loop)
      float xTrack = p.x * colCount - phase * 2.0;
      float colId = floor(xTrack);
      float colU = fract(xTrack); // [0, 1) inside each fluted pillar

      // Cylindrical lighting curve across each rib
      float flute = pow(sin(colU * 3.14159265), 0.75);
      float edgeShadow = smoothstep(0.0, 0.08, colU) * smoothstep(1.0, 0.92, colU);

      // Sweeping diagonal shadow/light wave refracted through the ribs
      float n = loopFbm(vec2(colId * 0.14, p.y * 0.85), phase, 0.65 * u_intensity);
      float sweep = 0.5 + 0.5 * sin(colId * 0.35 + p.y * 1.4 - angle * 2.0 + n * 2.4);
      float luma = clamp((0.18 + 0.82 * sweep) * flute * edgeShadow + u_bass * 0.18, 0.0, 1.0);

      float clear = logoClearMask(p);
      luma = mix(luma, luma * 0.25, clear * 0.86);

      // Subtle Bayer dither on rib shadow transitions for tactile print feel
      float pxScale = clamp(floor(minDim / 210.0), 2.0, 6.0);
      float dither = bayer8(floor(fragPx / pxScale));

      vec3 col;
      if (luma < 0.52) {
        float t = smoothstep(0.05, 0.52, luma);
        col = (t > dither) ? u_secondary : u_bg;
      } else {
        float t = smoothstep(0.52, 0.92, luma);
        col = (t > dither) ? u_primary : u_secondary;
      }
      return col;
    }

    // -------------------------------------------------------------------------
    // SCENE 10: ONDA LÍQUIDA (Posterized Silkscreen Fluid Currents)
    // -------------------------------------------------------------------------
    vec3 sceneOndaLiquida(vec2 fragPx, vec2 p, float phase) {
      float minDim = min(u_res.x, u_res.y);
      float rad = 0.68 * u_intensity;

      // Double domain-warping for hypnotic marble/ink liquid motion
      vec2 q = p * (1.25 * u_density);
      vec2 w1 = vec2(
        loopFbm(q + vec2(1.2, -3.4), phase, rad),
        loopFbm(q + vec2(-4.1, 2.7), phase, rad)
      );
      vec2 w2 = vec2(
        loopFbm(q + w1 * (1.25 * u_intensity) + vec2(5.2, 1.3), phase, rad * 0.9),
        loopFbm(q + w1 * (1.25 * u_intensity) + vec2(-2.8, -4.6), phase, rad * 0.9)
      );

      float f = 0.5 + 0.5 * loopFbm(q + w2 * (0.95 * u_intensity), phase, rad);
      f = clamp(f + u_bass * 0.12, 0.0, 1.0);

      // Graphic silkscreen contour bands + halftone transition fringe
      float bands = 5.0;
      float bf = f * bands;
      float bandIdx = floor(bf);
      float bandFrac = fract(bf);
      float border = smoothstep(0.06, 0.0, abs(bandFrac - 0.5) - 0.44);

      float pxScale = clamp(floor(minDim / 200.0), 2.0, 6.0);
      float bayer = bayer8(floor(fragPx / pxScale));
      float ditherEdge = step(bayer, smoothstep(0.18, 0.82, bandFrac));

      float clear = logoClearMask(p);
      float tone = (bandIdx + ditherEdge) / bands;
      tone *= (1.0 - clear * 0.82);

      vec3 col = mix(u_bg, u_secondary, smoothstep(0.12, 0.58, tone));
      col = mix(col, u_primary, smoothstep(0.58, 0.92, tone));
      col = mix(col, u_primary, border * 0.45 * (1.0 - clear * 0.85));
      return col;
    }

    // -------------------------------------------------------------------------
    // SCENE 11: INTERFERÊNCIA MOIRÉ (Op-Art Dual Concentric Lattices)
    // -------------------------------------------------------------------------
    vec3 sceneMoire(vec2 fragPx, vec2 p, float phase) {
      float angle = phase * TAU;
      float orbit = 0.24 * u_intensity;

      // Two counter-orbiting centers + one pulsing center -> 100% seamless
      vec2 c1 = vec2(cos(angle), sin(angle) * 0.65) * orbit;
      vec2 c2 = vec2(-cos(angle), -sin(angle * 2.0) * 0.55) * orbit;

      float freq = 34.0 * u_density;
      float r1 = length(p - c1);
      float r2 = length(p - c2);

      float w1 = sin(r1 * freq - angle * 2.0);
      float w2 = sin(r2 * freq + angle * 2.0);
      float moire = 0.5 + 0.5 * (w1 * w2);

      // Crisp graphic quantization
      float sharp = smoothstep(0.42, 0.58, moire + u_bass * 0.14);
      float mid = smoothstep(0.22, 0.50, moire) * (1.0 - sharp);

      float clear = logoClearMask(p);
      float mask = 1.0 - clear * 0.84;

      vec3 col = u_bg;
      col = mix(col, u_secondary, mid * 0.72 * mask);
      col = mix(col, u_primary, sharp * 0.92 * mask);
      return col;
    }

    // -------------------------------------------------------------------------
    // SCENE 12: CÂMARA CÚBICA (Infinite Brutalist Square Corridor Tunnel)
    // -------------------------------------------------------------------------
    vec3 sceneCamaraCubica(vec2 fragPx, vec2 p, float phase) {
      float minDim = min(u_res.x, u_res.y);
      float angle = phase * TAU;

      // Subtle periodic camera sway & slight roll
      float roll = 0.08 * sin(angle) * u_intensity;
      float cr = cos(roll), sr = sin(roll);
      vec2 q = mat2(cr, -sr, sr, cr) * p;
      q += vec2(sin(angle), cos(angle * 2.0) * 0.5) * 0.035 * u_intensity;

      // Chebyshev / square corridor metric (aspect-balanced for 16:9 stages)
      vec2 box = abs(q * vec2(0.68, 1.0));
      float d = max(box.x, box.y);

      float logD = log(max(d, 0.005));
      float z = logD * (3.4 * u_density) - phase * 4.0; // exact 4 frames per loop
      float zFrac = fract(z);
      float zIdx = floor(z);

      // Crisp architectural frame edges
      float frameThick = 0.09 + 0.06 * u_bass;
      float frame = smoothstep(frameThick, frameThick - 0.025, abs(zFrac - 0.5));
      float subFrame = smoothstep(0.022, 0.008, abs(fract(z * 2.0) - 0.5));

      // Corner diagonal struts connecting the corridor into infinity
      float diag = abs(box.x - box.y);
      float strut = 1.0 - smoothstep(0.003, 0.011, diag);

      // Alternating halftone walls inside corridor bays
      float cellPx = clamp(floor(minDim / (56.0 * u_density)), 4.0, 22.0);
      vec2 cellUv = fract(fragPx / cellPx) - 0.5;
      float altBay = step(0.5, fract(zIdx * 0.5));
      float sqSize = mix(0.06, 0.36, altBay * smoothstep(0.1, 0.55, d));
      vec2 sd = abs(cellUv) - vec2(sqSize);
      float dots = 1.0 - smoothstep(-0.04, 0.04, max(sd.x, sd.y));

      float depthFade = smoothstep(0.06, 0.36, d);
      vec3 col = u_bg;
      col = mix(col, u_secondary, dots * depthFade * 0.55);
      col = mix(col, u_secondary, (subFrame * 0.5 + strut * 0.55) * depthFade);
      col = mix(col, u_primary, frame * depthFade * 0.92);

      // Clean center room for logo
      float core = 1.0 - smoothstep(0.12, 0.34, d);
      col = mix(col, u_bg, core * (0.55 + 0.42 * u_halo));
      return col;
    }

    // -------------------------------------------------------------------------
    // SCENE 13: ESPECTRO SÓLIDO (Harmonic Vertical LED Bars)
    // -------------------------------------------------------------------------
    vec3 sceneEspectroSolido(vec2 fragPx, vec2 p, float phase) {
      float angle = phase * TAU;
      float barCount = floor(28.0 * u_density);

      // Symmetrical bar index from center
      float xScaled = p.x * barCount;
      float barId = floor(xScaled);
      float barU = fract(xScaled);
      float barCenter = (barId + 0.5) / barCount;

      // Crisp vertical gap between LED columns
      float inBarX = smoothstep(0.08, 0.14, barU) * smoothstep(0.92, 0.86, barU);

      // Harmonic wave height (100% periodic)
      float n = loopNoise(vec2(barCenter * 2.2, 1.5), phase, 0.75 * u_intensity, 1.0);
      float w1 = 0.5 + 0.5 * sin(abs(barCenter) * 8.0 - angle * 2.0);
      float w2 = 0.5 + 0.5 * cos(barCenter * 5.0 + angle);
      float h = 0.12 + (0.34 * w1 + 0.22 * w2 + 0.24 * (0.5 + 0.5 * n)) * (0.65 + 0.35 * u_intensity);
      h = clamp(h + u_bass * 0.28, 0.08, 0.92);

      // Clear center region gently if logo is active
      float clear = logoClearMask(vec2(barCenter, 0.0));
      h = mix(h, h * 0.32, clear * 0.75);

      // Segmented LED bricks vertically
      float yAbs = abs(p.y) * 2.0; // 0 at center, 1 at edge
      float segCount = 26.0;
      float segV = fract(yAbs * segCount);
      float inBrick = smoothstep(0.12, 0.22, segV) * smoothstep(0.88, 0.78, segV);

      float lit = step(yAbs, h) * inBarX * inBrick;
      float peak = smoothstep(0.045, 0.0, abs(yAbs - h)) * inBarX;
      float dimGrid = inBarX * inBrick * 0.12;

      vec3 barCol = mix(u_secondary, u_primary, smoothstep(0.15, h, yAbs));
      vec3 col = mix(u_bg, u_secondary, dimGrid);
      col = mix(col, barCol, lit * 0.92);
      col = mix(col, u_primary, peak);
      return col;
    }

    // -------------------------------------------------------------------------
    // SCENE 14: CAMPO ESTELAR (Infinite Warp Speed Particles)
    // -------------------------------------------------------------------------
    vec3 sceneCampoEstelar(vec2 fragPx, vec2 p, float phase) {
      float angle = phase * TAU;
      vec2 sway = vec2(cos(angle), sin(angle)) * 0.03 * u_intensity;
      vec2 q = p + sway;

      vec3 col = u_bg;
      float clear = logoClearMask(p);
      float mask = 1.0 - clear * 0.85;

      // 4 parallax depth layers advancing seamlessly toward camera
      for (int layer = 0; layer < 4; layer++) {
        float fl = float(layer);
        // Exact integer depth cycle per loop (layer + phase wraps identically!)
        float zRaw = fract(phase * 2.0 + fl * 0.25); // 0 = far, 1 = close
        float depth = mix(8.0, 0.35, zRaw);
        float fade = smoothstep(0.0, 0.22, zRaw) * smoothstep(1.0, 0.82, zRaw);

        float gridScale = (5.0 + fl * 2.5) * u_density;
        vec2 uv = q * depth * gridScale;
        vec2 id = floor(uv);
        vec2 gv = fract(uv) - 0.5;

        float rnd1 = hash12(id + vec2(fl * 19.3, fl * 7.7));
        float rnd2 = hash12(id + vec2(fl * 41.1, fl * 13.9));

        if (rnd1 > 0.45) {
          vec2 jitter = (vec2(rnd1, rnd2) - 0.5) * 0.62;
          vec2 d = gv - jitter;
          // Crisp pixel square / cross star that grows as it approaches
          float sz = mix(0.035, 0.14, zRaw) * (0.7 + 0.5 * rnd2 + u_bass * 0.4);
          float sq = 1.0 - smoothstep(sz * 0.7, sz * 1.1, max(abs(d.x), abs(d.y)));
          // Subtle radial motion streak
          vec2 radDir = normalize(q + vec2(0.0001));
          float streak = exp(-abs(dot(d, vec2(-radDir.y, radDir.x))) * 28.0) *
                         smoothstep(sz * 3.5, 0.0, abs(dot(d, radDir))) * zRaw * 0.55;

          vec3 starCol = mix(u_secondary, u_primary, smoothstep(0.35, 0.85, zRaw));
          col = mix(col, starCol, clamp((sq + streak) * fade * mask, 0.0, 1.0));
        }
      }
      return col;
    }

    // -------------------------------------------------------------------------
    // SCENE 15: XADREZ CINÉTICO (Op-Art Warped Checkerboard)
    // -------------------------------------------------------------------------
    vec3 sceneXadrezCinetico(vec2 fragPx, vec2 p, float phase) {
      float angle = phase * TAU;
      float rad = 0.62 * u_intensity;

      // Smooth periodic optical distortion
      vec2 warp = vec2(
        loopNoise(p * 1.15 + vec2(2.1, -1.7), phase, rad, 1.0),
        loopNoise(p * 1.15 + vec2(-3.3, 4.2), phase, rad, 1.0)
      );

      float ripple = sin(length(p) * 6.0 - angle * 2.0) * 0.09 * u_intensity;
      vec2 q = p + warp * (0.28 * u_intensity) + normalize(p + vec2(0.0001)) * ripple;

      // Scroll diagonally by exact 2 checker periods (1 period = 2 tiles -> 4 tiles) for 100% seamless loop
      float tiles = 6.5 * u_density;
      vec2 g = q * tiles + vec2(phase * 2.0, -phase * 2.0);

      vec2 cell = floor(g);
      vec2 f = fract(g);
      float checker = mod(cell.x + cell.y, 2.0);

      // Soft anti-aliased transition at checker edges
      float edgeX = smoothstep(0.0, 0.04, f.x) * smoothstep(1.0, 0.96, f.x);
      float edgeY = smoothstep(0.0, 0.04, f.y) * smoothstep(1.0, 0.96, f.y);
      float tileInterior = edgeX * edgeY;

      // Alternate secondary halftone dots inside the empty squares for richness
      float minDim = min(u_res.x, u_res.y);
      float dotCell = clamp(floor(minDim / 64.0), 4.0, 18.0);
      vec2 dotUv = fract(fragPx / dotCell) - 0.5;
      float microDot = 1.0 - smoothstep(0.16, 0.24, max(abs(dotUv.x), abs(dotUv.y)));

      float clear = logoClearMask(p);
      float mask = 1.0 - clear * 0.86;

      vec3 col = mix(u_bg, u_secondary, microDot * 0.35 * (1.0 - checker) * mask);
      col = mix(col, mix(u_secondary, u_primary, 0.85), checker * tileInterior * mask);
      // Thin architectural grid line between cells
      col = mix(col, u_secondary, (1.0 - tileInterior) * 0.45 * mask);
      return col;
    }

    // Carregando: só o fundo (grade de pontos e linhas de varredura bem leves). A barra é desenhada
    // por cima no canvas 2D, porque enche no tamanho do trecho do telão, não no loop.
    vec3 sceneCarregando(vec2 fragPx, vec2 p, float phase) {
      vec3 col = u_bg;
      float scan = 0.5 + 0.5 * sin(fragPx.y * 1.5708);
      col = mix(col, u_secondary, 0.05 * scan * u_intensity);
      vec2 g = fract(p * 14.0 * u_density + vec2(0.0, phase)) - 0.5;
      float ponto = smoothstep(0.09, 0.03, length(g));
      col = mix(col, u_secondary, ponto * 0.22 * u_intensity);
      return col;
    }

    // -------------------------------------------------------------------------
    // SCENE 17: SANGUE (Hemácias correndo num vaso, com o coração batendo)
    // Fundo de plasma que escorre; três camadas de células em profundidade, cada uma andando um
    // número inteiro de casas por volta (loop sem emenda); cada célula é um disco bicôncavo
    // (borda cheia, miolo fundo) que gira e capota. Quatro batidas de coração por volta.
    // -------------------------------------------------------------------------
    vec3 sceneSangue(vec2 fragPx, vec2 p, float phase) {
      float angle = phase * TAU;
      // Pulso: subida rápida e descida lenta, 4 por volta; o grave do som soma
      float bat = fract(phase * 4.0);
      float pulso = clamp(exp(-bat * 9.0) + 0.55 * exp(-abs(bat - 0.16) * 22.0) + u_bass * 0.6, 0.0, 1.4);

      // Parede do vaso: a correnteza ondula o espaço (só com ângulo: periódico)
      vec2 flow = vec2(
        loopNoise(p * 0.9 + vec2(4.1, 1.3), phase, 0.45, 1.0),
        loopNoise(p * 0.9 + vec2(-2.7, 6.2), phase, 0.45, 1.0)
      );
      vec2 q = p + flow * 0.08 * u_intensity;

      // Plasma: veios escuros e claros escorrendo, mais vivos no pulso
      float n1 = loopNoise(q * 1.6 + vec2(0.0, 2.0), phase, 0.6, 1.0);
      float n2 = loopNoise(q * 4.2 + vec2(7.0, -3.0), phase, 0.35, 2.0);
      float veio = smoothstep(0.55, 0.95, 1.0 - abs(n1)) * 0.5 + 0.25 * n2;
      vec3 col = mix(u_bg, u_secondary, clamp(0.18 + 0.32 * veio + 0.18 * pulso, 0.0, 1.0));
      // Parede do vaso: escurece em cima e embaixo, como um tubo
      float tubo = smoothstep(0.62, 0.25, abs(q.y + 0.06 * sin(q.x * 3.0 + angle)));
      col = mix(u_bg, col, 0.35 + 0.65 * tubo);

      float clear = logoClearMask(p);
      float mask = 1.0 - clear * 0.8;

      for (int layer = 0; layer < 3; layer++) {
        float fl = float(layer);
        float perto = fl / 2.0;                       // 0 = fundo, 1 = frente
        float escala = (2.6 - fl * 0.7) * u_density;   // células maiores na frente
        float casas = 1.0 + fl;                        // casas por volta (inteiro)
        vec2 uv = q * escala + vec2(phase * casas * 3.0, fl * 5.31);
        // o pulso empurra: a camada da frente dá um tranco a cada batida
        uv.x += 0.18 * perto * u_intensity * (exp(-bat * 6.0) - 0.15);
        vec2 id = floor(uv);
        vec2 gv = fract(uv) - 0.5;

        float r1 = hash12(id + vec2(fl * 17.1, 3.7));
        float r2 = hash12(id + vec2(5.3, fl * 29.3));
        float r3 = hash12(id + vec2(fl * 11.9, fl * 2.3 + 8.1));
        if (r1 < 0.25 + 0.15 * fl) continue;          // nem toda casa tem célula

        // bamboleia dentro da casa (frequências inteiras: periódico)
        vec2 centro = (vec2(r2, r3) - 0.5) * 0.32
                    + 0.07 * vec2(sin(angle * 2.0 + r1 * TAU), cos(angle * 3.0 + r2 * TAU));
        vec2 d = gv - centro;

        // gira e capota (o disco achata quando fica de lado)
        float rot = r3 * TAU + angle * (r1 > 0.6 ? 1.0 : -1.0);
        float cr = cos(rot), sr = sin(rot);
        d = vec2(cr * d.x - sr * d.y, sr * d.x + cr * d.y);
        float lado = 0.38 + 0.62 * abs(cos(angle * (r2 > 0.5 ? 1.0 : 2.0) + r1 * TAU));
        float tam = (0.24 + 0.08 * r2) * (1.0 + 0.06 * pulso);
        vec2 e = d / vec2(tam, tam * lado);
        float r = length(e);

        float borda = 0.05 + 0.10 * (1.0 - perto);    // as do fundo, desfocadas
        float corpo = 1.0 - smoothstep(1.0 - borda, 1.0 + borda, r);
        if (corpo <= 0.001) continue;
        // bicôncava: miolo afundado e mais escuro, anel cheio na borda
        float miolo = smoothstep(0.62, 0.05, r) * lado;
        float anel = smoothstep(0.45, 0.82, r) * (1.0 - smoothstep(0.86, 1.0, r));
        vec3 celula = mix(u_primary * 0.55, u_primary, 0.35 + 0.65 * anel);
        celula = mix(celula, u_primary * 0.35, miolo * 0.6);
        // brilho úmido de um lado
        float brilho = smoothstep(0.35, 0.0, length(e - vec2(-0.38, 0.42))) * (0.25 + 0.35 * perto);
        celula = mix(celula, u_accent * 0.4 + u_primary * 0.9, brilho);
        // longe = mais escuro e transparente
        celula *= 0.55 + 0.45 * perto + 0.15 * pulso;
        col = mix(col, celula, corpo * (0.55 + 0.45 * perto) * mask);
      }

      // vinheta do batimento: a tela inteira esquenta no pulso
      col = mix(col, u_primary, 0.10 * pulso * u_intensity * (1.0 - length(p) * 0.8));
      return col;
    }

    // -------------------------------------------------------------------------
    // CENAS 18–25: cores e luz de palco. As que seguem a batida usam u_beats (batidas por volta,
    // inteiro): uma batida = 1/u_beats da volta, então o loop fecha sem emenda.
    // -------------------------------------------------------------------------
    float batida(float phase) { return fract(phase * max(u_beats, 1.0)); }

    // 18 · Cor sólida: a cor Principal, parada, sem grão nem vinheta
    vec3 sceneCorSolida() { return u_primary; }

    // 19 · Pulso: a tela acende na Principal a cada batida e apaga até o Fundo
    vec3 scenePulso(vec2 p, float phase) {
      float b = batida(phase);
      float env = exp(-b * (7.0 / max(u_intensity, 0.2)));
      env = clamp(env + u_bass * 0.5, 0.0, 1.0);
      vec3 col = mix(u_bg, u_primary, env);
      // um respiro de Secundária no centro, bem leve
      col = mix(col, u_secondary, 0.12 * (1.0 - env) * (1.0 - smoothstep(0.0, 0.9, length(p))));
      return col;
    }

    // 20 · Degradê: Principal e Secundária girando devagar (uma volta inteira por loop)
    vec3 sceneDegrade(vec2 p, float phase) {
      float a = phase * TAU;
      vec2 dir = vec2(cos(a), sin(a));
      float onda = 0.08 * loopNoise(p * 1.2, phase, 0.4, 1.0) * u_intensity;
      float t = clamp(0.5 + dot(p, dir) * 0.75 / max(u_density, 0.2) + onda, 0.0, 1.0);
      t = smoothstep(0.0, 1.0, t);
      vec3 col = mix(u_primary, u_secondary, t);
      // um pouco do Fundo nas pontas pra não chapar
      col = mix(col, u_bg, 0.25 * smoothstep(0.35, 1.2, length(p)));
      return col;
    }

    // 21 · Strobo: clarão seco na Principal em cada batida, resto no Fundo
    vec3 sceneStrobo(float phase) {
      float b = batida(phase);
      float largura = 0.06 + 0.10 * clamp(u_intensity - 0.3, 0.0, 1.4) / 1.4;
      float on = step(b, largura);
      return mix(u_bg, u_primary, on);
    }

    // 22 · Feixes de luz: canhões vindos de baixo, varrendo na fumaça
    vec3 sceneFeixes(vec2 fragPx, vec2 p, float phase) {
      float a = phase * TAU;
      float aspect = u_res.x / u_res.y;
      // fumaça de fundo
      float fum = loopFbm(p * 1.4 + vec2(0.0, -0.6), phase, 0.5) * 0.5 + 0.5;
      vec3 col = mix(u_bg, u_secondary, 0.10 + 0.18 * fum);
      float total = 0.0;
      const int N = 5;
      for (int i = 0; i < N; i++) {
        float fi = float(i);
        float x0 = (fi / float(N - 1) - 0.5) * aspect * 0.85;
        vec2 origem = vec2(x0, -0.62);
        // cada canhão balança num número inteiro de vezes por volta
        float k = mod(fi, 2.0) + 1.0;
        float ang = 0.55 * sin(a * k + fi * 1.7) * (0.6 + 0.4 * u_intensity);
        vec2 d = p - origem;
        float rot = ang;
        vec2 r = vec2(cos(rot) * d.x - sin(rot) * d.y, sin(rot) * d.x + cos(rot) * d.y);
        if (r.y <= 0.0) continue;
        float abertura = 0.05 + 0.09 * u_density * 0.5;
        float cone = 1.0 - smoothstep(abertura * r.y * 0.4, abertura * r.y * 0.4 + 0.02 + r.y * abertura, abs(r.x));
        float queda = exp(-r.y * 0.9);
        total += cone * queda * (0.55 + 0.45 * fum);
      }
      total = clamp(total * (1.25 + 0.4 * u_bass), 0.0, 1.6);
      col = mix(col, u_primary, clamp(total, 0.0, 1.0));
      col += u_primary * max(total - 1.0, 0.0) * 0.5;
      // brilho nas bocas dos canhões
      float boca = smoothstep(0.08, 0.0, abs(p.y + 0.62)) * 0.25;
      col = mix(col, u_accent, boca * 0.3);
      float clear = logoClearMask(p);
      return mix(col, u_bg, clear * 0.6);
    }

    // 23 · Fumaça: névoa na Principal e na Secundária, subindo devagar
    vec3 sceneFumaca(vec2 p, float phase) {
      vec2 q = p * (1.3 * u_density);
      vec2 w = vec2(
        loopFbm(q + vec2(3.1, 0.0), phase, 0.55),
        loopFbm(q + vec2(-1.7, 4.4), phase, 0.55)
      );
      float f = loopFbm(q + w * 1.2 * u_intensity + vec2(0.0, -0.4), phase, 0.7) * 0.5 + 0.5;
      float f2 = loopFbm(q * 2.1 + w * 0.6 + vec2(8.0, 2.0), phase, 0.5) * 0.5 + 0.5;
      vec3 col = u_bg;
      col = mix(col, u_secondary, smoothstep(0.30, 0.80, f) * 0.85);
      col = mix(col, u_primary, smoothstep(0.40, 0.85, f * f2 * 1.6) * 0.85);
      // mais densa embaixo, como no chão do palco
      col = mix(u_bg, col, 0.45 + 0.55 * smoothstep(0.7, -0.5, p.y));
      float clear = logoClearMask(p);
      return mix(col, u_bg, clear * 0.7);
    }

    // 24 · Estática: chiado de TV com faixa rolando e cortes de glitch
    vec3 sceneEstatica(vec2 fragPx, vec2 p, float phase) {
      float passos = max(u_beats, 1.0) * 6.0;     // quadros de chiado por volta (inteiro)
      float q = floor(phase * passos);
      float cel = max(2.0, floor(3.0 / max(u_density, 0.2)));
      vec2 id = floor(fragPx / cel);
      // glitch: algumas linhas escorregam de lado em alguns quadros
      float linha = floor(fragPx.y / (cel * 12.0));
      float g = hash12(vec2(linha, q * 3.1));
      if (g > 0.93) id.x += floor((hash12(vec2(q, linha)) - 0.5) * 60.0);
      float n = hash12(id + vec2(q * 13.7, q * 7.3));
      // faixa clara rolando de baixo pra cima, uma vez por batida
      float faixa = fract(v_uv.y - batida(phase));
      float barra = smoothstep(0.0, 0.08, faixa) * (1.0 - smoothstep(0.08, 0.18, faixa));
      float v = n * (0.55 + 0.25 * u_intensity) + barra * 0.35;
      vec3 col = mix(u_bg, u_secondary, smoothstep(0.2, 0.7, v));
      col = mix(col, u_primary, smoothstep(0.72, 1.0, v));
      // linhas de varredura
      col *= 0.82 + 0.18 * sin(fragPx.y * 3.14159);
      float clear = logoClearMask(p);
      return mix(col, u_bg, clear * 0.75);
    }

    // 25 · Faixas: listras largas de cor atravessando, um número inteiro de listras por volta
    vec3 sceneFaixas(vec2 p, float phase) {
      float n = max(1.0, floor(3.0 * u_density + 0.5));    // listras na tela
      float inclina = 0.35 * u_intensity;
      float x = p.x + p.y * inclina;
      float s = x * n * 0.5 + phase * 2.0 * n;              // anda 2·n listras por volta
      float id = floor(s);
      float f = fract(s);
      float borda = 0.02 * n;
      float c = mod(id, 3.0);
      vec3 a = c < 0.5 ? u_primary : (c < 1.5 ? u_secondary : u_bg);
      vec3 b = c < 0.5 ? u_secondary : (c < 1.5 ? u_bg : u_primary);
      vec3 col = mix(a, b, smoothstep(1.0 - borda, 1.0, f));
      // a batida dá um brilho
      float env = exp(-batida(phase) * 8.0) * 0.15;
      col = mix(col, u_primary, env);
      float clear = logoClearMask(p);
      return mix(col, u_bg, clear * 0.5);
    }

    // -------------------------------------------------------------------------
    // CENAS 26–33: palco de rock. Tudo fecha a volta sem emenda: o que sobe usa duas camadas
    // que se cruzam (fbmSobe), o que pisca usa a batida (u_beats inteiro por volta).
    // -------------------------------------------------------------------------
    // Ruído subindo sem emenda: duas cópias deslocadas de uma volta, cruzando (com a força acertada)
    float fbmSobe(vec2 p, float phase, float vel) {
      float a = loopFbm(p + vec2(0.0, -vel * phase), phase, 0.45);
      float b = loopFbm(p + vec2(0.0, -vel * (phase - 1.0)), phase, 0.45);
      float w = phase;
      return (a * (1.0 - w) + b * w) / sqrt((1.0 - w) * (1.0 - w) + w * w);
    }
    vec3 quente() { return min(u_primary * 1.3 + vec3(0.2), vec3(1.0)); }

    // 26 · Chamas: fogo subindo do chão do palco
    vec3 sceneChamas(vec2 p, float phase) {
      float vel = 0.35 * max(u_beats, 4.0);
      vec2 q = vec2(p.x * 2.4, p.y * 1.7) * u_density;
      float n1 = fbmSobe(q, phase, vel);
      float n2 = fbmSobe(q * 2.1 + vec2(7.3, 2.9), phase, vel * 1.6);
      float h = p.y + 0.5;
      // línguas: a altura muda de lado a lado e respira com o ruído
      float linguas = 0.5 + 0.5 * loopNoise(vec2(p.x * 3.5 * u_density, 0.0), phase, 0.9, 2.0);
      float altura = (0.25 + 0.35 * linguas) * u_intensity + 0.12 * u_bass + 0.05 * exp(-batida(phase) * 5.0);
      float f = clamp(1.0 - h / max(altura, 0.05) + n1 * 0.85 + n2 * 0.4, 0.0, 1.2);
      vec3 col = u_bg;
      col = mix(col, u_secondary * 0.8, smoothstep(0.02, 0.25, f));
      col = mix(col, u_primary, smoothstep(0.25, 0.6, f));
      col = mix(col, quente(), smoothstep(0.7, 1.1, f));
      col += u_primary * 0.15 * smoothstep(0.25, 0.0, h);   // brasa no chão
      return mix(col, u_bg, logoClearMask(p) * 0.5);
    }

    // 27 · Faíscas: brasas subindo, como depois de um pirotécnico
    vec3 sceneFaiscas(vec2 p, float phase) {
      float a = phase * TAU;
      vec3 col = mix(u_bg, u_secondary, 0.18 * smoothstep(0.2, -0.6, p.y));
      float total = 0.0;
      for (int layer = 0; layer < 3; layer++) {
        float fl = float(layer);
        float escala = (9.0 - fl * 2.5) * u_density;
        float linhas = 8.0 * (1.0 + fl);                 // casas que sobem por volta (inteiro)
        vec2 uv = p * escala + vec2(fl * 3.7, 0.0);
        uv.y -= phase * linhas;
        vec2 id = floor(uv);
        id.y = mod(id.y, linhas);                         // repete a cada volta: sem emenda
        vec2 gv = fract(uv) - 0.5;
        float r1 = hash12(id + vec2(fl * 13.1, 0.7));
        if (r1 < 0.55) continue;
        float r2 = hash12(id + vec2(4.7, fl * 7.9));
        float r3 = hash12(id + vec2(fl * 2.1, 9.3));
        vec2 c = (vec2(r2, r3) - 0.5) * 0.5;
        c.x += 0.15 * sin(a * (1.0 + floor(r2 * 3.0)) + r1 * TAU);
        float d = length((gv - c) * vec2(1.0, 0.5));       // esticada: rastro
        float tam = 0.05 + 0.035 * fl;
        float pisca = 0.6 + 0.4 * sin(a * (2.0 + floor(r3 * 4.0)) + r2 * TAU);
        total += exp(-d * d / (tam * tam)) * pisca * (0.9 + 0.4 * fl);
      }
      total *= smoothstep(0.62, -0.1, p.y) * (0.8 + 0.4 * u_intensity) * (1.0 + 0.5 * u_bass);
      col = mix(col, u_secondary, clamp(total * 0.6, 0.0, 1.0));
      col = mix(col, u_primary, clamp(total - 0.35, 0.0, 1.0));
      col += quente() * max(total - 1.0, 0.0) * 0.4;
      return col;
    }

    // 28 · Tempestade: nuvens pesadas e raio caindo em algumas batidas
    vec3 sceneTempestade(vec2 p, float phase) {
      float nb = max(u_beats, 1.0);
      float idx = floor(phase * nb);
      float b = fract(phase * nb);
      float temRaio = (idx < 0.5 || hash12(vec2(idx, 7.7)) > 0.55) ? 1.0 : 0.0;
      float env = temRaio * (exp(-b * 10.0) + 0.7 * exp(-abs(b - 0.14) * 45.0)) * (0.7 + 0.5 * u_intensity);
      float n = loopFbm(p * vec2(1.4, 2.2) * u_density + vec2(0.0, 1.3), phase, 0.55) * 0.5 + 0.5;
      float ceu = smoothstep(0.3, 0.9, n) * smoothstep(-0.5, 0.4, p.y);
      vec3 col = mix(u_bg, u_secondary * 0.6, ceu * 0.7);
      // o raio: zigue-zague de cima até um ponto sorteado
      float seed = hash12(vec2(idx, 9.4)) * 50.0;
      float x0 = (hash12(vec2(idx, 3.1)) - 0.5) * 1.2;
      float y = p.y;
      float xb = x0 + 0.10 * snoise(vec4(y * 3.0, seed, 0.0, 0.0)) + 0.035 * snoise(vec4(y * 11.0, seed + 3.0, 0.0, 0.0));
      float fim = -0.5 + 0.4 * hash12(vec2(idx, 5.5));
      float dentro = smoothstep(fim - 0.02, fim + 0.05, y);
      float dx = abs(p.x - xb);
      float lado = hash12(vec2(idx, 1.3)) > 0.5 ? 0.6 : -0.6;
      float xg = xb + (0.1 - y) * lado + 0.03 * snoise(vec4(y * 9.0, seed + 7.0, 0.0, 0.0));
      float galho = exp(-abs(p.x - xg) * 300.0) * step(y, 0.1) * smoothstep(-0.25, -0.1, y);
      float raio = (exp(-dx * 260.0) + exp(-dx * 18.0) * 0.45 + galho * 0.7) * dentro * env;
      col = mix(col, u_secondary, clamp(env * 0.35 * (0.4 + ceu), 0.0, 1.0));
      col = mix(col, u_primary, clamp(env * ceu * 0.45, 0.0, 1.0));
      col += quente() * raio;
      return col;
    }

    // 29 · Contraluz: luz forte atrás da banda (vira silhueta), com raios e poeira
    vec3 sceneContraluz(vec2 p, float phase) {
      float a = phase * TAU;
      vec2 d = p - vec2(0.0, -0.42);
      float r = length(d * vec2(0.85, 1.25));
      float ang = atan(d.x, d.y);
      float respira = 1.0 + 0.18 * exp(-batida(phase) * 4.0) * u_intensity + 0.2 * u_bass;
      float n = loopNoise(vec2(ang * 2.0, 0.0), phase, 0.6, 1.0);
      float raios = pow(0.5 + 0.5 * sin(ang * floor(14.0 * u_density) + a + n * 2.0), 6.0);
      float glow = exp(-r * 3.2) * respira;
      float nucleo = exp(-r * 12.0) * respira;
      vec3 col = u_bg;
      col = mix(col, u_secondary, clamp(glow * 0.9 + raios * glow * 0.75, 0.0, 1.0));
      col = mix(col, u_primary, clamp(nucleo + raios * glow * 0.8, 0.0, 1.0));
      col += quente() * nucleo * 0.6;
      float poeira = loopNoise(p * 9.0, phase, 0.8, 2.0);
      col += u_primary * smoothstep(0.55, 0.9, poeira) * glow * 0.25;
      return col;
    }

    // 30 · Blinder: parede de lâmpadas que estouram na batida, num padrão diferente a cada uma
    vec3 sceneBlinder(vec2 p, float phase) {
      float nb = max(u_beats, 1.0);
      float idx = floor(phase * nb);
      float b = fract(phase * nb);
      float env = exp(-b * (5.0 / max(u_intensity, 0.2)));
      float aspect = u_res.x / u_res.y;
      float linhas = max(2.0, floor(3.0 * u_density + 0.5));
      float cel = 1.0 / linhas;
      float colunas = floor(aspect / cel);
      vec2 uv = (p + vec2(aspect * 0.5, 0.5)) / cel;
      uv.x -= (aspect / cel - colunas) * 0.5;
      vec2 id = floor(uv);
      vec2 gv = fract(uv) - 0.5;
      float existe = (id.x < 0.0 || id.x >= colunas) ? 0.0 : 1.0;
      float padrao = mod(idx, 4.0);
      float on = 1.0;
      if (padrao > 0.5 && padrao < 1.5) on = mod(id.x + id.y, 2.0);
      else if (padrao > 1.5 && padrao < 2.5) on = mod(id.x + idx, 3.0) < 0.5 ? 1.0 : 0.0;
      else if (padrao > 2.5) on = 1.0 - mod(id.x + id.y, 2.0);
      float acesa = on * env * existe;
      float d = length(gv);
      float lente = smoothstep(0.34, 0.30, d) * existe;
      float aro = (smoothstep(0.42, 0.38, d) * existe) - lente;
      vec3 col = u_bg;
      col = mix(col, u_secondary * 0.35, aro);
      col = mix(col, mix(u_secondary * 0.22, u_primary, acesa), lente);
      col += quente() * exp(-d * d * 40.0) * acesa;
      col += u_primary * exp(-d * 3.5) * acesa * 0.45;
      return col;
    }

    // 31 · Lasers: dois leques saindo dos cantos de baixo, varrendo e se cruzando
    vec3 sceneLasers(vec2 p, float phase) {
      float a = phase * TAU;
      float aspect = u_res.x / u_res.y;
      float haze = loopFbm(p * 2.0, phase, 0.5) * 0.5 + 0.5;
      vec3 col = mix(u_bg, u_secondary, 0.08 * haze);
      float env = 0.65 + 0.35 * exp(-batida(phase) * 6.0);
      float n = max(2.0, floor(7.0 * u_density));
      float total = 0.0;
      for (int s = 0; s < 2; s++) {
        float fs = float(s);
        float lado = fs * 2.0 - 1.0;
        vec2 d = p - vec2(lado * aspect * 0.42, -0.5);
        float ang = atan(d.x, d.y);
        float centro = -lado * 0.35 + 0.45 * sin(a * (1.0 + fs) + fs * 1.3);
        float abre = 0.9 + 0.5 * sin(a * 2.0 + fs);
        float x = (ang - centro) / abre;
        float fino = abs(fract(x * n + 0.5) - 0.5) * abre / n;
        float dist = fino * length(d);
        total += (exp(-dist * 500.0) + 0.35 * exp(-dist * 60.0)) * step(abs(x), 0.5);
      }
      total *= env * (0.8 + 0.4 * u_intensity);
      col = mix(col, u_primary, clamp(total * (0.4 + 0.6 * haze), 0.0, 1.0));
      col += quente() * max(total - 1.0, 0.0) * 0.5;
      return col;
    }

    // 32 · Paredão: parede de caixas de guitarra, os cones socando na batida
    vec3 sceneParedao(vec2 fragPx, vec2 p, float phase) {
      float soco = exp(-batida(phase) * 7.0) * (0.6 + 0.4 * u_intensity) + u_bass * 0.6;
      float aspect = u_res.x / u_res.y;
      float linhas = max(1.0, floor(2.0 * u_density + 0.5));
      float cab = 1.0 / linhas;
      float colunas = floor(aspect / cab);
      vec2 uv = (p + vec2(aspect * 0.5, 0.5)) / cab;
      uv.x -= (aspect / cab - colunas) * 0.5;
      vec2 id = floor(uv);
      vec2 gv = fract(uv);
      if (id.x < 0.0 || id.x >= colunas) return u_bg * 0.6;
      float borda = 0.05;
      float dentro = step(borda, gv.x) * step(gv.x, 1.0 - borda) * step(borda, gv.y) * step(gv.y, 1.0 - borda);
      float trama = 0.5 + 0.5 * sin(fragPx.x * 1.6) * sin(fragPx.y * 1.6);
      vec3 caixa = mix(u_bg, u_secondary, 0.10);
      vec3 tela = mix(u_bg, u_secondary, 0.16 + 0.08 * trama);
      vec3 col = mix(caixa, tela, dentro);
      vec2 cv = fract((gv - borda) / (1.0 - 2.0 * borda) * 2.0) - 0.5;   // 4 cones por caixa
      float r = length(cv);
      float raio = 0.40 * (1.0 + 0.05 * soco);
      float cone = smoothstep(raio, raio - 0.02, r) * dentro;
      float aneis = 0.5 + 0.5 * cos((r / raio) * 18.0 - soco * 3.0);
      vec3 c = mix(u_bg * 0.8, u_secondary * 0.8, aneis * 0.45 + (1.0 - r / raio) * 0.35);
      c = mix(c, u_primary * 0.7, smoothstep(raio - 0.05, raio - 0.02, r) * 0.6);   // aro do cone
      c = mix(c, u_primary * (0.5 + 0.6 * soco), smoothstep(0.13, 0.11, r));
      c += u_primary * 0.25 * soco * (1.0 - r / raio);
      return mix(col, c, cone);
    }

    // 33 · Filme velho: projeção tremida, riscos, poeira e borda queimada (pra balada)
    vec3 sceneFilmeVelho(vec2 fragPx, vec2 p, float phase) {
      float quadros = max(u_beats, 1.0) * 6.0;
      float q = floor(phase * quadros);
      float aspect = u_res.x / u_res.y;
      vec2 pp = p + (vec2(hash12(vec2(q, 1.0)), hash12(vec2(q, 2.0))) - 0.5) * 0.006;
      float img = loopFbm(pp * 1.2 * u_density, phase, 0.35) * 0.5 + 0.5;
      vec3 col = mix(u_bg, u_secondary, smoothstep(0.25, 0.85, img));
      col = mix(col, u_primary, smoothstep(0.6, 0.95, img) * 0.6);
      col *= 0.88 + 0.12 * hash12(vec2(q, 3.0));
      float vaza = loopNoise(vec2(p.x * 0.8 - 1.0, p.y * 0.5), phase, 0.7, 1.0);
      col = mix(col, quente(), smoothstep(0.35, 0.9, vaza) * smoothstep(-0.2, 0.9, abs(p.x)) * 0.45 * u_intensity);
      float qs = floor(q / 3.0);
      for (int i = 0; i < 3; i++) {
        float fi = float(i);
        if (hash12(vec2(qs, 10.0 + fi)) < 0.4) continue;
        float x = (hash12(vec2(qs, 4.0 + fi)) - 0.5) * aspect;
        float d = abs(p.x - x - 0.002 * sin(p.y * 30.0 + fi));
        col = mix(col, quente(), exp(-d * 1500.0) * 0.6);
      }
      col = mix(col, u_bg * 0.3, step(0.9985, hash12(floor(fragPx / 3.0) + q * 17.0)));
      col *= 1.0 - smoothstep(0.45, 0.85, length(p * vec2(0.8, 1.1))) * 0.7;
      col += (hash12(fragPx + q * 31.0) - 0.5) * 0.08 * u_intensity;
      return col;
    }

    void main() {
      vec2 rawPx = gl_FragCoord.xy;
      vec2 fragPx = applySymmetryPx(rawPx);
      float minDim = min(u_res.x, u_res.y);
      vec2 p = (fragPx - 0.5 * u_res) / minDim;

      vec3 col = u_bg;
      if      (u_scene == 0)  col = sceneHalftoneLed(fragPx, p, u_phase);
      else if (u_scene == 1)  col = sceneBayerDither(fragPx, p, u_phase);
      else if (u_scene == 2)  col = sceneTunelInfinito(fragPx, p, u_phase);
      else if (u_scene == 3)  col = sceneMuralBg(fragPx, p, u_phase);
      else if (u_scene == 4)  col = sceneTopografia(fragPx, p, u_phase);
      else if (u_scene == 5)  col = sceneScanwave(fragPx, p, u_phase);
      else if (u_scene == 6)  col = sceneGradePerspectiva(fragPx, p, u_phase);
      else if (u_scene == 7)  col = sceneVorticeRadial(fragPx, p, u_phase);
      else if (u_scene == 8)  col = sceneChuvaLed(fragPx, p, u_phase);
      else if (u_scene == 9)  col = sceneColunasBrutalistas(fragPx, p, u_phase);
      else if (u_scene == 10) col = sceneOndaLiquida(fragPx, p, u_phase);
      else if (u_scene == 11) col = sceneMoire(fragPx, p, u_phase);
      else if (u_scene == 12) col = sceneCamaraCubica(fragPx, p, u_phase);
      else if (u_scene == 13) col = sceneEspectroSolido(fragPx, p, u_phase);
      else if (u_scene == 14) col = sceneCampoEstelar(fragPx, p, u_phase);
      else if (u_scene == 15) col = sceneXadrezCinetico(fragPx, p, u_phase);
      else if (u_scene == 16) col = sceneCarregando(fragPx, p, u_phase);
      else if (u_scene == 17) col = sceneSangue(fragPx, p, u_phase);
      else if (u_scene == 18) col = sceneCorSolida();
      else if (u_scene == 19) col = scenePulso(p, u_phase);
      else if (u_scene == 20) col = sceneDegrade(p, u_phase);
      else if (u_scene == 21) col = sceneStrobo(u_phase);
      else if (u_scene == 22) col = sceneFeixes(fragPx, p, u_phase);
      else if (u_scene == 23) col = sceneFumaca(p, u_phase);
      else if (u_scene == 24) col = sceneEstatica(fragPx, p, u_phase);
      else if (u_scene == 25) col = sceneFaixas(p, u_phase);
      else if (u_scene == 26) col = sceneChamas(p, u_phase);
      else if (u_scene == 27) col = sceneFaiscas(p, u_phase);
      else if (u_scene == 28) col = sceneTempestade(p, u_phase);
      else if (u_scene == 29) col = sceneContraluz(p, u_phase);
      else if (u_scene == 30) col = sceneBlinder(p, u_phase);
      else if (u_scene == 31) col = sceneLasers(p, u_phase);
      else if (u_scene == 32) col = sceneParedao(fragPx, p, u_phase);
      else                    col = sceneFilmeVelho(fragPx, p, u_phase);

      // Cor sólida é só a cor: sem vinheta, grão nem strobo
      if (u_scene == 18) { gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0); return; }

      // Configurable concert framing vignette
      if (u_vignette > 0.001) {
        vec2 vigUv = v_uv * 2.0 - 1.0;
        float vig = 1.0 - dot(vigUv * vec2(0.45, 0.58), vigUv * vec2(0.45, 0.58));
        col = mix(u_accent, col, clamp(1.0 - u_vignette * 0.28 + vig * u_vignette * 0.28, 0.0, 1.0));
      }

      // Seamless 24fps analog film grain (quantized to integer steps per loop)
      if (u_grain > 0.001) {
        float gStep = floor(u_phase * max(u_grainSteps, 1.0));
        float n = hash12(floor(rawPx * 0.75) + vec2(gStep * 17.31, gStep * 31.17)) - 0.5;
        col += vec3(n * 0.13 * u_grain);
      }

      // Momentary live strobe invert accent (hold S)
      if (u_strobe > 0.001) {
        col = mix(col, vec3(1.0) - col, u_strobe * 0.85);
      }

      gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
    }
  `
};
