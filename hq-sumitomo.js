import * as T from './three.module.min.js';
import {createAtmosphere} from './atmosphere.js';
import {realisticSky} from './sky-real.js';
import {createPostBloom} from './post-bloom.js';
import {loadGLB, loadTextureWebP} from './glb-loader.js';

const params = new URLSearchParams(location.search);
if (params.get('clean') === '1') document.body.classList.add('clean');

const touch = matchMedia('(pointer:coarse)').matches || navigator.maxTouchPoints > 0;
if (touch) document.body.classList.add('touch');

const canvas = document.getElementById('c');
const ldEl = document.getElementById('loading');
const ldMsg = document.getElementById('ld-msg');
const ldFill = document.getElementById('ld-fill');
const toastEl = document.getElementById('toast');
const statsLine = document.getElementById('stats-line');
const btnMode = document.getElementById('btn-mode');

let toastTimer = null;
function showToast(text) {
  toastEl.textContent = text;
  toastEl.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2600);
}

// Renderer: full WebGL2 PBR + crisp PCFSoft shadows + HDR AgX pipeline
const renderer = new T.WebGLRenderer({
  canvas,
  antialias: !touch,
  powerPreference: 'high-performance',
});
renderer.outputColorSpace = T.SRGBColorSpace;
renderer.toneMapping = T.AgXToneMapping;
renderer.toneMappingExposure = Math.pow(2, 0.25);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = T.PCFSoftShadowMap;
renderer.shadowMap.autoUpdate = true;

const maxAniso = Math.min(touch ? 4 : 8, renderer.capabilities.getMaxAnisotropy());
const postBloom = createPostBloom(renderer, touch);

const scene = new T.Scene();
const camera = new T.PerspectiveCamera(42, innerWidth / innerHeight, 0.12, 1600);
camera.rotation.order = 'YXZ';

const atmCtrl = createAtmosphere();
const atm = atmCtrl.state;
const sky = realisticSky(T, scene);

// Dynamic HDR Sky PMREM IBL generator (zero feedback loop, updates on time-of-day shifts)
const pmrem = new T.PMREMGenerator(renderer);
pmrem.compileEquirectangularShader();
const envScene = new T.Scene();
const envSky = realisticSky(T, envScene);
// Warm ground bounce hemisphere inside envScene so upward-facing glass/metal reflects warm timber/plaza below horizon
const envGroundMat = new T.MeshBasicMaterial({color: 0x3b342c, side: T.BackSide});
const envGround = new T.Mesh(new T.SphereGeometry(200, 16, 8, 0, Math.PI * 2, Math.PI * 0.5, Math.PI * 0.5), envGroundMat);
envScene.add(envGround);

let currentEnvRT = null;
let lastEnvClock = -99;
let envCooldown = 0;

function updateEnvironmentIBL(force = false) {
  if (!hqMode) {
    scene.environment = null;
    return;
  }
  if (!force && (Math.abs(atm.clock - lastEnvClock) < 0.04 || envCooldown > 0)) return;
  envSky.applyAtmosphere(atm, elapsedTime, null, true);
  // Modulate ground bounce brightness with time of day
  const gMul = Math.max(0.06, 1.0 - atm.nightMix * 0.90);
  envGroundMat.color.setRGB(0.24 * gMul, 0.20 * gMul, 0.16 * gMul);
  const nextRT = pmrem.fromScene(envScene, 0.03);
  if (currentEnvRT) currentEnvRT.dispose();
  currentEnvRT = nextRT;
  scene.environment = currentEnvRT.texture;
  lastEnvClock = atm.clock;
  envCooldown = 0.14;
}

// High-resolution dynamic Sun Shadow Light tightly fitted to Sumitomo Pavilion & Forecourt (~2.1cm texels on desktop!)
const dirLight = new T.DirectionalLight(0xfff1e2, 2.25);
dirLight.castShadow = true;
const shadowRes = touch ? 2048 : 4096;
dirLight.shadow.mapSize.set(shadowRes, shadowRes);
dirLight.shadow.camera.near = 5;
dirLight.shadow.camera.far = 180;
const shadowHalf = 46;
dirLight.shadow.camera.left = -shadowHalf;
dirLight.shadow.camera.right = shadowHalf;
dirLight.shadow.camera.top = shadowHalf;
dirLight.shadow.camera.bottom = -shadowHalf;
dirLight.shadow.bias = touch ? -0.00065 : -0.00035;
dirLight.shadow.normalBias = touch ? 0.048 : 0.032;
dirLight.shadow.radius = touch ? 1.5 : 2.0;
const shadowTarget = new T.Object3D();
shadowTarget.position.set(-2, 3, -14);
scene.add(shadowTarget);
dirLight.target = shadowTarget;
scene.add(dirLight);

