import './style.css';
import * as THREE from 'three';

// ELEMENTS
const splash      = document.getElementById('splash');
const arView      = document.getElementById('arView');
const errorScreen = document.getElementById('errorScreen');
const arCanvas    = document.getElementById('arCanvas');
const camVideo    = document.getElementById('camVideo');
const capWebXR    = document.getElementById('capWebXR');
const capCamera   = document.getElementById('capCamera');
const capHitTest  = document.getElementById('capHitTest');
const btnStart    = document.getElementById('btnStart');
const btnReset    = document.getElementById('btnReset');
const btnExit     = document.getElementById('btnExit');
const btnRetry    = document.getElementById('btnRetry');
const statusMode  = document.getElementById('statusMode');
const modeLabel   = document.getElementById('modeLabel');
const statusSurface = document.getElementById('statusSurface');
const surfaceLabel  = document.getElementById('surfaceLabel');
const objCount    = document.getElementById('objCount');
const crosshair   = document.getElementById('crosshair');
const tapHint     = document.getElementById('tapHint');
const scanOverlay = document.getElementById('scanOverlay');
const errorMsg    = document.getElementById('errorMsg');
const hintText    = document.getElementById('hintText');

// STATE
let mode = 'none';
let xrSession = null, xrRefSpace = null, xrHitTestSource = null, xrViewerSpace = null;
let cubeCount = 0, surfaceDetected = false;
let renderer, scene, camera, reticleMesh;
let cubes = [];

// CAPABILITY CHECK
async function checkCapabilities() {
  const hasWebXR = 'xr' in navigator;
  let hasAR = false;
  if (hasWebXR) {
    try { hasAR = await navigator.xr.isSessionSupported('immersive-ar'); } catch(e) {}
  }
  setCapStatus(capWebXR, hasAR ? 'ok' : 'fail', hasAR ? 'WebXR AR supported' : 'WebXR AR not available');

  let hasCamera = false;
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    hasCamera = devices.some(d => d.kind === 'videoinput');
  } catch(e) {}
  setCapStatus(capCamera, hasCamera ? 'ok' : 'fail', hasCamera ? 'Camera available' : 'No camera found');

  const hitNote = hasAR ? 'Surface hit-test ready' : 'Tap-to-place fallback mode';
  setCapStatus(capHitTest, hasAR ? 'ok' : 'warn', hitNote);

  if (!hasCamera) { hintText.textContent = 'Camera access required.'; return; }

  mode = hasAR ? 'webxr' : 'fallback';
  btnStart.disabled = false;
  hintText.textContent = hasAR ? 'Tap START AR to begin WebXR session' : 'Tap START AR for camera overlay mode';
}

function setCapStatus(el, status, label) {
  el.className = 'cap-item ' + status;
  el.querySelector('.cap-icon').textContent = status === 'ok' ? '✓' : status === 'fail' ? '✗' : '!';
  el.querySelector('span:last-child').textContent = label;
}

// THREE.JS SETUP
function initThree() {
  renderer = new THREE.WebGLRenderer({ canvas: arCanvas, alpha: true, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.xr.enabled = true;
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(70, window.innerWidth / window.innerHeight, 0.01, 100);
  camera.position.set(0, 1.6, 0);
  scene.add(new THREE.AmbientLight(0x004466, 0.5));
  const dir = new THREE.DirectionalLight(0x00d4ff, 0.8);
  dir.position.set(1, 3, 2);
  scene.add(dir);
  reticleMesh = buildReticle();
  reticleMesh.visible = false;
  scene.add(reticleMesh);
  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });
}

