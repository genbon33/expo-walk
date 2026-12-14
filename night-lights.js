import * as T from './three.module.min.js';

// Ultra-lightweight 2-draw-call night illumination layer for ExpoWalk (lightweight edition):
//   Draw Call 1: 2,472 exact Blender-extracted real streetlamp heads, Sumitomo soffit downlights,
//                pavilion lanterns, cyan tech displays & Grand Ring 2km perimeter amber uplight nodes.
//   Draw Call 2: 28 curated Expo pavilion & plaza atmospheric night glow halos (visible from ground & roof).
// Zero extra point lights, zero per-frame CPU loops, automatically hidden during daytime (0.0 ms day cost!).

// Curated whole-venue Expo 2025 night atmosphere halos [E, N, Up, radiusM, r, g, b, strength]
const PAVILION_HALOS = [
  // East Gate & East Pavilions
  [548,  140, 10.5, 42, 1.00, 0.80, 0.48, 0.42], // East Gate Canopy
  [498,   85,  6.5, 28, 1.00, 0.84, 0.56, 0.44], // East Gate Info Center
  [417,   36,  7.5, 36, 1.00, 0.68, 0.30, 0.48], // Sumitomo Pavilion Warm Cedar Glow
  [368,   26,  9.5, 34, 0.24, 0.88, 0.82, 0.42], // Denryoku-kan Egg Emerald-Cyan Glow
  [406,  166, 10.0, 34, 0.38, 0.78, 1.00, 0.38], // NTT Pavilion Futuristic Aqua
  [345,  195, 12.0, 38, 0.92, 0.88, 0.72, 0.38], // Osaka Healthcare
  [392,  -84, 10.5, 38, 1.00, 0.70, 0.34, 0.42], // Japan Pavilion Cedar Ring
  [525,    6,  9.0, 30, 0.56, 0.76, 1.00, 0.34], // Mitsubishi Future Pavilion
  [500,  -18,  8.5, 28, 0.46, 0.88, 0.76, 0.32], // Nomo no Kuni
  [384, -176, 12.0, 36, 1.00, 0.74, 0.40, 0.36], // Shine Hat
  // East Inner Ring & Hero Overseas Pavilions
  [216,   14, 11.5, 34, 1.00, 0.80, 0.46, 0.46], // France Pavilion Champagne Veil
  [180,   30, 11.0, 34, 0.36, 0.66, 1.00, 0.46], // USA Pavilion LED Media Walls
  [146,   36,  9.5, 28, 1.00, 0.68, 0.32, 0.38], // Philippines Woven Lantern
  [220,  125, 10.5, 30, 1.00, 0.72, 0.36, 0.36], // Malaysia Pavilion
  [160,  208, 11.0, 34, 1.00, 0.78, 0.44, 0.36], // Germany / Korea Plaza
  [ 68,  -20, 11.0, 36, 1.00, 0.56, 0.28, 0.38], // China Pavilion Bamboo Scroll
  [255,  -70, 10.0, 30, 1.00, 0.74, 0.38, 0.34], // Qatar / UAE
  // Center, Signature & Water Plaza
  [ 24,  100, 10.0, 38, 0.52, 0.86, 0.68, 0.28], // Forest of Tranquility Glow
  [-17, -151,  9.0, 32, 0.34, 0.54, 1.00, 0.44], // null2 Digital Indigo
  [-84, -245, 14.0, 56, 0.24, 0.78, 1.00, 0.38], // Water Plaza Show Basin Aura
  [-70,  235, 11.5, 38, 1.00, 0.76, 0.42, 0.38], // Saudi Arabia / Spain
  // West Ring & West Gate
  [-260,  60, 11.0, 36, 1.00, 0.74, 0.40, 0.38], // Italy Pavilion
  [-286,   4, 11.0, 32, 1.00, 0.46, 0.44, 0.36], // Singapore Red Sphere
  [-278, -36, 10.5, 32, 0.96, 0.84, 0.54, 0.36], // Netherlands Sphere
  [-174, -98, 10.5, 34, 0.48, 0.76, 1.00, 0.34], // UK / Poland
  [-560, 224, 11.0, 44, 1.00, 0.80, 0.48, 0.42], // West Gate Plaza
  [-678, 590, 12.0, 46, 0.38, 0.78, 1.00, 0.38], // Future City
  [-756, 422, 12.0, 42, 1.00, 0.66, 0.36, 0.36], // Matsuri Arena
];

