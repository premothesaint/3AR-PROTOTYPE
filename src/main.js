import './style.css';
import * as THREE from 'three';

// ── ELEMENTS ──────────────────────────────────────────────────────────────────
const splash        = document.getElementById('splash');
const arView        = document.getElementById('arView');
const errorScreen   = document.getElementById('errorScreen');
const arCanvas      = document.getElementById('arCanvas');
const camVideo      = document.getElementById('camVideo');
const capWebXR      = document.getElementById('capWebXR');
const capCamera     = document.getElementById('capCamera');
const capHitTest    = document.getElementById('capHitTest');
const btnStart      = document.getElementById('btnStart');
const btnReset      = document.getElementById('btnReset');
const btnExit       = document.getElementById('btnExit');
const btnRetry      = document.getElementById('btnRetry');
const statusMode    = document.getElementById('statusMode');
const modeLabel     = document.getElementById('modeLabel');
const statusSurface = document.getElementById('statusSurface');
const surfaceLabel  = document.getElementById('surfaceLabel');
const objCount      = document.getElementById('objCount');
const crosshair     = document.getElementById('crosshair');
const scanOverlay   = document.getElementById('scanOverlay');
const errorMsg      = document.getElementById('errorMsg');
const hintText      = document.getElementById('hintText');

// ── STATE ─────────────────────────────────────────────────────────────────────
let mode = 'none'; // 'webxr' | 'fallback'
let xrSession = null, xrRefSpace = null, xrHitTestSource = null;
let cubeCount = 0, surfaceDetected = false;
let renderer, scene, camera, reticleMesh;
let cubes = [];
let animId = null;

// ── CAPABILITY CHECK ──────────────────────────────────────────────────────────
async function checkCapabilities() {
  // Reset all caps to loading state
  [capWebXR, capCamera, capHitTest].forEach(el => {
    el.className = 'cap-item';
    el.querySelector('.cap-icon').textContent = '◎';
  });

  // 1. WebXR immersive-ar
  let hasAR = false;
  try {
    if ('xr' in navigator && navigator.xr) {
      hasAR = await navigator.xr.isSessionSupported('immersive-ar');
    }
  } catch (e) { hasAR = false; }
  setCapStatus(capWebXR, hasAR ? 'ok' : 'warn',
    hasAR ? 'WebXR AR supported' : 'WebXR not available — using camera mode');

  // 2. Camera — check via getUserMedia directly to avoid false negatives
  let hasCamera = false;
  try {
    if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
      hasCamera = true; // assume true; real check happens on start
    }
  } catch (e) { hasCamera = false; }
  setCapStatus(capCamera, hasCamera ? 'ok' : 'fail',
    hasCamera ? 'Camera API available' : 'Camera API not found');

  if (!hasCamera) {
    hintText.textContent = 'Camera API not supported on this browser.';
    return;
  }

  // 3. Hit-test
  setCapStatus(capHitTest, hasAR ? 'ok' : 'warn',
    hasAR ? 'Surface hit-test ready' : 'Tap-to-place overlay mode');

  mode = hasAR ? 'webxr' : 'fallback';
  btnStart.disabled = false;
  hintText.textContent = hasAR
    ? 'WebXR detected — tap START AR'
    : 'Camera overlay mode — tap START AR';
}

function setCapStatus(el, status, label) {
  el.className = 'cap-item ' + status;
  el.querySelector('.cap-icon').textContent =
    status === 'ok' ? '✓' : status === 'fail' ? '✗' : '!';
  el.querySelector('span:last-child').textContent = label;
}

// ── THREE.JS — two separate renderers depending on mode ───────────────────────
function initThreeForFallback() {
  // Fallback: standard WebGL renderer, NO xr, alpha so canvas is transparent
  renderer = new THREE.WebGLRenderer({
    canvas: arCanvas,
    alpha: true,
    antialias: true,
    powerPreference: 'high-performance'
  });
  renderer.setClearColor(0x000000, 0); // fully transparent — video shows through
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.xr.enabled = false;

  scene  = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.01, 100);
  camera.position.set(0, 0, 5);
  camera.lookAt(0, 0, 0);
  addLights();

  window.addEventListener('resize', onResize);
}