function buildReticle() {
  const group = new THREE.Group();
  const ringGeo = new THREE.RingGeometry(0.12, 0.15, 32);
  ringGeo.rotateX(-Math.PI / 2);
  group.add(new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: 0x00d4ff, side: THREE.DoubleSide, transparent: true, opacity: 0.8 })));
  const dotMat = new THREE.MeshBasicMaterial({ color: 0x00d4ff });
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
    if (!i && !j) continue;
    const dot = new THREE.Mesh(new THREE.CircleGeometry(0.005, 8), dotMat);
    dot.rotation.x = -Math.PI / 2;
    dot.position.set(i * 0.06, 0.001, j * 0.06);
    group.add(dot);
  }
  const cMat = new THREE.LineBasicMaterial({ color: 0x00ff88 });
  group.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(-0.06,0.001,0),new THREE.Vector3(0.06,0.001,0)]), cMat));
  group.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0,0.001,-0.06),new THREE.Vector3(0,0.001,0.06)]), cMat));
  return group;
}

function buildWireframeCube() {
  const size = 1;
  const group = new THREE.Group();
  const geo = new THREE.BoxGeometry(size, size, size);
  const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geo), new THREE.LineBasicMaterial({ color: 0x00d4ff, transparent: true, opacity: 0.9 }));
  group.add(edges);
  const gridMat = new THREE.LineBasicMaterial({ color: 0x0055aa, transparent: true, opacity: 0.35 });
  const divs = 4, step = size / divs, h = size / 2;
  for (let i = 1; i < divs; i++) {
    const o = -h + i * step;
    [[[-h,o,h],[h,o,h]],[[-h,o,-h],[h,o,-h]],[[o,-h,h],[o,h,h]],[[o,-h,-h],[o,h,-h]],
     [[-h,o,-h],[-h,o,h]],[[h,o,-h],[h,o,h]],[[-h,-h,o],[-h,h,o]],[[h,-h,o],[h,h,o]],
     [[-h,h,o],[h,h,o]],[[-h,-h,o],[h,-h,o]],[[o,h,-h],[o,h,h]],[[o,-h,-h],[o,-h,h]]
    ].forEach(([a,b]) => group.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(...a),new THREE.Vector3(...b)]), gridMat)));
  }
  group.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0x001133, transparent: true, opacity: 0.07, side: THREE.DoubleSide })));
  const cMat2 = new THREE.MeshBasicMaterial({ color: 0x00d4ff });
  [[-h,-h,-h],[-h,-h,h],[-h,h,-h],[-h,h,h],[h,-h,-h],[h,-h,h],[h,h,-h],[h,h,h]].forEach(([x,y,z]) => {
    const c = new THREE.Mesh(new THREE.SphereGeometry(0.025, 8, 8), cMat2);
    c.position.set(x, y, z);
    group.add(c);
  });
  return group;
}

// WEBXR
async function startWebXR() {
  try {
    const sessionInit = {
      requiredFeatures: ['local'],
      optionalFeatures: ['hit-test', 'dom-overlay'],
      domOverlay: { root: document.getElementById('app') }
    };
    xrSession = await navigator.xr.requestSession('immersive-ar', sessionInit);
    renderer.xr.setReferenceSpaceType('local');
    await renderer.xr.setSession(xrSession);
    xrRefSpace = await xrSession.requestReferenceSpace('local');
    xrViewerSpace = await xrSession.requestReferenceSpace('viewer');
    try {
      xrHitTestSource = await xrSession.requestHitTestSource({ space: xrViewerSpace });
      setStatus(statusSurface, surfaceLabel, 'warn', 'SCANNING...');
    } catch(e) { setStatus(statusSurface, surfaceLabel, 'warn', 'NO HIT TEST'); }
    xrSession.addEventListener('end', onXREnd);
    setStatus(statusMode, modeLabel, 'active', 'WEBXR AR');
    arCanvas.addEventListener('click', onTapPlace);
    renderer.setAnimationLoop(renderXR);
  } catch(e) {
    console.error('WebXR error:', e);
    setTimeout(() => startFallback(), 100);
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
        const m = pose.transform.matrix;
        reticleMesh.position.set(m[12], m[13], m[14]);
        const rm = new THREE.Matrix4().fromArray(m);
        reticleMesh.quaternion.setFromRotationMatrix(rm);
        if (!surfaceDetected) {
          surfaceDetected = true;
          setStatus(statusSurface, surfaceLabel, 'active', 'SURFACE LOCKED');
          scanOverlay.classList.add('hidden');
          crosshair.classList.add('hidden');
        }
      }
    } else {
      reticleMesh.visible = false;
    }
  }
  renderer.render(scene, camera);
}