export function createNightLights(scene, touch) {
  const root = new T.Group();
  root.name = '軽量版_全会場夜景ライトアップ';
  root.visible = false;
  scene.add(root);

  const uniforms = {
    uLampMix: {value: 0},
    uTime: {value: 0},
    uHeightScale: {value: 600},
    uOutputLinear: {value: 1},
  };

  // --- Draw Call 1: Exact real streetlamps, Sumitomo soffit downlights & Grand Ring nodes ---
  const lampMat = new T.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: T.AdditiveBlending,
    toneMapped: false,
    vertexShader: `
      attribute vec3 aColor;
      attribute float aSize;
      attribute float aPhase;
      uniform float uLampMix, uTime, uHeightScale;
      varying vec3 vColor;
      varying float vAlpha;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        float dist = max(1.2, -mv.z);
        gl_Position = projectionMatrix * mv;
        // Perspective size: crisp LED core up close, sparkling festival glow at medium/far range
        float basePx = (aSize * uHeightScale) / dist;
        // Gentle boost at distance so the 2km Grand Ring & skyline sparkle cleanly
        float farBoost = 1.0 + smoothstep(55.0, 260.0, dist) * 0.45;
        gl_PointSize = clamp(basePx * farBoost, 1.8, ${touch ? '44.0' : '58.0'});
        float shimmer = 0.94 + 0.06 * sin(uTime * 2.1 + aPhase);
        float distFade = 1.0 - smoothstep(420.0, 920.0, dist);
        vColor = aColor * shimmer;
        vAlpha = uLampMix * distFade;
      }
    `,
    fragmentShader: `
      uniform float uOutputLinear;
      varying vec3 vColor;
      varying float vAlpha;
      void main() {
        vec2 uv = gl_PointCoord * 2.0 - 1.0;
        float r2 = dot(uv, uv);
        if (r2 > 1.0 || vAlpha < 0.005) discard;
        // Hot crisp LED core + silky zero-edge atmospheric bloom halo
        float core = exp(-r2 * 28.0) * 1.35;
        float mid = exp(-r2 * 7.2) * 0.36;
        float outer = exp(-r2 * 2.6) * 0.11 * smoothstep(1.0, 0.24, r2);
        vec3 col = vColor * (core + mid + outer) * vAlpha;
        if (uOutputLinear < 0.5) {
          col = col / (vec3(1.0) + col * 0.65);
          col = pow(clamp(col, 0.0, 1.0), vec3(1.0 / 2.2));
        }
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });

  let lampPoints = null;

  // --- Draw Call 2: Soft Expo Pavilion Atmospheric Halos (world-space additive billboard sprites) ---
  const haloPositions = new Float32Array(PAVILION_HALOS.length * 3);
  const haloColors = new Float32Array(PAVILION_HALOS.length * 3);
  const haloSizes = new Float32Array(PAVILION_HALOS.length);
  const haloStrengths = new Float32Array(PAVILION_HALOS.length);
  PAVILION_HALOS.forEach((h, i) => {
    haloPositions[i * 3] = h[0];
    haloPositions[i * 3 + 1] = h[2];
    haloPositions[i * 3 + 2] = -h[1];
    haloColors[i * 3] = h[4];
    haloColors[i * 3 + 1] = h[5];
    haloColors[i * 3 + 2] = h[6];
    haloSizes[i] = h[3];
    haloStrengths[i] = h[7];
  });
  const haloGeo = new T.BufferGeometry();
  haloGeo.setAttribute('position', new T.BufferAttribute(haloPositions, 3));
  haloGeo.setAttribute('aColor', new T.BufferAttribute(haloColors, 3));
  haloGeo.setAttribute('aSize', new T.BufferAttribute(haloSizes, 1));
  haloGeo.setAttribute('aStrength', new T.BufferAttribute(haloStrengths, 1));

  const haloMat = new T.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: T.AdditiveBlending,
    toneMapped: false,
    vertexShader: `
      attribute vec3 aColor;
      attribute float aSize;
      attribute float aStrength;
      uniform float uLampMix, uTime, uHeightScale;
      varying vec3 vColor;
      varying float vAlpha;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        float dist = max(1.0, -mv.z);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = clamp((aSize * 1.45 * uHeightScale) / dist, 10.0, ${touch ? '180.0' : '240.0'});
        // Smoothly soften when standing directly inside a halo so close-ups stay crisp
        float nearFade = smoothstep(14.0, 52.0, dist);
        float farFade = 1.0 - smoothstep(650.0, 1250.0, dist);
        float breathe = 0.93 + 0.07 * sin(uTime * 0.9 + position.x * 0.05);
        vColor = aColor * breathe;
        vAlpha = uLampMix * aStrength * nearFade * farFade;
      }
    `,
    fragmentShader: `
      uniform float uOutputLinear;
      varying vec3 vColor;
      varying float vAlpha;
      void main() {
        vec2 uv = gl_PointCoord * 2.0 - 1.0;
        float r2 = dot(uv, uv);
        if (r2 > 1.0 || vAlpha < 0.004) discard;
        // Pure seamless Gaussian glow with guaranteed zero-edge outer fade
        float g = exp(-r2 * 4.2) * smoothstep(1.0, 0.22, r2);
        vec3 col = vColor * g * vAlpha;
        if (uOutputLinear < 0.5) {
          col = pow(clamp(col, 0.0, 1.0), vec3(1.0 / 2.2));
        }
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });

  const haloPoints = new T.Points(haloGeo, haloMat);
  haloPoints.frustumCulled = false;
  haloPoints.renderOrder = 14;
  root.add(haloPoints);

  // Non-blocking async fetch of exact Blender-extracted lamp coordinates (56 KB)
  fetch('./night-lamps.json?v=night-show-14', {cache: 'no-cache'})
    .then((r) => (r.ok ? r.json() : null))
    .then((data) => {
      if (!data || !Array.isArray(data.lamps) || !data.lamps.length) return;
      const list = data.lamps;
      const n = list.length;
      const pos = new Float32Array(n * 3);
      const col = new Float32Array(n * 3);
      const sz = new Float32Array(n);
      const phase = new Float32Array(n);

      // Kind palettes: 0=streetlamp, 1=Sumitomo downlight, 2=pavilion lantern, 3=cyan display, 4=Grand Ring node
      const pal = [
        [1.48, 1.24, 0.84, 1.18], // 0: crisp warm-white streetlamp LED head + aura
        [1.52, 1.02, 0.48, 0.78], // 1: cozy tungsten recessed soffit downlight
        [1.38, 0.88, 0.38, 1.28], // 2: festive warm pavilion lantern
        [0.40, 1.18, 1.72, 1.32], // 3: futuristic Expo cyan-blue accent
        [1.34, 0.78, 0.30, 2.45], // 4: Grand Ring 2km perimeter warm architectural node
      ];

      for (let i = 0; i < n; i++) {
        const [e, north, u, kind] = list[i];
        pos[i * 3] = e;
        pos[i * 3 + 1] = u;
        pos[i * 3 + 2] = -north;
        const p = pal[kind] || pal[0];
        col[i * 3] = p[0];
        col[i * 3 + 1] = p[1];
        col[i * 3 + 2] = p[2];
        sz[i] = p[3];
        phase[i] = (e * 0.17 + north * 0.23) % 6.28318;
      }

      const geo = new T.BufferGeometry();
      geo.setAttribute('position', new T.BufferAttribute(pos, 3));
      geo.setAttribute('aColor', new T.BufferAttribute(col, 3));
      geo.setAttribute('aSize', new T.BufferAttribute(sz, 1));
      geo.setAttribute('aPhase', new T.BufferAttribute(phase, 1));

      lampPoints = new T.Points(geo, lampMat);
      lampPoints.frustumCulled = false;
      lampPoints.renderOrder = 15;
      root.add(lampPoints);
    })
    .catch(() => {});

  const tmpSize = new T.Vector2();

  function update(time, atm, renderer, useLinear) {
    // Smooth warm turn-on starting at late sunset, vibrant by twilight & full at night
    const raw = Math.min(1, atm.nightMix * 1.15 + atm.twilightMix * 0.35);
    const ease = raw * raw * (3 - 2 * raw);
    root.visible = ease > 0.01;
    if (!root.visible) return;
    renderer.getDrawingBufferSize(tmpSize);
    uniforms.uLampMix.value = ease;
    uniforms.uTime.value = time;
    uniforms.uHeightScale.value = Math.max(240, tmpSize.y * 0.56);
    uniforms.uOutputLinear.value = useLinear ? 1.0 : 0.0;
  }

  return {root, update};
}