function initThreeForWebXR() {
  renderer = new THREE.WebGLRenderer({
    canvas: arCanvas,
    alpha: true,
    antialias: true,
    powerPreference: 'high-performance'
  });
  renderer.setClearColor(0x000000, 0);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.xr.enabled = true;

  scene  = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(70, window.innerWidth / window.innerHeight, 0.01, 100);
  addLights();
  buildReticle();

  window.addEventListener('resize', onResize);
}

function addLights() {
  scene.add(new THREE.AmbientLight(0xffffff, 0.6));
  const dir = new THREE.DirectionalLight(0x00d4ff, 1.2);
  dir.position.set(2, 4, 3);
  scene.add(dir);
}

function onResize() {
  if (!renderer) return;
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
}

// ── RETICLE ───────────────────────────────────────────────────────────────────
function buildReticle() {
  const group = new THREE.Group();
  const ring  = new THREE.RingGeometry(0.10, 0.13, 36);
  ring.rotateX(-Math.PI / 2);
  group.add(new THREE.Mesh(ring,
    new THREE.MeshBasicMaterial({ color: 0x00d4ff, side: THREE.DoubleSide, transparent: true, opacity: 0.85 })));
  // Crosshair lines
  const lm = new THREE.LineBasicMaterial({ color: 0x00ff88 });
  const mk = (ax, ay, az, bx, by, bz) =>
    new THREE.Line(new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(ax, ay, az), new THREE.Vector3(bx, by, bz)
    ]), lm);
  group.add(mk(-0.08, 0.001, 0,  0.08, 0.001, 0));
  group.add(mk(0, 0.001, -0.08,  0, 0.001, 0.08));
  group.visible = false;
  scene.add(group);
  reticleMesh = group;
}

// ── WIREFRAME CUBE ────────────────────────────────────────────────────────────
function buildWireframeCube() {
  const S = 1.0; // 1 metre
  const H = S / 2;
  const group = new THREE.Group();

  // Outer edges
  const geo  = new THREE.BoxGeometry(S, S, S);
  const wire = new THREE.EdgesGeometry(geo);
  group.add(new THREE.LineSegments(wire,
    new THREE.LineBasicMaterial({ color: 0x00d4ff, transparent: true, opacity: 1.0 })));

  // Interior grid lines (engineering feel)
  const gm = new THREE.LineBasicMaterial({ color: 0x0077cc, transparent: true, opacity: 0.4 });
  const D  = 4;
  const step = S / D;
  for (let i = 1; i < D; i++) {
    const o = -H + i * step;
    // front/back horizontal
    ln(group, -H, o,  H,  H, o,  H, gm);
    ln(group, -H, o, -H,  H, o, -H, gm);
    // front/back vertical
    ln(group,  o, -H,  H,  o,  H,  H, gm);
    ln(group,  o, -H, -H,  o,  H, -H, gm);
    // left/right horizontal
    ln(group, -H, o, -H, -H, o,  H, gm);
    ln(group,  H, o, -H,  H, o,  H, gm);
    // left/right depth
    ln(group, -H, -H, o, -H, H, o, gm);
    ln(group,  H, -H, o,  H, H, o, gm);
    // top/bottom x
    ln(group, -H,  H, o,  H,  H, o, gm);
    ln(group, -H, -H, o,  H, -H, o, gm);
    // top/bottom z
    ln(group,  o,  H, -H,  o,  H,  H, gm);
    ln(group,  o, -H, -H,  o, -H,  H, gm);
  }

  // Transparent faces (glass panes)
  group.add(new THREE.Mesh(geo,
    new THREE.MeshBasicMaterial({ color: 0x002244, transparent: true, opacity: 0.06, side: THREE.DoubleSide })));

  // Corner dots
  const cm = new THREE.MeshBasicMaterial({ color: 0x00d4ff });
  [[-H,-H,-H],[-H,-H,H],[-H,H,-H],[-H,H,H],[H,-H,-H],[H,-H,H],[H,H,-H],[H,H,H]]
    .forEach(([x,y,z]) => {
      const s = new THREE.Mesh(new THREE.SphereGeometry(0.025, 8, 8), cm);
      s.position.set(x, y, z);
      group.add(s);
    });

  return group;
}

function ln(group, ax, ay, az, bx, by, bz, mat) {
  group.add(new THREE.Line(
    new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(ax,ay,az), new THREE.Vector3(bx,by,bz)]),
    mat
  ));
}