// Soft fill hemisphere light (subtle in HQ daytime because Cycles GI lightMap handles sky+bounce, scales up at night & in Simple mode)
const hemiLight = new T.HemisphereLight(0xdceaff, 0x736350, 0.12);
scene.add(hemiLight);

// Architectural night lighting under the sweeping hinoki eaves & inside UNKNOWN FOREST SHOP
const nightLights = [];
const nightLightSpecs = [
  {pos: [-16.2, 4.0, -1.6], color: 0xffc67c, baseInt: 20, dist: 18},
  {pos: [-10.0, 3.5, -2.4], color: 0xffc275, baseInt: 18, dist: 18},
  {pos: [-3.5, 3.0, -3.2], color: 0xffbe6e, baseInt: 15, dist: 16},
  {pos: [7.0, 3.1, -3.4], color: 0xffbe6e, baseInt: 15, dist: 16},
  {pos: [-23.8, 3.6, -4.5], color: 0xffc882, baseInt: 14, dist: 20}, // Warm wash for east entrance return
  {pos: [-19.0, 2.5, -34.5], color: 0xffb866, baseInt: 26, dist: 16}, // UNKNOWN FOREST SHOP warm interior
  {pos: [-19.5, 3.5, -17.0], color: 0xffc275, baseInt: 16, dist: 18}, // East passage soffit
];
for (const sp of nightLightSpecs) {
  const pl = new T.PointLight(sp.color, 0, sp.dist, 1.8);
  pl.position.set(...sp.pos);
  pl.castShadow = false;
  scene.add(pl);
  nightLights.push({light: pl, baseInt: sp.baseInt});
}

// Material registries for live HQ/Simple A/B toggle and dynamic Day→Night transitions
let hqMode = params.get('mode') !== 'simple';
let giScale = 2.5;
let blenderDaySun = new T.Vector3(0.40, 0.45, 0.79).normalize();
let camerasMeta = {};
let activeCamKey = 'front';
let elapsedTime = 0;

const managedMats = [];     // {mat, origMap, origNormal, origRough, origAO, origGI, isMetal, isGlass, isLeaf, hasLM}
const downlightMats = [];   // Downlight frosted glass (glows warm amber at dusk/night)
const shopBulbMats = [];    // Warm shop filament bulbs
const shopSignMats = [];    // Lit shop signage

function setProgress(pct, msg) {
  ldFill.style.width = `${Math.round(pct * 100)}%`;
  if (msg) ldMsg.textContent = msg;
}