function onTapPlace() {
  if (!reticleMesh.visible) return;
  placeCube(reticleMesh.position.clone(), reticleMesh.quaternion.clone());
}

function onXREnd() {
  xrHitTestSource?.cancel();
  xrHitTestSource = null; xrSession = null;
  renderer.setAnimationLoop(null);
  showSplash();
}

// FALLBACK MODE
async function startFallback() {
  mode = 'fallback';
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
      audio: false
    });
    camVideo.srcObject = stream;
    camVideo.classList.add('active');
    setStatus(statusMode, modeLabel, 'warn', 'CAMERA MODE');
    setStatus(statusSurface, surfaceLabel, 'warn', 'TAP TO PLACE');
    scanOverlay.classList.add('hidden');
    camera.position.set(0, 0, 4);
    camera.lookAt(0, 0, 0);
    surfaceDetected = true;
    arCanvas.addEventListener('click', onTapFallback);
    renderer.setAnimationLoop(renderFallback);
  } catch(e) { showError('Camera denied: ' + e.message); }
}

let ft = 0;
function renderFallback(time) {
  ft = time * 0.001;
  cubes.forEach((c, i) => { c.rotation.y = Math.sin(ft * 0.4 + i * 1.2) * 0.25; });
  renderer.render(scene, camera);
}

function onTapFallback(e) {
  const x = ((e.clientX / window.innerWidth) - 0.5) * 5;
  const y = -((e.clientY / window.innerHeight) - 0.5) * 4;
  placeCube(new THREE.Vector3(x, y - 0.5, -4), new THREE.Quaternion());
}

// CUBE PLACEMENT
function placeCube(position, quaternion) {
  const cube = buildWireframeCube();
  cube.position.copy(position);
  cube.position.y += 0.5;
  if (quaternion) cube.quaternion.copy(quaternion);
  cube.scale.setScalar(0.01);
  scene.add(cube);
  cubes.push(cube);
  objCount.textContent = ++cubeCount;
  let t = 0;
  const grow = () => { t = Math.min(t + 0.06, 1); cube.scale.setScalar(easeOut(t)); if (t < 1) requestAnimationFrame(grow); };
  requestAnimationFrame(grow);
}
const easeOut = t => 1 - Math.pow(1 - t, 3);

function resetScene() {
  cubes.forEach(c => scene.remove(c));
  cubes = []; cubeCount = 0; objCount.textContent = '0';
}

// UI
function setStatus(pill, label, cls, text) {
  pill.className = 'status-pill ' + cls;
  label.textContent = text;
}

function showScreen(id) {
  [splash, arView, errorScreen].forEach(s => s.classList.remove('active'));
  document.getElementById(id).classList.add('active');
}

function showSplash() {
  showScreen('splash');
  renderer?.setAnimationLoop(null);
  camVideo.srcObject?.getTracks().forEach(t => t.stop());
  camVideo.classList.remove('active');
  arCanvas.removeEventListener('click', onTapPlace);
  arCanvas.removeEventListener('click', onTapFallback);
  resetScene();
  surfaceDetected = false;
  scanOverlay.classList.remove('hidden');
  crosshair.classList.remove('hidden');
  if (reticleMesh) reticleMesh.visible = false;
}

function showError(msg) { errorMsg.textContent = msg; showScreen('errorScreen'); }

// EVENTS
btnStart.addEventListener('click', async () => {
  showScreen('arView');
  if (mode === 'webxr') await startWebXR(); else await startFallback();
});
btnReset.addEventListener('click', resetScene);
btnExit.addEventListener('click', () => {
  if (xrSession) xrSession.end();
  else { renderer.setAnimationLoop(null); camVideo.srcObject?.getTracks().forEach(t => t.stop()); camVideo.classList.remove('active'); showSplash(); }
});
btnRetry.addEventListener('click', () => { showScreen('splash'); checkCapabilities(); });

// INIT
initThree();
checkCapabilities();