// ── CUBE PLACEMENT ────────────────────────────────────────────────────────────
function placeCube(position, quaternion) {
  const cube = buildWireframeCube();
  cube.position.copy(position);
  if (quaternion) cube.quaternion.copy(quaternion);
  cube.scale.setScalar(0.001);
  scene.add(cube);
  cubes.push(cube);
  objCount.textContent = ++cubeCount;
  let t = 0;
  const grow = () => {
    t = Math.min(t + 0.07, 1);
    cube.scale.setScalar(1 - Math.pow(1 - t, 3));
    if (t < 1) requestAnimationFrame(grow);
  };
  requestAnimationFrame(grow);
}

function resetScene() {
  cubes.forEach(c => scene.remove(c));
  cubes = []; cubeCount = 0; objCount.textContent = '0';
}

// ── WEBXR MODE ────────────────────────────────────────────────────────────────
async function startWebXR() {
  initThreeForWebXR();
  try {
    xrSession = await navigator.xr.requestSession('immersive-ar', {
      requiredFeatures: ['local'],
      optionalFeatures: ['hit-test', 'dom-overlay', 'local-floor'],
      domOverlay: { root: document.getElementById('app') }
    });

    renderer.xr.setReferenceSpaceType('local');
    await renderer.xr.setSession(xrSession);

    xrRefSpace = await xrSession.requestReferenceSpace('local');

    // Hit-test source
    try {
      const viewerSpace = await xrSession.requestReferenceSpace('viewer');
      xrHitTestSource = await xrSession.requestHitTestSource({ space: viewerSpace });
      setStatus(statusSurface, surfaceLabel, 'warn', 'SCANNING...');
    } catch (e) {
      console.warn('Hit-test unavailable:', e);
      setStatus(statusSurface, surfaceLabel, 'warn', 'MOVE CAMERA AROUND');
    }

    xrSession.addEventListener('end', onXREnd);
    setStatus(statusMode, modeLabel, 'active', 'WEBXR AR');
    scanOverlay.classList.add('hidden');

    // Select event = controller tap in WebXR
    xrSession.addEventListener('select', onXRSelect);

    renderer.setAnimationLoop(renderXR);

  } catch (e) {
    console.error('WebXR session failed:', e);
    destroyRenderer();
    await startFallback();
  }
}

function renderXR(timestamp, frame) {
  if (!frame) return;

  if (xrHitTestSource) {
    const hits = frame.getHitTestResults(xrHitTestSource);
    if (hits.length > 0) {
      const pose = hits[0].getPose(xrRefSpace);
      if (pose) {
        reticleMesh.visible = true;
        const mat = new THREE.Matrix4().fromArray(pose.transform.matrix);
        mat.decompose(reticleMesh.position, reticleMesh.quaternion, reticleMesh.scale);
        reticleMesh.scale.setScalar(1); // override decomposed scale

        if (!surfaceDetected) {
          surfaceDetected = true;
          setStatus(statusSurface, surfaceLabel, 'active', 'SURFACE FOUND');
        }
      }
    } else {
      reticleMesh.visible = false;
    }
  }

  renderer.render(scene, camera);
}

function onXRSelect() {
  if (!reticleMesh || !reticleMesh.visible) return;
  const pos = reticleMesh.position.clone();
  pos.y += 0.5; // sit cube ON the surface
  placeCube(pos, reticleMesh.quaternion.clone());
}

function onXREnd() {
  try { xrHitTestSource?.cancel(); } catch(e) {}
  xrHitTestSource = null; xrSession = null;
  renderer?.setAnimationLoop(null);
  destroyRenderer();
  showSplash();
}