function resize() {
  const dpr = Math.min(devicePixelRatio || 1, touch ? 1.35 : 2.0);
  const w = Math.max(1, innerWidth);
  const h = Math.max(1, innerHeight);
  renderer.setPixelRatio(dpr);
  renderer.setSize(w, h, false);
  postBloom.resize(Math.round(w * dpr), Math.round(h * dpr));
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();

// Camera & walk state
let yaw = 0, pitch = 0;
let freeFly = false;
const moveKeys = new Set();
const stickVec = {x: 0, y: 0};

function applyCameraPreset(key, silent = false) {
  const c = camerasMeta[key];
  if (!c) return;
  activeCamKey = key;
  camera.position.set(...c.three_pos);
  camera.fov = c.fov_y || 42;
  camera.updateProjectionMatrix();
  const target = new T.Vector3(...c.three_target);
  const dir = target.clone().sub(camera.position).normalize();
  yaw = Math.atan2(-dir.x, -dir.z);
  pitch = Math.asin(Math.max(-0.98, Math.min(0.98, dir.y)));
  camera.rotation.set(pitch, yaw, 0, 'YXZ');
  freeFly = (key === 'aerial' || key === 'east_gate');

  document.querySelectorAll('#cam-bar button').forEach((b) => {
    b.classList.toggle('active', b.dataset.cam === key);
  });
  if (!silent) showToast(`視点：${c.name.split('｜')[0]}`);
}

function applyQualityMode(hq, silent = false) {
  hqMode = !!hq;
  btnMode.className = hqMode ? 'chip toggle-hq' : 'chip toggle-simple';
  btnMode.textContent = hqMode ? '✨ 案B 高画質：ON' : '📦 簡易比較（GI/法線OFF）';
  dirLight.castShadow = true;

  for (const rec of managedMats) {
    const m = rec.mat;
    if (hqMode) {
      m.normalMap = rec.origNormal;
      m.roughnessMap = rec.origRough;
      m.aoMap = rec.origAO;
      m.lightMap = rec.origGI;
      if (rec.isGlass && m.isMeshPhysicalMaterial) {
        m.transmission = touch ? 0.0 : 0.92;
        m.transparent = touch;
        m.opacity = touch ? 0.24 : 1.0;
        m.roughness = 0.04;
      }
    } else {
      m.normalMap = null;
      m.roughnessMap = null;
      m.aoMap = null;
      m.lightMap = null;
      if (rec.isGlass && m.isMeshPhysicalMaterial) {
        m.transmission = 0.0;
        m.transparent = true;
        m.opacity = 0.35;
        m.roughness = 0.28;
      }
    }
    m.needsUpdate = true;
  }

  updateEnvironmentIBL(true);
  applyLightingState();
  if (!silent) {
    showToast(hqMode ? '案B 高画質モード（Cycles GI＋AO＋法線＋物理反射）' : '簡易比較モード（Cycles GI・AO・法線・物理反射 OFF）');
  }
}

function applyLightingState() {
  const c = atm.clock; // 0=day, 1=sunset, 2=twilight, 3=night
  // Blend Blender's exact calibrated daytime sun smoothly into dramatic low sunset over the plaza!
  const sunsetSun = new T.Vector3(-0.88, 0.14, 0.45).normalize();
  const moonDir = new T.Vector3(0.35, 0.52, 0.78).normalize();
  const sunDir = new T.Vector3();
  if (c <= 1.0) {
    sunDir.copy(blenderDaySun).lerp(sunsetSun, c).normalize();
  } else if (c <= 2.2) {
    const t = (c - 1.0) / 1.2;
    sunDir.copy(sunsetSun).lerp(new T.Vector3(-0.92, -0.04, 0.38).normalize(), t).normalize();
  } else {
    const t = Math.min(1, (c - 2.2) / 0.8);
    sunDir.copy(new T.Vector3(-0.92, 0.05, 0.38).normalize()).lerp(moonDir, t).normalize();
  }
  // Keep shadow light slightly above horizon so dynamic shadows stay stable
  const shadowDir = sunDir.clone();
  if (shadowDir.y < 0.09) {
    shadowDir.y = 0.09;
    shadowDir.normalize();
  }
  dirLight.position.copy(shadowTarget.position).addScaledVector(shadowDir, 82);

  // Sync sky dome sun direction to match our calibrated sun!
  atm.sunDir.copy(sunDir);

  // Calibrated direct sun + Cycles GI + AO + HDR IBL balance
  const dayFactor = Math.max(0, 1.0 - c * 0.92);
  const sunsetFactor = atm.sunsetMix;
  const nightFactor = atm.nightMix;

  if (hqMode) {
    // Daytime matches Blender 5.2 Cycles directly:
    //   Direct Sun (2.42) + Baked Cycles Sky&Bounce GI (lightMap) + Crisp HDR Sky PMREM Specular!
    const dirColDay = new T.Color(1.0, 0.965, 0.91);
    const dirColSunset = new T.Color(1.0, 0.46, 0.16);
    const dirColNight = new T.Color(0.32, 0.46, 0.76);
    if (c <= 1.0) {
      dirLight.color.copy(dirColDay).lerp(dirColSunset, c);
      dirLight.intensity = 2.42 * (1 - c) + 2.45 * c;
    } else if (c <= 2.0) {
      const f = c - 1.0;
      dirLight.color.copy(dirColSunset).lerp(new T.Color(0.72, 0.34, 0.46), f);
      dirLight.intensity = 2.45 * (1 - f) + 0.44 * f;
    } else {
      const f = Math.min(1, c - 2.0);
      dirLight.color.copy(new T.Color(0.72, 0.34, 0.46)).lerp(dirColNight, f);
      dirLight.intensity = 0.44 * (1 - f) + 0.28 * f;
    }

    // Hemisphere fill: very warm-neutral & light during daytime (Cycles lightMap supplies exact sky+bounce GI!),
    // scaling up gently at twilight/night so shadowed wood stays readable under moon & downlights.
    hemiLight.color.copy(atm.hemiSky).lerp(new T.Color(0xf6f3ee), dayFactor * 0.45);
    hemiLight.groundColor.copy(atm.hemiGround).lerp(new T.Color(0x9a8874), dayFactor * 0.55);
    hemiLight.intensity = 0.11 * dayFactor + 0.34 * sunsetFactor * (1 - nightFactor) + 0.36 * nightFactor;

    // Cycles GI lightMap scales cleanly from exact Blender daytime radiance down to 0 at night,
    // while Cycles ray-traced AO sculpts micro-crevices all day and deepens sunset/night geometry!
    const lmDay = giScale * 1.34;
    const lmNow = lmDay * Math.pow(Math.max(0, 1.0 - c * 0.56), 1.65);
    const aoNow = 0.38 + 0.58 * Math.min(1.0, c * 0.65);
    const envBase = 0.24 * dayFactor + 0.52 * sunsetFactor * (1 - nightFactor) + 0.24 * nightFactor;

    for (const rec of managedMats) {
      const m = rec.mat;
      if (rec.hasLM) {
        m.lightMapIntensity = lmNow;
        m.aoMapIntensity = aoNow;
      }
      if (rec.isGlass) {
        m.envMapIntensity = 1.65;
      } else if (rec.isMetal) {
        m.envMapIntensity = Math.max(0.55, envBase * 2.4);
      } else if (rec.isLeaf) {
        // Leaves don't use UV2 lightMap so let IBL + Hemi illuminate foliage naturally
        m.envMapIntensity = Math.max(0.45, 0.85 * dayFactor + 0.4 * sunsetFactor);
      } else {
        m.envMapIntensity = envBase;
      }
    }
  } else {
    // Simple Comparison Mode (NO Cycles GI, NO AO, NO Normal, NO HDR IBL -> flat Hemi fill to match brightness)
    dirLight.color.copy(atm.dirColor);
    dirLight.intensity = atm.dirInt * 1.05;
    hemiLight.color.copy(atm.hemiSky);
    hemiLight.groundColor.copy(atm.hemiGround);
    hemiLight.intensity = 0.88 * dayFactor + 0.62 * sunsetFactor * (1 - nightFactor) + 0.32 * nightFactor;
  }

  // Warm recessed ceiling downlights & shop bulbs ignite smoothly at sunset → twilight → night!
  const lampMix = Math.max(0, Math.min(1, (c - 0.55) / 1.45));
  const lampEase = lampMix * lampMix * (3 - 2 * lampMix);
  for (const nl of nightLights) {
    nl.light.intensity = nl.baseInt * lampEase;
  }
  for (const m of downlightMats) {
    m.emissive.setRGB(1.0, 0.72, 0.36, T.LinearSRGBColorSpace);
    m.emissiveIntensity = 5.5 * lampEase;
  }
  for (const m of shopBulbMats) {
    m.emissive.setRGB(1.0, 0.54, 0.18, T.LinearSRGBColorSpace);
    m.emissiveIntensity = 2.6 + 6.4 * lampEase;
  }
  for (const m of shopSignMats) {
    m.emissive.setRGB(0.92, 0.95, 0.90, T.LinearSRGBColorSpace);
    m.emissiveIntensity = 0.25 + 1.35 * lampEase;
  }

  renderer.toneMappingExposure = atm.exposure;
}

// --- Load GLB + Cycles AO & GI Atlases ---
async function init() {
  try {
    setProgress(0.12, 'カメラ・照明設定とCyclesベイクマップを読み込んでいます…');
    const [metaRes, ao0, ao1, ao2, gi0, gi1, gi2] = await Promise.all([
      fetch('./hq-sumitomo-cameras.json?v=hq-1').then((r) => r.json()),
      loadTextureWebP('./hq-sumitomo-ao-0.webp?v=hq-1', {colorSpace: T.NoColorSpace, flipY: false, channel: 1, anisotropy: 4}),
      loadTextureWebP('./hq-sumitomo-ao-1.webp?v=hq-1', {colorSpace: T.NoColorSpace, flipY: false, channel: 1, anisotropy: 4}),
      loadTextureWebP('./hq-sumitomo-ao-2.webp?v=hq-1', {colorSpace: T.NoColorSpace, flipY: false, channel: 1, anisotropy: 4}),
      loadTextureWebP('./hq-sumitomo-gi-0.webp?v=hq-1', {colorSpace: T.SRGBColorSpace, flipY: false, channel: 1, anisotropy: 4}),
      loadTextureWebP('./hq-sumitomo-gi-1.webp?v=hq-1', {colorSpace: T.SRGBColorSpace, flipY: false, channel: 1, anisotropy: 4}),
      loadTextureWebP('./hq-sumitomo-gi-2.webp?v=hq-1', {colorSpace: T.SRGBColorSpace, flipY: false, channel: 1, anisotropy: 4}),
    ]);

    camerasMeta = metaRes.cameras || {};
    giScale = metaRes.gi_scale || 2.5;
    if (metaRes.sun?.three) {
      blenderDaySun.set(...metaRes.sun.three).normalize();
    }

    const aoMaps = [ao0, ao1, ao2];
    const giMaps = [gi0, gi1, gi2];

    setProgress(0.45, '住友館 高精細PBRモデル（GLB）を展開中…');
    const glb = await loadGLB('./hq-sumitomo.glb.bin?v=hq-1', {
      anisotropy: maxAniso,
      onProgress: (p) => setProgress(0.45 + p * 0.45),
    });

    // Attach Cycles AO + Indirect GI lightMaps per atlas, cloning shared materials cleanly per atlas
    const atlasMatCache = new Map();
    const seenMats = new Set();
    let meshCount = 0, triCount = 0, lmMeshCount = 0;

    glb.scene.traverse((obj) => {
      if (!obj.isMesh) return;
      meshCount++;
      const geo = obj.geometry;
      triCount += geo.index ? geo.index.count / 3 : geo.attributes.position.count / 3;

      const isFarGround = obj.name.includes('遠景の地面');
      const isFoliage = obj.name.includes('foliage') || obj.name.includes('Low verge');
      const matName = obj.material?.name || '';
      const isGlass = obj.material?.isMeshPhysicalMaterial || matName.includes('低鉄ガラス');

      // Shadows: far ground receives only; foliage casts & receives; glass receives reflection without opaque cast
      obj.castShadow = !isFarGround && !isGlass;
      obj.receiveShadow = !isGlass;

      const aid = obj.userData?.lm_atlas;
      const hasUV1 = !!geo.attributes.uv1;
      if (aid !== undefined && aid >= 0 && aid <= 2 && hasUV1 && !isGlass) {
        const key = `${obj.material.uuid}_a${aid}`;
        let m = atlasMatCache.get(key);
        if (!m) {
          m = obj.material.clone();
          m.aoMap = aoMaps[aid];
          m.aoMapIntensity = 0.25;
          m.lightMap = giMaps[aid];
          m.lightMapIntensity = giScale;
          atlasMatCache.set(key, m);
        }
        obj.material = m;
        lmMeshCount++;
      }

      if (!seenMats.has(obj.material)) {
        seenMats.add(obj.material);
        const m = obj.material;
        const mn = m.name || '';
        const isLeaf = isFoliage || mn.includes('Leaf') || mn.includes('Sedge') || mn.includes('葉');
        const isMetal = (m.metalness || 0) > 0.35;

        // Slightly deepen shadow-receiving foliage translucency feel
        if (isLeaf) {
          m.side = T.DoubleSide;
          m.roughness = Math.min(0.82, m.roughness || 0.72);
        }
        if (mn.includes('Downlight frosted glass')) downlightMats.push(m);
        if (mn.includes('小さな暖色電球')) shopBulbMats.push(m);
        if (mn.includes('看板の白い文字')) shopSignMats.push(m);

        managedMats.push({
          mat: m,
          origMap: m.map || null,
          origNormal: m.normalMap || null,
          origRough: m.roughnessMap || null,
          origAO: m.aoMap || null,
          origGI: m.lightMap || null,
          isMetal,
          isGlass,
          isLeaf,
          hasLM: !!(m.lightMap && m.aoMap),
        });
      }
    });

    scene.add(glb.scene);

    // Apply initial camera & time-of-day from URL query
    const initCam = params.get('cam') || 'front';
    applyCameraPreset(camerasMeta[initCam] ? initCam : 'front', true);

    const initTime = params.get('time') || 'day';
    atmCtrl.setPreset(initTime, true);
    document.querySelectorAll('#time-bar button').forEach((b) => {
      b.classList.toggle('active', b.dataset.time === initTime);
    });

    applyQualityMode(hqMode, true);
    updateEnvironmentIBL(true);

    statsLine.innerHTML =
      `<b>${Math.round(triCount).toLocaleString()}</b> 三角形 / <b>${lmMeshCount}</b> 部材にCycles GI+AO / ` +
      `影 <b>${shadowRes}px</b> / <b>${managedMats.length}</b> PBRマテリアル`;

    setProgress(1.0, '準備完了！');
    setTimeout(() => ldEl.classList.add('hide'), 160);

    // Diagnostic hook for automated comparison renders & QA
    window.__hq = {
      setCam(k) { applyCameraPreset(k, true); },
      setTime(id, instant = true) {
        atmCtrl.setPreset(id, instant);
        document.querySelectorAll('#time-bar button').forEach((b) => {
          b.classList.toggle('active', b.dataset.time === id);
        });
        applyLightingState();
        updateEnvironmentIBL(true);
      },
      setQualityMode(hq) { applyQualityMode(hq, true); },
      getStats() {
        return {
          ready: true,
          hqMode,
          cam: activeCamKey,
          time: atm.presetId,
          clock: atm.clock,
          meshes: meshCount,
          lmMeshes: lmMeshCount,
          triangles: Math.round(triCount),
          shadowRes,
          pos: camera.position.toArray().map((n) => +n.toFixed(3)),
          glError: renderer.getContext().getError(),
        };
      },
      renderNow() {
        applyLightingState();
        sky.applyAtmosphere(atm, elapsedTime, null, postBloom.enabled);
        postBloom.render(scene, camera, atm);
      },
    };
  } catch (err) {
    console.error(err);
    ldMsg.textContent = `読み込みエラー: ${err.message}`;
  }
}

// --- UI Events ---
btnMode.addEventListener('click', () => applyQualityMode(!hqMode));

document.getElementById('time-bar').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-time]');
  if (!b) return;
  const id = b.dataset.time;
  atmCtrl.setPreset(id, false);
  document.querySelectorAll('#time-bar button').forEach((x) => x.classList.toggle('active', x === b));
  const labels = {day: '昼の太陽光（Cycles基準）', sunset: '黄金色の夕日へ移行中…', twilight: '黄昏・軒裏ダウンライト点灯…', night: '夜の住友館・ライトアップ'};
  showToast(labels[id] || id);
});

