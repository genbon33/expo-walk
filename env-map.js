import * as T from './three.module.min.js';

// Progressive 6-face CubeCamera environment map manager with double-buffering.
// Captures the real 360° surrounding venue (sky, clouds, Grand Ring, neighboring pavilions, plaza paving)
// at startup, teleport, atmosphere changes, and every ~24m of travel.
// Incremental updates render only 1 face per frame into the staging buffer so walking stays silky-smooth.
export function createEnvMap(renderer, touch) {
  const isWebGL2 = renderer.capabilities.isWebGL2;
  // Use UnsignedByteType on mobile GPUs for 100% reliable cube mipmaps and half the VRAM/bandwidth.
  const useHalfFloat = !touch && isWebGL2 && (
    renderer.extensions.has('EXT_color_buffer_half_float') ||
    renderer.extensions.has('EXT_color_buffer_float')
  );

  let size = touch ? 96 : 256;
  const makeTarget = (res) => new T.WebGLCubeRenderTarget(res, {
    type: useHalfFloat ? T.HalfFloatType : T.UnsignedByteType,
    format: T.RGBAFormat,
    generateMipmaps: true,
    minFilter: T.LinearMipmapLinearFilter,
    magFilter: T.LinearFilter,
    depthBuffer: true,
    stencilBuffer: false,
  });

  // Double-buffer so the active reflection never flickers during progressive 6-face updates
  let targets = [makeTarget(size), makeTarget(size)];
  let activeIdx = 0;

  const cubeCam = new T.CubeCamera(0.45, 2200, targets[0]);
  const capturePos = new T.Vector3();
  const lastCapturePos = new T.Vector3(1e9, 1e9, 1e9);
  let lastClock = -99;
  let lastStored = -1;
  let lastCaptureTime = -1e9;
  let pendingFace = -1; // -1 = idle, 0..5 = rendering into staging target
  let hasCaptured = false;
  let disabled = false;

  function renderFaces({scene, camera, skybox, venueMat, oceanMat, hiddenNodes, allAtOnce}) {
    if (disabled) return false;
    if (cubeCam.coordinateSystem !== renderer.coordinateSystem) {
      cubeCam.coordinateSystem = renderer.coordinateSystem;
      cubeCam.updateCoordinateSystem();
    }

    // Always render into the inactive staging buffer to avoid WebGL framebuffer-texture feedback loops!
    const stagingIdx = 1 - activeIdx;
    const staging = targets[stagingIdx];
    const startFace = allAtOnce ? 0 : Math.max(0, pendingFace);
    const endFace = allAtOnce ? 5 : startFace;

    if (startFace === 0) {
      capturePos.set(camera.position.x, Math.max(camera.position.y + 0.5, 2.4), camera.position.z);
    }
    cubeCam.position.copy(capturePos);
    cubeCam.updateMatrixWorld(true);

    const prevTarget = renderer.getRenderTarget();
    const prevFace = renderer.getActiveCubeFace();
    const prevMip = renderer.getActiveMipmapLevel();
    const prevXr = renderer.xr.enabled;
    const prevSkyPos = skybox.position.clone();
    const prevStates = hiddenNodes.map(n => [n, n.visible]);
    const prevEnvMap = venueMat.uniforms.uEnvMap.value;
    const prevCapturing = venueMat.uniforms.uEnvCapturing.value;
    const prevVenueLinear = venueMat.uniforms.uOutputLinear.value;
    const prevSkyLinear = skybox.material.uniforms.uOutputLinear.value;
    const prevOceanLinear = oceanMat?.uniforms?.uOutputLinear?.value ?? 0;

    renderer.xr.enabled = false;
    for (const n of hiddenNodes) n.visible = false;
    skybox.position.copy(capturePos);
    if (venueMat.userData?.dummyCube) {
      venueMat.uniforms.uEnvMap.value = venueMat.userData.dummyCube;
    }
    venueMat.uniforms.uEnvCapturing.value = 1.0;
    venueMat.uniforms.uOutputLinear.value = 1.0;
    skybox.material.uniforms.uOutputLinear.value = 1.0;
    if (oceanMat?.uniforms?.uOutputLinear) oceanMat.uniforms.uOutputLinear.value = 1.0;

    try {
      for (let f = startFace; f <= endFace; f++) {
        // Generate mipmaps only when the 6th face finishes so WebGL builds the full cube mip chain once
        staging.texture.generateMipmaps = (f === 5);
        renderer.setRenderTarget(staging, f, 0);
        renderer.clear(true, true, false);
        renderer.render(scene, cubeCam.children[f]);
      }
    } finally {
      for (const [n, vis] of prevStates) n.visible = vis;
      skybox.position.copy(prevSkyPos);
      venueMat.uniforms.uEnvCapturing.value = prevCapturing;
      venueMat.uniforms.uOutputLinear.value = prevVenueLinear;
      skybox.material.uniforms.uOutputLinear.value = prevSkyLinear;
      if (oceanMat?.uniforms?.uOutputLinear) oceanMat.uniforms.uOutputLinear.value = prevOceanLinear;
      renderer.setRenderTarget(prevTarget, prevFace, prevMip);
      venueMat.uniforms.uEnvMap.value = prevEnvMap;
      renderer.xr.enabled = prevXr;
    }

    if (endFace === 5) {
      activeIdx = stagingIdx;
      venueMat.uniforms.uEnvMap.value = staging.texture;
      venueMat.uniforms.uEnvEnabled.value = 1.0;
      lastCapturePos.copy(capturePos);
      lastCaptureTime = performance.now();
      pendingFace = -1;
      hasCaptured = true;
      return true;
    }

    pendingFace = endFace + 1;
    return false;
  }

  function update({scene, camera, skybox, venueMat, oceanMat, hiddenNodes, clock, storedZones, forceAll = false, isMoving = false}) {
    if (disabled) {
      venueMat.uniforms.uEnvEnabled.value = 0.0;
      return;
    }
    const moved = camera.position.distanceTo(lastCapturePos);
    const clockDelta = Math.abs(clock - lastClock);
    const newZones = storedZones !== lastStored;

    if (forceAll || !hasCaptured) {
      lastClock = clock;
      lastStored = storedZones;
      renderFaces({scene, camera, skybox, venueMat, oceanMat, hiddenNodes, allAtOnce: true});
      return;
    }

    // On mobile, pause background cubemap recaptures while the user is actively moving so walking stays smooth
    if (touch && isMoving) {
      return;
    }

    const moveThreshold = touch ? 38.0 : 22.0;
    const cooldownOk = !touch || (performance.now() - lastCaptureTime > 2200);
    if (pendingFace < 0 && cooldownOk && (moved > moveThreshold || clockDelta > 0.34 || newZones)) {
      lastClock = clock;
      lastStored = storedZones;
      pendingFace = 0;
    }

    if (pendingFace >= 0) {
      renderFaces({scene, camera, skybox, venueMat, oceanMat, hiddenNodes, allAtOnce: false});
    }
  }

  function invalidate() {
    lastCapturePos.set(1e9, 1e9, 1e9);
    lastCaptureTime = -1e9;
    pendingFace = 0;
  }

  function downgrade() {
    if (disabled) return;
    if (size > 64) {
      size = touch ? 64 : 128;
      targets.forEach(t => t.dispose());
      targets = [makeTarget(size), makeTarget(size)];
      activeIdx = 0;
      hasCaptured = false;
      pendingFace = 0;
    } else {
      disabled = true;
    }
  }

  return {
    update,
    invalidate,
    downgrade,
    isEnabled: () => !disabled && hasCaptured,
    dispose() {
      targets.forEach(t => t.dispose());
    },
  };
}