// ── FALLBACK MODE (camera video + Three.js overlay) ───────────────────────────
async function startFallback() {
  mode = 'fallback';
  initThreeForFallback();

  // Show video BEHIND canvas
  camVideo.style.display = 'block';
  camVideo.style.position = 'absolute';
  camVideo.style.inset = '0';
  camVideo.style.width = '100%';
  camVideo.style.height = '100%';
  camVideo.style.objectFit = 'cover';
  camVideo.style.zIndex = '0';

  arCanvas.style.position = 'absolute';
  arCanvas.style.inset = '0';
  arCanvas.style.zIndex = '1';

  try {
    // iOS requires specific constraints — keep it simple
    const constraints = {
      video: {
        facingMode: { ideal: 'environment' },
        width:  { ideal: 1280 },
        height: { ideal: 720 }
      },
      audio: false
    };

    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia(constraints);
    } catch (e1) {
      // Fallback to even simpler constraint for iOS
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
    }

    camVideo.srcObject = stream;

    // iOS Safari needs play() to be called explicitly after srcObject
    await new Promise((resolve, reject) => {
      camVideo.onloadedmetadata = async () => {
        try {
          await camVideo.play();
          resolve();
        } catch(e) { reject(e); }
      };
      camVideo.onerror = reject;
      setTimeout(reject, 8000, new Error('Video timeout'));
    });

    camVideo.classList.add('active');

    setStatus(statusMode, modeLabel, 'warn', 'CAMERA MODE');
    setStatus(statusSurface, surfaceLabel, 'warn', 'TAP TO PLACE');
    scanOverlay.classList.add('hidden');
    crosshair.classList.remove('hidden');
    surfaceDetected = true;

    // Canvas click to place
    arCanvas.addEventListener('click', onTapFallback);
    // Also listen on the whole arView in case canvas misses
    arView.addEventListener('click', onTapFallback);

    renderer.setAnimationLoop(renderFallback);

  } catch (e) {
    console.error('Camera error:', e);
    showError('Camera error: ' + (e.message || e) + '. Make sure you granted camera permission and are on HTTPS.');
  }
}

let ft = 0;
function renderFallback(time) {
  ft = time * 0.001;
  renderer.render(scene, camera);
}

function onTapFallback(e) {
  // Prevent double-fire from both listeners
  e.stopPropagation();

  // Map tap position to 3D space in front of camera
  const nx = ((e.clientX / window.innerWidth)  - 0.5) * 2;
  const ny = -((e.clientY / window.innerHeight) - 0.5) * 2;

  // Unproject to world position at z=-4 plane
  const vec = new THREE.Vector3(nx, ny, 0.5);
  vec.unproject(camera);
  const dir = vec.sub(camera.position).normalize();
  const dist = 4;
  const pos = camera.position.clone().addScaledVector(dir, dist);

  placeCube(pos, new THREE.Quaternion());
}

// ── CLEANUP ───────────────────────────────────────────────────────────────────
function destroyRenderer() {
  if (!renderer) return;
  renderer.setAnimationLoop(null);
  renderer.dispose();
  renderer = null;
}

function stopCamera() {
  if (camVideo.srcObject) {
    camVideo.srcObject.getTracks().forEach(t => t.stop());
    camVideo.srcObject = null;
  }
  camVideo.classList.remove('active');
  camVideo.style.display = 'none';
}

// ── UI HELPERS ────────────────────────────────────────────────────────────────
function setStatus(pill, label, cls, text) {
  pill.className = 'status-pill ' + cls;
  label.textContent = text;
}

function showScreen(id) {
  [splash, arView, errorScreen].forEach(s => s.classList.remove('active'));
  document.getElementById(id).classList.add('active');
}

function showSplash() {
  stopCamera();
  destroyRenderer();
  arCanvas.removeEventListener('click', onTapFallback);
  arView.removeEventListener('click', onTapFallback);
  scene = null; camera = null; reticleMesh = null; cubes = [];
  cubeCount = 0;
  surfaceDetected = false;
  showScreen('splash');
  scanOverlay.classList.remove('hidden');
}

function showError(msg) {
  errorMsg.textContent = msg;
  showScreen('errorScreen');
}

// ── BUTTON EVENTS ─────────────────────────────────────────────────────────────
btnStart.addEventListener('click', async () => {
  showScreen('arView');
  if (mode === 'webxr') {
    await startWebXR();
  } else {
    await startFallback();
  }
});

btnReset.addEventListener('click', resetScene);

btnExit.addEventListener('click', () => {
  if (xrSession) {
    xrSession.end(); // triggers onXREnd
  } else {
    showSplash();
  }
});

btnRetry.addEventListener('click', () => {
  showScreen('splash');
  checkCapabilities();
});

// ── INIT ──────────────────────────────────────────────────────────────────────
checkCapabilities();