document.getElementById('cam-bar').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-cam]');
  if (!b) return;
  applyCameraPreset(b.dataset.cam);
});

// --- Mouse Pointer-Lock Infinite Look Drag + Keyboard WASD ---
let lookActive = false;
let lookPointerId = null;
let lastX = 0, lastY = 0;

canvas.addEventListener('pointerdown', (e) => {
  if (e.button !== 0 && e.pointerType === 'mouse') return;
  lookActive = true;
  lookPointerId = e.pointerId;
  lastX = e.clientX;
  lastY = e.clientY;
  canvas.classList.add('dragging');
  if (e.pointerType === 'mouse' && canvas.requestPointerLock) {
    try { canvas.requestPointerLock(); } catch (_) {}
  } else {
    try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
  }
});

addEventListener('pointermove', (e) => {
  const isLocked = document.pointerLockElement === canvas;
  if (!lookActive && !isLocked) return;
  if (!isLocked && e.pointerId !== lookPointerId) return;
  const dx = isLocked ? (e.movementX || 0) : (e.clientX - lastX);
  const dy = isLocked ? (e.movementY || 0) : (e.clientY - lastY);
  lastX = e.clientX;
  lastY = e.clientY;
  const sens = e.pointerType === 'touch' ? 0.0042 : 0.0024;
  yaw -= dx * sens;
  pitch = Math.max(-1.35, Math.min(1.35, pitch - dy * sens));
  camera.rotation.set(pitch, yaw, 0, 'YXZ');
});

function endLook() {
  lookActive = false;
  lookPointerId = null;
  canvas.classList.remove('dragging');
  if (document.pointerLockElement === canvas && document.exitPointerLock) {
    try { document.exitPointerLock(); } catch (_) {}
  }
}
addEventListener('pointerup', endLook);
addEventListener('pointercancel', endLook);

addEventListener('keydown', (e) => {
  moveKeys.add(e.code);
  if (e.code === 'KeyH') applyQualityMode(!hqMode);
});
addEventListener('keyup', (e) => moveKeys.delete(e.code));

// --- Hardened Mobile Joystick (#stick) ---
const stickEl = document.getElementById('stick');
const stickKnob = stickEl.querySelector('i');
let stickPid = null;
const stickRadius = 38;

function updateStick(clientX, clientY) {
  const r = stickEl.getBoundingClientRect();
  const cx = r.left + r.width * 0.5;
  const cy = r.top + r.height * 0.5;
  let dx = clientX - cx;
  let dy = clientY - cy;
  const d = Math.hypot(dx, dy);
  if (d > stickRadius) { dx = (dx / d) * stickRadius; dy = (dy / d) * stickRadius; }
  stickVec.x = dx / stickRadius;
  stickVec.y = dy / stickRadius;
  stickKnob.style.transform = `translate(${dx}px,${dy}px)`;
}
function resetStick() {
  stickPid = null;
  stickVec.x = 0;
  stickVec.y = 0;
  stickKnob.style.transform = 'translate(0,0)';
}
stickEl.addEventListener('touchstart', (e) => e.preventDefault(), {passive: false});
stickEl.addEventListener('touchmove', (e) => e.preventDefault(), {passive: false});
stickEl.addEventListener('pointerdown', (e) => {
  e.stopPropagation();
  e.preventDefault();
  stickPid = e.pointerId;
  try { stickEl.setPointerCapture(e.pointerId); } catch (_) {}
  updateStick(e.clientX, e.clientY);
});
addEventListener('pointermove', (e) => {
  if (stickPid === null || e.pointerId !== stickPid) return;
  updateStick(e.clientX, e.clientY);
});
addEventListener('pointerup', (e) => { if (e.pointerId === stickPid) resetStick(); });
addEventListener('pointercancel', (e) => { if (e.pointerId === stickPid) resetStick(); });
addEventListener('touchend', (e) => { if (e.touches.length === 0 && stickPid !== null) resetStick(); });

// --- Main Render Loop ---
let prevNow = performance.now();
const fwdVec = new T.Vector3();
const rightVec = new T.Vector3();

function tick(now) {
  requestAnimationFrame(tick);
  const dt = Math.min(0.05, Math.max(0.001, (now - prevNow) / 1000));
  prevNow = now;
  elapsedTime += dt;
  if (envCooldown > 0) envCooldown -= dt;

  // Movement
  let mx = stickVec.x;
  let mz = stickVec.y;
  if (moveKeys.has('KeyW') || moveKeys.has('ArrowUp')) mz -= 1;
  if (moveKeys.has('KeyS') || moveKeys.has('ArrowDown')) mz += 1;
  if (moveKeys.has('KeyA') || moveKeys.has('ArrowLeft')) mx -= 1;
  if (moveKeys.has('KeyD') || moveKeys.has('ArrowRight')) mx += 1;
  let my = 0;
  if (moveKeys.has('KeyE')) my += 1;
  if (moveKeys.has('KeyQ')) my -= 1;

  if (mx !== 0 || mz !== 0 || my !== 0) {
    const speed = (moveKeys.has('ShiftLeft') || moveKeys.has('ShiftRight')) ? 9.5 : 4.2;
    const len = Math.hypot(mx, mz);
    if (len > 1) { mx /= len; mz /= len; }
    fwdVec.set(-Math.sin(yaw), 0, -Math.cos(yaw));
    rightVec.set(Math.cos(yaw), 0, -Math.sin(yaw));
    camera.position.addScaledVector(fwdVec, -mz * speed * dt);
    camera.position.addScaledVector(rightVec, mx * speed * dt);
    if (my !== 0) {
      camera.position.y = Math.max(0.9, Math.min(45, camera.position.y + my * speed * 0.7 * dt));
      freeFly = true;
    } else if (!freeFly) {
      camera.position.y = 1.65;
    }
    // Keep within Sumitomo area bounds
    camera.position.x = Math.max(-75, Math.min(75, camera.position.x));
    camera.position.z = Math.max(-75, Math.min(75, camera.position.z));
  }

  // Smooth 6-second atmosphere transition
  const changed = atmCtrl.update(dt);
  if (changed) {
    applyLightingState();
    updateEnvironmentIBL(false);
  }

  sky.position.copy(camera.position);
  sky.applyAtmosphere(atm, elapsedTime, null, postBloom.enabled);
  postBloom.render(scene, camera, atm);
}

init();
requestAnimationFrame(tick);
