import './style.css';
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { FXAAShader } from 'three/addons/shaders/FXAAShader.js';
import area from '../area.config.json';
import { clipPolyline, makeProjector } from './geom.js';
import { makeTerrain, terrainDetailFromBin, terrainFromBin } from './terrain.js';
import { addBlocker, buildCity, cameraDistance, makeNameSprite, makeRoadHeightIndex, nightGlow, setReliefFacades, sinkRiverChannel, walkBlocked, walkHeight } from './city.js';
import { fetchBytes, fileLabel, loadOptionalJson, parseJson } from './load.js';
import { hudRects, updateLabels } from './labels.js';
import { collectMapGeometry, createOverview } from './overview.js';
import { createPlaces } from './places.js';
import { addJednoUstiMark, addStreetFurniture, addTrolleys } from './furniture.js';
import { addSignatureBridges, nearestWalkDeck, seatRoadsToDecks } from './bridges.js';
import { placeQuayRibbon } from './quay.js';
import { addHeroBuildings } from './landmarks.js';
import { createFacadeRelief } from './facade-relief.js';
import { addCableCar } from './cable.js';
import { createDaylight, fetchAirQuality, fetchWeather } from './daylight.js';
import { createAmbience } from './ambience.js';
import { createGame } from './game.js';
import { makeSceneTextures } from './surfaces.js';
import { makePerson, posePerson } from './character.js';
import { addTraffic, carBlocks } from './traffic.js';
import { addLooseProps, createWalker, stepWalker } from './physics.js';

const canvas = document.querySelector('#view');
const titleEl = document.querySelector('#title');
const statusEl = document.querySelector('#status');
const hintEl = document.querySelector('#hint');
const whereEl = document.querySelector('#where');
const clockEl = document.querySelector('#clock');
const actionsEl = document.querySelector('#actions');
titleEl.textContent = area.title || 'Model Ústí — centrum';
document.title = titleEl.textContent;

const coarseQuery = window.matchMedia('(pointer: coarse), (max-width: 900px)');
let coarse = coarseQuery.matches;
coarseQuery.addEventListener('change', () => {
  coarse = coarseQuery.matches;
});

const PRESETS = {
  low: { dpr: 1, shadows: false, labels: 170, trees: 0.45, furniture: 0.55, rain: false, lamps: false, fxaa: false },
  // Soft shadows on medium match the street-grounded look of modest browser city worlds.
  medium: { dpr: 1.45, shadows: true, labels: 260, trees: 0.8, furniture: 1, rain: false, lamps: true, fxaa: true },
  high: { dpr: 1.75, shadows: true, labels: 360, trees: 1, furniture: 1, rain: true, lamps: true, fxaa: true },
};
const weak = (navigator.deviceMemory || 8) <= 4 || (navigator.hardwareConcurrency || 8) <= 4;
const shotParams = new URLSearchParams(location.search);
let quality = shotParams.get('q') || (coarseQuery.matches || weak ? 'low' : 'medium');
const shotMode = shotParams.has('shot');
const shotLookQuery = shotParams.get('look') || '';
const shotAlt = Number(shotParams.get('alt')) || 16;
const forceNight = shotParams.has('night');
if (shotMode) localStorage.setItem('usti-help-seen', '1');

let renderer = null;
try {
  renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: quality !== 'low',
    powerPreference: quality === 'low' ? 'low-power' : 'high-performance',
    preserveDrawingBuffer: true,
  });
  if (!renderer.getContext()) throw new Error('no-context');
} catch {
  renderer = null;
}

const glFail = document.querySelector('#gl-fail');
if (!renderer) {
  glFail.hidden = false;
  document.querySelector('#enter').disabled = true;
  document.querySelector('#game-start').disabled = true;
  document.querySelector('#tour-start').disabled = true;
  throw new Error('WebGL není k dispozici.');
}

renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, PRESETS[quality].dpr));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.04;
renderer.setClearColor(0x6ea4cc, 1);
renderer.shadowMap.enabled = PRESETS[quality].shadows;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
const pmrem = new THREE.PMREMGenerator(renderer);
const envScene = new THREE.Scene();
envScene.add(new THREE.HemisphereLight(0xe8f2fa, 0x6d735c, 1.15));
envScene.add(new THREE.Mesh(
  new THREE.SphereGeometry(12, 20, 14),
  new THREE.MeshBasicMaterial({ color: 0x8eb6d4, side: THREE.BackSide }),
));
scene.environment = pmrem.fromScene(envScene, 0.03).texture;
scene.environmentIntensity = 0.26;
pmrem.dispose();
// Street-scale haze: distant blocks soften without hiding the whole centrum.
scene.fog = new THREE.Fog(0xb7d0e4, 180, 1560);
const hemi = new THREE.HemisphereLight(0xd5e4f0, 0x5c584c, 0.46);
scene.add(hemi);
const view = new THREE.Group();
view.name = 'view';
view.scale.x = -1;
scene.add(view);
const sun = new THREE.DirectionalLight(0xffe2b8, 2.85);
const fill = new THREE.DirectionalLight(0xc5d6e8, 0.26);
fill.position.set(40, 30, -50);
scene.add(fill);
sun.position.set(-460, 780, 240);
// Lights stay in scene space. The view group mirrors X, and a mirrored light breaks the shadow camera.
scene.add(sun);
scene.add(sun.target);

const sky = new THREE.Mesh(
  new THREE.SphereGeometry(5200, 28, 18),
  new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    toneMapped: false,
    uniforms: {
      // Pale midday blue with bleached horizon — readable, not postcard-saturated.
      top: { value: new THREE.Color(0x1c62b0) },
      horizon: { value: new THREE.Color(0x9ec4e0) },
      cloud: { value: 0 },
      night: { value: 0 },
      season: { value: 0 },
      sunDir: { value: new THREE.Vector3(0.35, 0.72, 0.28) },
      time: { value: 0 },
    },
    vertexShader: `
      varying vec3 vPos;
      void main() {
        vPos = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      precision highp float;
      varying vec3 vPos;
      uniform vec3 top;
      uniform vec3 horizon;
      uniform float cloud;
      uniform float night;
      uniform float season;
      uniform vec3 sunDir;
      uniform float time;
      float ign(vec2 p) {
        return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
      }
      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }
      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        float a = hash(i);
        float b = hash(i + vec2(1.0, 0.0));
        float c = hash(i + vec2(0.0, 1.0));
        float d = hash(i + vec2(1.0, 1.0));
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
      }
      void main() {
        vec3 n = normalize(vPos);
        float h = n.y;
        float t = smoothstep(-0.02, 0.55, h);
        float haze = 1.0 - smoothstep(0.0, 0.18, h);
        vec3 day = mix(horizon, top, t);
        day = mix(day, horizon, haze * 0.18);
        vec2 cuv = n.xz / max(0.18, n.y + 0.35) + vec2(time * 0.004, time * 0.002);
        float clouds = noise(cuv * 2.4) * 0.55 + noise(cuv * 5.1) * 0.3 + noise(cuv * 11.0) * 0.15;
        float puff = smoothstep(0.38, 0.66, clouds) * smoothstep(0.04, 0.32, h);
        day = mix(day, vec3(0.96, 0.97, 0.99), puff * (0.48 + cloud * 0.28));
        day = mix(day, vec3(0.58, 0.66, 0.74), puff * 0.16);
        float veil = 0.82 + 0.08 * n.y;
        vec3 overcast = vec3(0.70, 0.75, 0.80) * veil;
        day = mix(day, overcast, cloud * (1.0 - t * 0.28));
        float sunDot = max(dot(n, normalize(sunDir)), 0.0);
        float disk = pow(sunDot, 860.0);
        float glow = pow(sunDot, 7.0);
        day += vec3(1.0, 0.95, 0.76) * disk * 3.1 * (1.0 - night);
        day += vec3(1.0, 0.86, 0.54) * glow * 0.42 * (1.0 - night) * (1.0 - cloud * 0.55);
        vec3 dusk = mix(vec3(0.07, 0.11, 0.2), vec3(0.18, 0.08, 0.05), season);
        vec3 color = mix(day, dusk, night);
        float star = step(0.992, ign(n.xz * 80.0)) * night * (1.0 - cloud);
        color += vec3(0.85, 0.9, 1.0) * star * 0.35;
        color += (ign(gl_FragCoord.xy) - 0.5) / 255.0;
        gl_FragColor = vec4(color, 1.0);
      }
    `,
  }),
);
sky.scale.x = -1;
view.add(sky);

const camera = new THREE.PerspectiveCamera(68, window.innerWidth / window.innerHeight, 0.18, 9000);
const projector = makeProjector(area.bbox);
const player = { x: 0, y: 0, z: 0, yaw: 0, pitch: -0.4, radius: 0.4 };
const keys = new Set();
let camBack = 8.2;
let thirdPerson = true;
let pointerLocked = false;
let walkSpeed = 14.4;
let stickX = 0;
let stickY = 0;
let sprintHeld = false;
let playing = false;
let photoMode = false;
let clean = false;
let helpOpen = false;
let menuOpen = false;
let poiOpen = false;
let realClock = !(shotMode && !forceNight);
let hourShift = shotMode && !forceNight ? -4 : 0;
const WALK_MIN = 1;
const WALK_MAX = 16;

const person = makePerson();
const walker = createWalker();
const blob = new THREE.Mesh(
  new THREE.CircleGeometry(0.38, 14),
  new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.18, depthWrite: false }),
);
blob.rotation.x = -Math.PI / 2;
person.scale.set(-1.06, 1.06, 1.06);
view.add(person, blob);

const clock = new THREE.Clock();
let collision = null;
let terrain = { sample: () => 0, elevMin: 0, elevMax: 0, width: 2, height: 2 };
let labels = [];
let bob = 0;
let gait = 0;
let groundMat = null;
let relief = null;
let waterMat = null;
let lampMat = null;
let poiMarks = [];
let lampLights = [];
let waterPoints = [];
let intro = 0;
let furniture = null;
let parkedCars = [];
let traffic = null;
let loose = null;
let trolleys = null;
let cable = null;
let places = null;
let game = null;
let tokenMark = null;
let overview = null;
let daylight = null;
let finaleOpen = false;
let weather = null;
let airQuality = null;
let goalMark = null;
const ambience = createAmbience();
let hudAt = 0;

  const api = {
  ready: false,
  setLook(name) {
    shotLook = name || '';
  },
  getState() {
    const [lon, lat] = projector.toLonLat(player.x, player.z);
    return { x: player.x, y: player.y, z: player.z, yaw: player.yaw, pitch: player.pitch, lon, lat, camBack, pointerLocked };
  },
  setState(next) {
    let x = Number.isFinite(next.x) ? next.x : player.x;
    let z = Number.isFinite(next.z) ? next.z : player.z;
    if (Number.isFinite(next.lon) && Number.isFinite(next.lat)) {
      const local = projector.toLocal(next.lon, next.lat);
      x = local[0];
      z = local[1];
    }
    placeNear(x, z, next.yaw, next.pitch);
    if (Number.isFinite(next.camBack)) camBack = Math.min(22, Math.max(2.6, next.camBack));
  },
  blocked(x, z, radius = player.radius) {
    return walkHits(x, z, radius);
  },
  sample(x, z) {
    return terrain.sample(x, z);
  },
  pose() {
    return { phase: bob, gait, moving: gait > 0.45 };
  },
};
if (import.meta.env.DEV) {
  window.__usti = api;
}

let composer = null;
let fxaaPass = null;

function resizeComposer() {
  if (!composer) return;
  const w = window.innerWidth;
  const h = window.innerHeight;
  const pr = renderer.getPixelRatio();
  composer.setSize(w, h);
  if (fxaaPass) fxaaPass.material.uniforms.resolution.value.set(1 / (w * pr), 1 / (h * pr));
}

function setupComposer(enabled) {
  if (!enabled) {
    composer = null;
    fxaaPass = null;
    return;
  }
  if (composer) {
    resizeComposer();
    return;
  }
  composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  fxaaPass = new ShaderPass(FXAAShader);
  composer.addPass(fxaaPass);
  composer.addPass(new OutputPass());
  resizeComposer();
}

function resize() {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, PRESETS[quality].dpr));
  renderer.setSize(window.innerWidth, window.innerHeight);
  resizeComposer();
}
window.addEventListener('resize', resize);

function typing(event) {
  const tag = event.target?.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
}

function overlayBlocks() {
  return helpOpen || menuOpen || overview?.isOpen() || finaleOpen;
}

window.addEventListener('keydown', (event) => {
  if (typing(event)) return;
  keys.add(event.code);
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(event.code)) event.preventDefault();
  if (!playing) return;
  if (event.code === 'Escape' && document.pointerLockElement) return;
  if (event.code === 'Escape') {
    if (photoMode) setPhoto(false);
    else if (poiOpen) closePoi();
    else if (menuOpen) closeMenu();
    else if (helpOpen) closeHelp();
    else if (finaleOpen) closeFinale();
    else if (overview?.isOpen()) overview.setOpen(false);
    return;
  }
  if (helpOpen || menuOpen) return;
  if (event.key === '?' || (event.code === 'Tab' && !overview?.isOpen())) {
    event.preventDefault();
    openHelp();
    return;
  }
  if (event.code === 'KeyM') {
    event.preventDefault();
    overview?.toggle();
    if (overview?.isOpen()) document.exitPointerLock();
  } else if (event.code === 'KeyE') {
    if (overview?.isOpen()) overview.setOpen(false);
    openNearbyPoi();
  }
  else if (event.code === 'KeyG') cycleQuality();
  else if (event.code === 'KeyV') setThirdPerson(!thirdPerson);
  else if (event.code === 'KeyH') setClean(!clean);
  else if (event.code === 'KeyP') setPhoto(!photoMode);
  else if (event.code === 'Space') {
    if (overview?.isOpen()) overview.centerOnPlayer();
    else whereEl.classList.add('flash');
  } else if (event.code === 'Slash') {
    overview?.setOpen(true);
    overview?.focusSearch();
    document.exitPointerLock();
  }
});
window.addEventListener('keyup', (event) => keys.delete(event.code));
window.addEventListener('blur', () => keys.clear());

let lastPointer = 'mouse';
canvas.addEventListener('click', () => {
  if (!playing || lastPointer === 'touch' || overlayBlocks() || photoMode) return;
  if (document.pointerLockElement !== canvas) canvas.requestPointerLock();
});
document.addEventListener('pointerlockchange', () => {
  pointerLocked = document.pointerLockElement === canvas;
  if (playing) setStatus(pointerLocked);
});
document.addEventListener('mousemove', (event) => {
  if (document.pointerLockElement !== canvas) return;
  player.yaw += event.movementX * 0.0022;
  player.pitch -= event.movementY * 0.0018;
  player.pitch = Math.max(-1.05, Math.min(0.85, player.pitch));
});
canvas.addEventListener('wheel', (event) => {
  if (!playing || overview?.isOpen()) return;
  event.preventDefault();
  if (photoMode) {
    camera.fov = Math.min(78, Math.max(32, camera.fov + Math.sign(event.deltaY) * 1.6));
    camera.updateProjectionMatrix();
    return;
  }
  camBack = Math.min(22, Math.max(2.6, camBack + Math.sign(event.deltaY) * 0.7));
}, { passive: false });

const stickEl = document.querySelector('#stick');
const knobEl = document.querySelector('#stick-knob');
const speedRange = document.querySelector('#speed-range');
const speedValue = document.querySelector('#speed-value');
const STICK_RADIUS = 46;
let stickPointer = null;
let lookPointer = null;
let lookLastX = 0;
let lookLastY = 0;
const touches = new Map();
let pinchDist = 0;

function formatSpeed(value) {
  return `${value.toFixed(1).replace('.', ',')} m/s`;
}

function setWalkSpeed(value) {
  walkSpeed = Math.min(WALK_MAX, Math.max(WALK_MIN, value));
  speedValue.textContent = formatSpeed(walkSpeed);
  speedRange.value = String(walkSpeed);
}

speedRange.addEventListener('input', () => setWalkSpeed(Number(speedRange.value)));

function placeKnob(clientX, clientY) {
  const rect = stickEl.getBoundingClientRect();
  const dx = clientX - (rect.left + rect.width / 2);
  const dy = clientY - (rect.top + rect.height / 2);
  const len = Math.hypot(dx, dy) || 1;
  const reach = Math.min(STICK_RADIUS, len);
  const nx = (dx / len) * reach;
  const ny = (dy / len) * reach;
  knobEl.style.transform = `translate(${nx}px, ${ny}px)`;
  stickX = nx / STICK_RADIUS;
  stickY = ny / STICK_RADIUS;
}

function releaseStick() {
  stickPointer = null;
  stickX = 0;
  stickY = 0;
  knobEl.style.transform = 'translate(0px, 0px)';
}

stickEl.addEventListener('pointerdown', (event) => {
  lastPointer = event.pointerType;
  stickPointer = event.pointerId;
  try { stickEl.setPointerCapture(event.pointerId); } catch { /* gone */ }
  placeKnob(event.clientX, event.clientY);
  event.preventDefault();
});
stickEl.addEventListener('pointermove', (event) => {
  if (event.pointerId !== stickPointer) return;
  placeKnob(event.clientX, event.clientY);
});
stickEl.addEventListener('pointerup', (event) => {
  if (event.pointerId !== stickPointer) return;
  releaseStick();
});
stickEl.addEventListener('pointercancel', (event) => {
  if (event.pointerId !== stickPointer) return;
  releaseStick();
});

const sprintBtn = document.querySelector('#sprint');
function holdSprint(event) {
  sprintHeld = true;
  event.preventDefault();
}
function dropSprint() {
  sprintHeld = false;
}
sprintBtn.addEventListener('pointerdown', holdSprint);
sprintBtn.addEventListener('pointerup', dropSprint);
sprintBtn.addEventListener('pointercancel', dropSprint);
sprintBtn.addEventListener('pointerleave', dropSprint);

canvas.addEventListener('pointerdown', (event) => {
  lastPointer = event.pointerType;
  if (event.pointerType === 'mouse' || event.target !== canvas) return;
  touches.set(event.pointerId, { x: event.clientX, y: event.clientY });
  if (touches.size >= 2) {
    const [a, b] = [...touches.values()];
    pinchDist = Math.hypot(a.x - b.x, a.y - b.y) || 1;
    lookPointer = null;
    return;
  }
  lookPointer = event.pointerId;
  lookLastX = event.clientX;
  lookLastY = event.clientY;
  try { canvas.setPointerCapture(event.pointerId); } catch { /* gone */ }
});
canvas.addEventListener('pointermove', (event) => {
  if (touches.has(event.pointerId)) touches.set(event.pointerId, { x: event.clientX, y: event.clientY });
  if (touches.size >= 2) {
    const [a, b] = [...touches.values()];
    const dist = Math.hypot(a.x - b.x, a.y - b.y) || 1;
    camBack = Math.min(22, Math.max(2.6, camBack * (pinchDist / dist)));
    pinchDist = dist;
    return;
  }
  if (event.pointerId !== lookPointer) return;
  const dx = event.clientX - lookLastX;
  const dy = event.clientY - lookLastY;
  lookLastX = event.clientX;
  lookLastY = event.clientY;
  player.yaw += dx * 0.0022;
  player.pitch -= dy * 0.0018;
  player.pitch = Math.max(-1.05, Math.min(0.85, player.pitch));
});
function endLook(event) {
  touches.delete(event.pointerId);
  if (event.pointerId !== lookPointer) return;
  lookPointer = null;
}
canvas.addEventListener('pointerup', endLook);
canvas.addEventListener('pointercancel', endLook);
canvas.addEventListener('webglcontextlost', (event) => {
  event.preventDefault();
  playing = false;
  glFail.hidden = false;
  document.body.classList.remove('playing');
});

function setStatus(locked) {
  if (!playing) return;
  statusEl.textContent = coarse || locked ? '' : 'Klikněte do obrazu pro rozhlížení myší.';
}

function placeNear(x, z, yaw, pitch) {
  walker.vx = 0;
  walker.vz = 0;
  if (!collision) return false;
  let nx = null;
  let nz = null;
  if (!walkBlocked(collision, x, z, player.radius)) {
    nx = x;
    nz = z;
  } else {
    const snap = nearestWalkDeck(collision.decks, x, z, 42);
    if (snap) {
      for (let ring = 0; ring <= 12 && nx == null; ring += 1.4) {
        for (let a = 0; a < 16; a++) {
          const px = snap.cx + Math.cos((a / 16) * Math.PI * 2) * ring;
          const pz = snap.cz + Math.sin((a / 16) * Math.PI * 2) * ring;
          if (!walkBlocked(collision, px, pz, player.radius)) {
            nx = px;
            nz = pz;
            break;
          }
        }
      }
    }
    for (let ring = 1.6; ring <= 72 && nx == null; ring += 1.6) {
      for (let a = 0; a < 22; a++) {
        const px = x + Math.cos((a / 22) * Math.PI * 2) * ring;
        const pz = z + Math.sin((a / 22) * Math.PI * 2) * ring;
        if (!walkBlocked(collision, px, pz, player.radius)) {
          nx = px;
          nz = pz;
          break;
        }
      }
    }
  }
  if (nx == null) return false;
  player.x = nx;
  player.z = nz;
  player.y = walkHeight(collision, player.x, player.z, terrain.sample(player.x, player.z));
  if (Number.isFinite(yaw)) player.yaw = yaw;
  if (Number.isFinite(pitch)) player.pitch = Math.max(-1.05, Math.min(0.85, pitch));
  return true;
}

function yawAlongDeck(deck, towardNorth = true) {
  let tx = deck.tx || 0;
  let tz = deck.tz || 0;
  if (Math.hypot(tx, tz) < 0.05) {
    const dx = deck.maxX - deck.minX;
    const dz = deck.maxZ - deck.minZ;
    tx = dx >= dz ? 1 : 0;
    tz = dx >= dz ? 0 : 1;
  }
  if (towardNorth && tz < 0) {
    tx = -tx;
    tz = -tz;
  }
  return Math.atan2(-tx, -tz);
}

function faceMarianDeck() {
  const named = (collision.decks || []).find((deck) => deck.name === 'marian' && deck.walk);
  const deck = named || nearestWalkDeck(collision.decks, player.x, player.z, 160)?.deck;
  if (!deck) return;
  let north = null;
  let south = null;
  for (const p of deck.outer || []) {
    if (!north || p[1] > north[1]) north = p;
    if (!south || p[1] < south[1]) south = p;
  }
  const cx = (deck.minX + deck.maxX) / 2;
  const cz = (deck.minZ + deck.maxZ) / 2;
  if (north && south) {
    player.x = north[0] * 0.42 + south[0] * 0.58;
    player.z = north[1] * 0.42 + south[1] * 0.58;
  } else {
    player.x = cx;
    player.z = cz;
  }
  player.y = walkHeight(collision, player.x, player.z, terrain.sample(player.x, player.z));
  if (north) player.yaw = Math.atan2(-(north[0] - player.x), -(north[1] - player.z));
  else player.yaw = yawAlongDeck(deck, true);
  player.pitch = -0.1;
  shotLook = 'marian';
}

function frameQuayJoin() {
  const deck = (collision.decks || []).find((item) => item.name === 'marian');
  if (!deck) return false;
  let end = deck.ends?.slice().sort((a, b) => b.z - a.z)[0];
  if (!end) {
    const cx = (deck.minX + deck.maxX) / 2;
    end = { x: cx, z: deck.maxZ, tx: 0, tz: 1, nx: 1, nz: 0, y: deck.y, half: 8 };
  }
  const cx = (deck.minX + deck.maxX) / 2;
  const cz = (deck.minZ + deck.maxZ) / 2;
  const waterY = collision.waterY ?? 0.9;
  let stand = null;
  for (const chain of collision.quayChains || []) {
    for (const p of chain.pts || []) {
      const d = Math.hypot(p[0] - end.x, p[1] - end.z);
      if (d < 8 || d > 36) continue;
      if (terrain.sample(p[0], p[1]) < waterY + 1.6) continue;
      if (!stand || d < stand.d) stand = { x: p[0], z: p[1], d };
    }
  }
  if (shotLookQuery === 'down') {
    player.x = end.x + (end.tx || 0) * 3;
    player.z = end.z + (end.tz || 0) * 3;
  } else if (stand) {
    player.x = stand.x;
    player.z = stand.z;
  } else {
    player.x = end.x + (end.tx || 0) * 10;
    player.z = end.z + (end.tz || 0) * 10;
  }
  player.yaw = Math.atan2(-(cx - player.x), -(cz - player.z));
  player.pitch = -0.12;
  player.y = Number.isFinite(end.y) ? end.y : deck.y;
  shotLook = 'join';
  return true;
}

function goHome() {
  if (!api.start) return;
  placeNear(api.start.x, api.start.z, api.start.yaw, -0.4);
  overview?.centerOnPlayer();
}

function climbLookout() {
  const [x, z] = projector.toLocal(14.03980, 50.65540);
  placeNear(x, z, 3.20, -0.15);
  camBack = 6.2;
  closePoi();
}

function walkHits(x, z, radius = player.radius) {
  if (collision && walkBlocked(collision, x, z, radius)) return true;
  if (traffic && carBlocks(traffic.cars, x, z, radius)) return true;
  if (parkedCars.length && carBlocks(parkedCars, x, z, radius)) return true;
  if (loose?.blocks(x, z, radius)) return true;
  return false;
}

function tryMove(dx, dz) {
  if (!collision) return { x: false, z: false };
  const dist = Math.hypot(dx, dz);
  const steps = Math.max(1, Math.ceil(dist / 0.28));
  let movedX = false;
  let movedZ = false;
  for (let i = 0; i < steps; i++) {
    const sx = dx / steps;
    const sz = dz / steps;
    const nx = player.x + sx;
    const nz = player.z + sz;
    if (!walkHits(nx, nz, player.radius)) {
      player.x = nx;
      player.z = nz;
      movedX = true;
      movedZ = true;
      continue;
    }
    if (!walkHits(nx, player.z, player.radius)) {
      player.x = nx;
      movedX = true;
    } else if (!walkHits(player.x, nz, player.radius)) {
      player.z = nz;
      movedZ = true;
    }
  }
  player.y = walkHeight(collision, player.x, player.z, terrain.sample(player.x, player.z));
  return { x: movedX, z: movedZ };
}


const solePoint = new THREE.Vector3();
function lowestSole() {
  const rig = person.userData.rig;
  rig.leftFoot.getWorldPosition(solePoint);
  let low = solePoint.y - 0.03;
  rig.rightFoot.getWorldPosition(solePoint);
  low = Math.min(low, solePoint.y - 0.03);
  return low;
}

function updatePlayer(dt) {
  let turn = 0;
  if (keys.has('ArrowLeft')) turn -= 1.6 * dt;
  if (keys.has('ArrowRight')) turn += 1.6 * dt;
  player.yaw += turn;
  if (keys.has('ArrowUp')) player.pitch = Math.min(0.85, player.pitch + dt);
  if (keys.has('ArrowDown')) player.pitch = Math.max(-1.05, player.pitch - dt);
  const forwardX = -Math.sin(player.yaw);
  const forwardZ = -Math.cos(player.yaw);
  const rightX = -Math.cos(player.yaw);
  const rightZ = Math.sin(player.yaw);
  let forward = 0;
  let strafe = 0;
  if (keys.has('KeyW')) forward += 1;
  if (keys.has('KeyS')) forward -= 1;
  if (keys.has('KeyD')) strafe += 1;
  if (keys.has('KeyA')) strafe -= 1;
  forward += -stickY;
  strafe += stickX;
  const mag = Math.hypot(forward, strafe);
  const moving = mag > 0.08;
  const fast = keys.has('ShiftLeft') || keys.has('ShiftRight') || sprintHeld;
  if (moving) {
    const scale = mag > 1 ? 1 / mag : 1;
    const mx = forward * scale * forwardX + strafe * scale * rightX;
    const mz = forward * scale * forwardZ + strafe * scale * rightZ;
    const len = Math.hypot(mx, mz) || 1;
    const pace = photoMode ? 0.45 : 1;
    const speed = walkSpeed * (fast ? 2 : 1) * pace * Math.min(1, mag);
    player.vx = walker.vx;
    player.vz = walker.vz;
    stepWalker(walker, (mx / len) * speed, (mz / len) * speed, dt, walkHits, (dx, dz) => tryMove(dx, dz));
    bob += dt * (fast ? 9 : 7.2);
    gait = Math.min(1, gait + dt * 8);
  } else {
    player.vx = walker.vx;
    player.vz = walker.vz;
    stepWalker(walker, 0, 0, dt, walkHits, (dx, dz) => tryMove(dx, dz));
    gait = Math.max(0, gait - dt * 6);
  }
  posePerson(person, Math.sin(bob) * gait, gait);
  person.rotation.y = player.yaw;
  person.position.set(player.x, player.y, player.z);
  person.updateMatrixWorld(true);
  const sole = lowestSole();
  person.position.y += player.y - sole;
  blob.position.set(player.x, player.y + 0.08, player.z);
  blob.visible = thirdPerson;
  sky.position.set(player.x, player.y, player.z);
  ambience.step(moving, fast);
}

function updateCamera() {
  const fx = -Math.sin(player.yaw);
  const fz = -Math.cos(player.yaw);
  const sin = Math.sin(player.pitch);
  const cos = Math.max(0.35, Math.cos(player.pitch));
  const back = thirdPerson ? camBack : 0.42;
  let camX = player.x - fx * back * cos;
  let camZ = player.z - fz * back * cos;
  let camY = player.y + 1.7 + back * 0.16 - sin * back * 0.45;
  if (collision) {
    const allowed = cameraDistance(collision, player.x, player.z, camX, camZ);
    const keep = Math.max(0.35, allowed - 0.35);
    const full = Math.hypot(camX - player.x, camZ - player.z) || 1;
    if (keep < full) {
      const scale = keep / full;
      camX = player.x + (camX - player.x) * scale;
      camZ = player.z + (camZ - player.z) * scale;
      camY = player.y + 1.7 + (camY - player.y - 1.7) * scale;
    }
    person.visible = thirdPerson && keep > 1.55 && !photoMode;
  } else person.visible = thirdPerson && !photoMode;
  if (!thirdPerson || photoMode) person.visible = false;
  let floor = walkHeight(collision, camX, camZ, terrain.sample(camX, camZ));
  for (let i = 1; i <= 5; i++) {
    const t = i / 5;
    floor = Math.max(floor, terrain.sample(player.x + (camX - player.x) * t, player.z + (camZ - player.z) * t));
  }
  camY = Math.max(player.y + 1.7, floor + 2.05, camY);
  if (!thirdPerson) camY = player.y + 1.62;
  camera.position.set(-camX, camY, camZ);
  if (shotMode && (shotLook === 'down' || shotLookQuery === 'down')) {
    camera.position.set(-player.x, player.y + (Number.isFinite(shotAlt) && shotAlt > 4 ? shotAlt : 16), player.z);
    camera.lookAt(-player.x, player.y, player.z);
    return;
  }
  if (shotMode && (shotLook === 'join' || shotLookQuery === 'join')) {
    camera.position.set(-(player.x - fx * 11), player.y + 4.8, player.z - fz * 11);
    camera.lookAt(-(player.x + fx * 14), player.y, player.z + fz * 14);
    return;
  }
  if (shotMode && (shotLook === 'logo' || shotLookQuery === 'logo')) {
    camera.position.set(-player.x, player.y + 1.7, player.z);
    const look = api.jednoUsti;
    if (look) camera.lookAt(-look.lookX, look.y + 1.7, look.lookZ);
    else camera.lookAt(-(player.x + fx * 6), player.y + 1.5, player.z + fz * 6);
    return;
  }
  if (shotMode && shotLook === 'marian') {
    camera.lookAt(-(player.x + fx * 36), player.y + 1.55 + sin * 8, player.z + fz * 36);
    return;
  }
  if (shotMode && (shotLook === 'tower' || shotLookQuery === 'tower')) {
    camera.position.set(-(player.x - fx * 42), player.y + 14, player.z - fz * 42);
    camera.lookAt(-(player.x + fx * 4), player.y + 38, player.z + fz * 4);
    return;
  }
  if (shotMode && (shotLook === 'zdar' || shotLookQuery === 'zdar')) {
    camera.position.set(-(player.x - fx * 34), player.y + 10, player.z - fz * 34);
    camera.lookAt(-(player.x + fx * 8), player.y + 14, player.z + fz * 8);
    return;
  }
  if (shotMode) {
    camera.lookAt(-(player.x + fx * 18), player.y + 1.4 + sin * 10, player.z + fz * 18);
    return;
  }
  const lookY = Math.max(player.y + 1.15, terrain.sample(player.x + fx * 9, player.z + fz * 9) + 1.2);
  camera.lookAt(-(player.x + fx * 9), lookY + sin * 2.2, player.z + fz * 9);
}

function applyQuality(level) {
  quality = PRESETS[level] ? level : quality;
  const preset = PRESETS[quality];
  renderer.shadowMap.enabled = preset.shadows;
  sun.castShadow = preset.shadows;
  if (preset.shadows) {
    const mapSize = quality === 'high' ? 2048 : 1536;
    sun.shadow.mapSize.set(mapSize, mapSize);
    sun.shadow.bias = -0.00035;
    sun.shadow.normalBias = 0.035;
    sun.shadow.radius = 2.4;
    const shadowCam = sun.shadow.camera;
    shadowCam.left = -110;
    shadowCam.right = 110;
    shadowCam.top = 110;
    shadowCam.bottom = -110;
    shadowCam.near = 8;
    shadowCam.far = 260;
    shadowCam.updateProjectionMatrix();
  }
  view.traverse((obj) => {
    if (!obj.isMesh) return;
    const street = obj.name === 'asphalt' || obj.name === 'sidewalk' || obj.name === 'plaza' || obj.name === 'parks'
      || obj.name === 'curb' || obj.name === 'markings';
    // Instanced trees/furniture cast too — street shadows are the main grounding cue.
    obj.castShadow = preset.shadows && !obj.userData.noShadow && obj.name !== 'ground' && !street;
    obj.receiveShadow = preset.shadows && !obj.userData.noShadow;
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const mat of mats) {
      if (!mat) continue;
      // The view group mirrors X, so caster winding is reversed. Draw both sides into the shadow map.
      mat.shadowSide = THREE.DoubleSide;
      mat.needsUpdate = true;
    }
  });
  if (api.trees?.trunks) api.trees.trunks.count = Math.max(0, Math.floor(api.trees.trunks.userData.fullCount * preset.trees));
  if (api.trees?.canopy) api.trees.canopy.count = Math.max(0, Math.floor(api.trees.canopy.userData.fullCount * preset.trees));
  if (api.trees?.rings) api.trees.rings.count = Math.max(0, Math.floor(api.trees.rings.userData.fullCount * preset.trees));
  furniture?.setDensity(preset.furniture);
  trolleys?.setEnabled(quality !== 'low');
  traffic?.setEnabled(true);
  setupComposer(preset.fxaa);
  const select = document.querySelector('#quality');
  if (select) select.value = quality;
  resize();
}

function cycleQuality() {
  const order = ['low', 'medium', 'high'];
  applyQuality(order[(order.indexOf(quality) + 1) % order.length]);
  statusEl.textContent = `Kvalita: ${{ low: 'nízká', medium: 'střední', high: 'vysoká' }[quality]}`;
}

function setThirdPerson(next) {
  thirdPerson = next;
  document.querySelector('#view-btn').textContent = thirdPerson ? 'První osoba' : 'Třetí osoba';
}

function setClean(next) {
  clean = next;
  document.body.classList.toggle('clean', clean);
  document.querySelector('#restore').hidden = !clean;
  document.querySelector('#hud-btn').textContent = clean ? 'Zobrazit HUD a popisky' : 'Skrýt HUD a popisky';
}

function setPhoto(next) {
  photoMode = next;
  document.body.classList.toggle('photo', photoMode);
  document.querySelector('#photo-bar').hidden = !photoMode;
  if (!photoMode) document.querySelector('#thirds').hidden = true;
  if (photoMode) {
    document.exitPointerLock();
    closeMenu();
  }
}

function openHelp() {
  helpOpen = true;
  document.querySelector('#help').hidden = false;
  document.exitPointerLock();
}
function closeHelp() {
  helpOpen = false;
  document.querySelector('#help').hidden = true;
  localStorage.setItem('usti-help-seen', '1');
}
function openMenu() {
  menuOpen = true;
  document.querySelector('#menu').hidden = false;
  document.exitPointerLock();
  refreshVisited();
}
function closeMenu() {
  menuOpen = false;
  document.querySelector('#menu').hidden = true;
}

function formatOpeningHours(value) {
  if (!value || typeof value !== 'string') return '';
  if (/oh|https?:|<|>|javascript/i.test(value)) return '';
  if (value.length > 120 || value.length < 3) return '';
  return value;
}

function spawnAtPoi(poi) {
  if (!poi) return false;
  const lon = Number.isFinite(poi.spawnLon) ? poi.spawnLon : poi.lon;
  const lat = Number.isFinite(poi.spawnLat) ? poi.spawnLat : poi.lat;
  const [x, z] = projector.toLocal(lon, lat);
  const yaw = Number.isFinite(poi.spawnYaw) ? poi.spawnYaw : undefined;
  const pitch = Number.isFinite(poi.spawnPitch) ? poi.spawnPitch : -0.18;
  return placeNear(x, z, yaw, pitch);
}

function openPoi(poi, fromTour = false) {
  if (!poi) return;
  if (overview?.isOpen()) overview.setOpen(false);
  poiOpen = true;
  document.querySelector('#poi').hidden = false;
  document.querySelector('#poi-name').textContent = poi.name;
  document.querySelector('#poi-text').textContent = poi.text || '';
  const hours = document.querySelector('#poi-hours');
  if (hours) {
    const shown = formatOpeningHours(poi.opening_hours);
    hours.hidden = !shown;
    hours.textContent = shown ? `Otevírací doba: ${shown}` : '';
  }
  const photo = document.querySelector('#poi-photo');
  if (photo) {
    if (poi.photo) {
      photo.hidden = false;
      photo.querySelector('img').src = poi.photo;
      photo.querySelector('figcaption').textContent = poi.photoCredit || '';
    } else photo.hidden = true;
  }
  const link = document.querySelector('#poi-link');
  if (poi.osm || poi.wikidata) {
    link.hidden = false;
    link.href = poi.osm || poi.wikidata;
    link.textContent = poi.osm ? 'Otevřít na mapě OSM' : 'Wikidata';
  } else link.hidden = true;
  document.querySelector('#poi-lookout').hidden = poi.id !== 'vetruse';
  const touring = Boolean(places?.currentStop());
  const hunting = Boolean(places?.currentHunt());
  document.querySelector('#poi-next').hidden = !(fromTour || touring || hunting);
  document.querySelector('#poi-cancel').hidden = !(touring || hunting);
  if (hunting) document.querySelector('#poi-next').textContent = 'Další zastávka honu';
  else document.querySelector('#poi-next').textContent = 'Další zastávka';
  places?.mark(poi.id);
  refreshVisited();
  document.exitPointerLock();
}
function closePoi() {
  poiOpen = false;
  document.querySelector('#poi').hidden = true;
}
function openNearbyPoi() {
  const poi = places?.nearPoi(player.x, player.z);
  if (poi) openPoi(poi);
}

function refreshVisited() {
  if (!places) return;
  const text = `Navštíveno ${places.visitedCount()} / ${places.total}`;
  document.querySelector('#menu-visited').textContent = text;
  overview?.setVisited(text);
}

function closeFinale() {
  finaleOpen = false;
  const el = document.querySelector('#finale');
  if (el) el.hidden = true;
}

function openFinale(snap) {
  finaleOpen = true;
  const el = document.querySelector('#finale');
  if (!el) return;
  el.hidden = false;
  document.querySelector('#finale-text').textContent = `Skóre ${snap.score}. Splněno ${snap.completed} / ${snap.total}.`;
  document.exitPointerLock();
}

function paintToast(toast) {
  const box = document.querySelector('#toast');
  if (!box) return;
  if (!toast) {
    box.hidden = true;
    return;
  }
  box.hidden = false;
  document.querySelector('#toast-title').textContent = toast.title;
  document.querySelector('#toast-text').textContent = toast.text;
}

function updateQuestHud(now) {
  const panel = document.querySelector('#quest');
  if (!panel || !game) return;
  const snap = game.snapshot(now);
  const playingGame = snap.active && !snap.finished;
  panel.hidden = !playingGame || clean || photoMode;
  paintToast(snap.active || snap.finished ? snap.toast : null);
  if (!playingGame) {
    if (tokenMark) tokenMark.visible = false;
    return;
  }
  const task = snap.task;
  const poi = snap.poi;
  document.querySelector('#quest-kind').textContent = task ? game.kindLabel(task.kind) : 'Hotovo';
  document.querySelector('#quest-title').textContent = task ? task.title : 'Pochůzka dokončena';
  document.querySelector('#quest-hint').textContent = task ? task.hint : '';
  document.querySelector('#quest-score').textContent = `Splněno ${snap.completed} / ${snap.total} · skóre ${snap.score}`;
  const timer = document.querySelector('#quest-timer');
  if (task?.kind === 'timed' && snap.remaining != null) {
    timer.hidden = false;
    timer.textContent = snap.remaining > 0 ? `Zbývá ${Math.ceil(snap.remaining)} s` : 'Čas vypršel, úkol jde ještě splnit';
  } else timer.hidden = true;
  const carry = document.querySelector('#quest-carry');
  if (snap.carrying) {
    carry.hidden = false;
    carry.textContent = `Nesete: ${snap.carrying}`;
  } else carry.hidden = true;
  if (poi) {
    const dx = poi.x - player.x;
    const dz = poi.z - player.z;
    const dist = Math.hypot(dx, dz);
    document.querySelector('#quest-dist').textContent = `${Math.round(dist)} m`;
    const targetYaw = Math.atan2(-dx, -dz);
    let rel = targetYaw - player.yaw;
    while (rel > Math.PI) rel -= Math.PI * 2;
    while (rel < -Math.PI) rel += Math.PI * 2;
    document.querySelector('#quest-arrow').style.transform = `rotate(${(-rel * 180) / Math.PI}deg)`;
  } else document.querySelector('#quest-dist').textContent = '—';
  if (tokenMark) {
    const show = task && (task.kind === 'collect' || task.kind === 'deliver') && poi;
    tokenMark.visible = Boolean(show);
    if (show) {
      const y = terrain.sample(poi.x, poi.z) + 1.15 + Math.sin(now / 240) * 0.12;
      tokenMark.position.set(poi.x, y, poi.z);
      tokenMark.rotation.y = now / 500;
    }
  }
}

function startGame(now = performance.now()) {
  places?.cancelTour();
  places?.cancelHunt();
  closeFinale();
  game?.start(now);
  goHome();
  updateQuestHud(now);
}

function stopGame() {
  game?.stop();
  closeFinale();
  updateQuestHud(performance.now());
}

function refreshWalkHud(now) {
  if (!places || now - hudAt < 180) return;
  hudAt = now;
  whereEl.textContent = places.whereText(player.x, player.z);
  const byWater = waterPoints.some((point) => Math.hypot(point.x - player.x, point.z - player.z) < 42);
  const onHill = player.y > 28;
  ambience.presence(byWater, onHill);
  const near = places.nearPoi(player.x, player.z);
  actionsEl.textContent = coarse
    ? near
      ? 'Žluté tlačítko otevře místo'
      : 'Páčka chodí · tah po obrazu se rozhlíží'
    : ['Chůze WASD', 'Rychle Shift', 'Mapa M', near ? 'Památka E' : 'Nápověda Tab'].join(' · ');
  const arrived = places.noteArrival(player.x, player.z);
  if (arrived) openPoi(arrived.poi, true);
  const hunted = places.noteHunt(player.x, player.z);
  if (hunted) {
    statusEl.textContent = hunted.say;
    openPoi(hunted.poi, false);
  }
  if (game?.isActive()) {
    const result = game.tick(player.x, player.z, now);
    if (result.complete) {
      statusEl.textContent = result.failSoft
        ? `${result.complete.task.title} — čas vypršel, započítáno méně bodů.`
        : `${result.complete.task.title} · +${result.complete.gained}`;
      if (game.snapshot(now).finished) openFinale(game.snapshot(now));
    }
  }
  updateQuestHud(now);
  const gameGoal = game?.isActive() && !game.snapshot(now).finished ? game.currentGoal() : null;
  const goal = gameGoal || places.currentHunt() || places.currentStop();
  if (goalMark) {
    goalMark.visible = Boolean(goal);
    if (goal) {
      const gx = gameGoal ? gameGoal.x : goal.poi.x;
      const gz = gameGoal ? gameGoal.z : goal.poi.z;
      const y = terrain.sample(gx, gz) + 3.1 + Math.sin(now / 280) * 0.15;
      goalMark.position.set(gx, y, gz);
    }
  }
  const [lon, lat] = projector.toLonLat(player.x, player.z);
  const hash = `#${lon.toFixed(5)},${lat.toFixed(5)},${player.yaw.toFixed(2)},${player.pitch.toFixed(2)}`;
  if (location.hash !== hash) history.replaceState(null, '', hash);
}

function readHash() {
  const parts = decodeURIComponent(location.hash.replace(/^#/, '')).split(',').map(Number);
  if (parts.length < 2 || !parts.slice(0, 2).every(Number.isFinite)) return null;
  if (Math.abs(parts[0]) > 180 || Math.abs(parts[1]) > 90) return null;
  return parts;
}

function setProgress(ratio, step) {
  const pct = Math.max(0, Math.min(100, Math.round(ratio * 100)));
  for (const id of ['load-bar', 'start-bar']) {
    const el = document.getElementById(id);
    if (el) el.style.width = `${pct}%`;
  }
  const pctEl = document.getElementById('load-pct');
  if (pctEl) pctEl.textContent = `${pct} %`;
  for (const id of ['load-step', 'start-step']) {
    const el = document.getElementById(id);
    if (el) el.textContent = step;
  }
  document.getElementById('start-progress').hidden = false;
  statusEl.textContent = step;
}

function addGround(texture, grid) {
  const { minX, maxX, minZ, maxZ } = projector;
  const cols = grid.width;
  const rows = grid.height;
  const cellCols = cols - 1;
  const cellRows = rows - 1;
  const refined = new Uint8Array(cellCols * cellRows);
  const at = (c, r) => {
    const xn = c / cellCols;
    const zn = 1 - r / cellRows;
    return [minX + xn * (maxX - minX), minZ + zn * (maxZ - minZ), xn, zn];
  };
  for (let r = 0; r < cellRows; r++) {
    for (let c = 0; c < cellCols; c++) {
      let hot = grid.weight(at(c + 0.5, r + 0.5)[0], at(c + 0.5, r + 0.5)[1]) > 0.35;
      if (!hot) {
        for (const [cc, rr] of [[c, r], [c + 1, r], [c, r + 1], [c + 1, r + 1]]) {
          const [x, z] = at(cc, rr);
          if (grid.weight(x, z) > 0.35) hot = true;
        }
      }
      if (hot) refined[r * cellCols + c] = 1;
    }
  }
  const on = (r, c) => r >= 0 && c >= 0 && r < cellRows && c < cellCols && refined[r * cellCols + c] === 1;
  const positions = [];
  const uvs = [];
  const colors = [];
  const indices = [];
  const indexOf = new Map();
  const vert = (key, x, z, xn, zn) => {
    let index = indexOf.get(key);
    if (index == null) {
      index = positions.length / 3;
      indexOf.set(key, index);
      const y = grid.sample(x, z);
      positions.push(x, y, z);
      uvs.push(x * 0.46, z * 0.46);
      const n = Math.sin(x * 0.041) * Math.cos(z * 0.037);
      const hill = Math.min(1, Math.max(0, (y - 138) / 90));
      colors.push(0.92 + n * 0.05 + hill * 0.03, 0.96 + n * 0.04, 0.78 + n * 0.03);
    }
    return index;
  };
  const corner = (c, r) => {
    const [x, z, xn, zn] = at(c, r);
    return vert(`g:${c}:${r}`, x, z, xn, zn);
  };
  const mid = (key, c0, r0, c1, r1) => {
    const [x0, z0, u0, v0] = at(c0, r0);
    const [x1, z1, u1, v1] = at(c1, r1);
    return vert(key, (x0 + x1) / 2, (z0 + z1) / 2, (u0 + u1) / 2, (v0 + v1) / 2);
  };
  for (let r = 0; r < cellRows; r++) {
    for (let c = 0; c < cellCols; c++) {
      const hot = on(r, c);
      const midN = hot || on(r - 1, c);
      const midS = hot || on(r + 1, c);
      const midW = hot || on(r, c - 1);
      const midE = hot || on(r, c + 1);
      const p00 = corner(c, r);
      const p10 = corner(c + 1, r);
      const p01 = corner(c, r + 1);
      const p11 = corner(c + 1, r + 1);
      if (!hot && !midN && !midS && !midW && !midE) {
        // Front faces point up so the mirrored view lights the terrain from above.
        indices.push(p00, p10, p01, p10, p11, p01);
        continue;
      }
      const boundary = [p00];
      if (midW) boundary.push(mid(`v:${c}:${r}`, c, r, c, r + 1));
      boundary.push(p01);
      if (midS) boundary.push(mid(`h:${c}:${r + 1}`, c, r + 1, c + 1, r + 1));
      boundary.push(p11);
      if (midE) boundary.push(mid(`v:${c + 1}:${r}`, c + 1, r, c + 1, r + 1));
      boundary.push(p10);
      if (midN) boundary.push(mid(`h:${c}:${r}`, c, r, c + 1, r));
      const [cx, cz, cu, cv] = at(c + 0.5, r + 0.5);
      const center = vert(`c:${c}:${r}`, cx, cz, cu, cv);
      for (let i = 0; i < boundary.length; i++) indices.push(center, boundary[(i + 1) % boundary.length], boundary[i]);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const normals = geometry.attributes.normal.array;
  let up = 0;
  for (let i = 1; i < normals.length; i += 3) up += normals[i];
  if (up < 0) {
    for (let i = 0; i < normals.length; i++) normals[i] = -normals[i];
  }
  if (texture) {
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.anisotropy = 8;
  }
  groundMat = new THREE.MeshLambertMaterial({
    color: texture ? 0xffffff : 0x6aaa48,
    map: texture || null,
    vertexColors: Boolean(texture),
    side: THREE.FrontSide,
  });
  if (texture) {
    groundMat.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <map_fragment>',
        `#ifdef USE_MAP
          vec4 sampledDiffuseColor = texture2D(map, vMapUv * 1.55);
          vec4 sampledFar = texture2D(map, vMapUv * 0.38 + vec2(0.17, 0.11));
          vec4 grassMix = mix(sampledDiffuseColor, sampledFar, 0.34);
          diffuseColor *= grassMix;
          diffuseColor.rgb *= 1.15 + grassMix.g * 0.55;
        #endif`,
      );
    };
    groundMat.customProgramCacheKey = () => 'usti-ground-grass-v5';
  }
  const mesh = new THREE.Mesh(geometry, groundMat);
  mesh.name = 'ground';
  mesh.receiveShadow = true;
  view.add(mesh);
}

async function loadTexture(file, onProgress) {
  try {
    const bytes = await fetchBytes(file, onProgress);
    const blob = new Blob([bytes], { type: 'image/jpeg' });
    const url = URL.createObjectURL(blob);
    const texture = await new Promise((resolve, reject) => {
      new THREE.TextureLoader().load(url, resolve, undefined, reject);
    });
    URL.revokeObjectURL(url);
    return texture;
  } catch (error) {
    if (file !== 'ortho.jpg') return loadTexture('ortho.jpg', onProgress);
    throw error;
  }
}

let wantPlay = false;
let wantTour = false;
let wantGame = false;
let built = false;
let shotLook = shotParams.get('look') || '';

function beginPlay(tour, playGame = false) {
  wantPlay = true;
  wantTour = tour || wantTour;
  wantGame = playGame || wantGame;
  if (!built) {
    document.querySelector('#loading').hidden = false;
    document.body.classList.add('is-loading');
    return;
  }
  reveal();
}

function reveal() {
  document.querySelector('#loading').hidden = true;
  document.body.classList.remove('is-loading');
  document.body.classList.add('playing');
  playing = true;
  setStatus(false);
  resize();
  if (!localStorage.getItem('usti-help-seen')) openHelp();
  if (wantTour) {
    game?.stop();
    places?.startTour();
    const stop = places?.currentStop();
    if (stop) spawnAtPoi(stop.poi);
    wantTour = false;
    wantGame = false;
    intro = 0;
  } else if (wantGame) {
    startGame();
    wantGame = false;
    intro = shotMode ? 0 : 1;
    camBack = shotMode ? 4.6 : 16.5;
    if (!shotMode) player.pitch = -0.7;
  } else {
    intro = shotMode ? 0 : 1;
    camBack = shotMode ? 4.6 : 16.5;
    if (shotMode) setThirdPerson(shotParams.get('tp') === '1');
    if (!shotMode) player.pitch = -0.7;
  }
}

document.querySelector('#enter').addEventListener('click', () => beginPlay(false));
document.querySelector('#game-start').addEventListener('click', () => beginPlay(false, true));
document.querySelector('#tour-start').addEventListener('click', () => beginPlay(true));
document.querySelector('#game-btn')?.addEventListener('click', () => {
  startGame();
  closeMenu();
});
document.querySelector('#restart-btn')?.addEventListener('click', () => {
  startGame();
  closeMenu();
});
document.querySelector('#finale-restart')?.addEventListener('click', () => startGame());
document.querySelector('#finale-walk')?.addEventListener('click', () => {
  stopGame();
});
document.querySelector('#about-btn').addEventListener('click', () => {
  const about = document.querySelector('#about');
  about.hidden = !about.hidden;
});
document.querySelector('#help-close').addEventListener('click', closeHelp);
document.querySelector('#open-help').addEventListener('click', openHelp);
document.querySelector('#open-menu').addEventListener('click', openMenu);
document.querySelector('#menu-btn').addEventListener('click', openMenu);
document.querySelector('#menu-close').addEventListener('click', closeMenu);
document.querySelector('#open-map').addEventListener('click', () => overview?.toggle());
document.querySelector('#map-btn').addEventListener('click', () => overview?.toggle());
document.querySelector('#poi-btn').addEventListener('click', openNearbyPoi);
document.querySelector('#poi-close').addEventListener('click', closePoi);
document.querySelector('#poi-lookout').addEventListener('click', () => {
  const poi = places?.pois.find((item) => item.id === 'vetruse');
  if (poi) climbLookout();
});
document.querySelector('#poi-next').addEventListener('click', () => {
  const stop = places?.currentHunt() ? places.advanceHunt() : places?.advance();
  closePoi();
  if (stop) {
    spawnAtPoi(stop.poi);
    if (stop.say) statusEl.textContent = stop.say;
  }
});
document.querySelector('#poi-cancel').addEventListener('click', () => {
  places?.cancelTour();
  places?.cancelHunt();
  closePoi();
});
document.querySelector('#home-btn').addEventListener('click', () => {
  goHome();
  closeMenu();
});
document.querySelector('#tour-btn').addEventListener('click', () => {
  game?.stop();
  places?.cancelHunt();
  places?.startTour();
  const stop = places?.currentStop();
  if (stop) spawnAtPoi(stop.poi);
  closeMenu();
});
document.querySelector('#hunt-btn')?.addEventListener('click', () => {
  game?.stop();
  places?.cancelTour();
  const stop = places?.startHunt();
  if (stop) {
    spawnAtPoi(stop.poi);
    statusEl.textContent = stop.say;
  }
  closeMenu();
});
document.querySelector('#fireworks-btn')?.addEventListener('click', () => {
  const on = daylight?.toggleFireworks();
  statusEl.textContent = on ? 'Ohňostroj zapnutý.' : 'Ohňostroj vypnutý.';
});
document.querySelector('#season')?.addEventListener('change', (event) => {
  daylight?.setSeason(event.target.value);
});
document.querySelector('#ride-btn')?.addEventListener('click', () => {
  if (trolleys?.riding()) trolleys.stopRide();
  else if (trolleys?.near(player.x, player.z)) trolleys.startRide(player.x, player.z);
  else if (cable?.nearStation(player.x, player.z)) cable.startRide(cable.nearStation(player.x, player.z));
  closeMenu();
});
document.querySelector('#hud-btn').addEventListener('click', () => setClean(!clean));
document.querySelector('#restore').addEventListener('click', () => setClean(false));
document.querySelector('#photo-btn').addEventListener('click', () => setPhoto(true));
document.querySelector('#photo-exit').addEventListener('click', () => setPhoto(false));
document.querySelector('#photo-thirds').addEventListener('click', () => {
  const thirds = document.querySelector('#thirds');
  thirds.hidden = !thirds.hidden;
});
document.querySelector('#share-btn').addEventListener('click', async () => {
  const url = location.href;
  try {
    await navigator.clipboard.writeText(url);
    statusEl.textContent = 'Odkaz na výhled je ve schránce.';
  } catch {
    statusEl.textContent = url;
  }
});
document.querySelector('#photo-save').addEventListener('click', () => {
  const hide = person.visible;
  person.visible = false;
  renderer.render(scene, camera);
  person.visible = hide;
  const dataUrl = renderer.domElement.toDataURL('image/png');
  const link = document.createElement('a');
  link.href = dataUrl;
  const here = (places?.whereText(player.x, player.z) || 'centrum').split(' · ')[0];
  const slug = here.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'pohled';
  const when = timeNow();
  const stamp = `${when.getHours().toString().padStart(2, '0')}${when.getMinutes().toString().padStart(2, '0')}`;
  link.download = `usti-${slug}-${stamp}.png`;
  link.click();
  try {
    const album = JSON.parse(localStorage.getItem('usti-album') || '[]');
    album.unshift({ name: link.download, at: Date.now(), thumb: dataUrl });
    localStorage.setItem('usti-album', JSON.stringify(album.slice(0, 8)));
  } catch {
    /* quota */
  }
});
document.querySelector('#view-btn').addEventListener('click', () => setThirdPerson(!thirdPerson));
document.querySelector('#sound-btn').addEventListener('click', async () => {
  const on = await ambience.toggle();
  document.querySelector('#sound-btn').textContent = on ? 'Vypnout zvuk okolí' : 'Zapnout zvuk okolí';
});
document.querySelector('#quality').addEventListener('change', (event) => applyQuality(event.target.value));
const realTimeEl = document.querySelector('#real-time');
const hourShiftEl = document.querySelector('#hour-shift');
realTimeEl.addEventListener('change', () => {
  realClock = realTimeEl.checked;
  hourShiftEl.disabled = realClock;
});
hourShiftEl.addEventListener('input', () => {
  hourShift = Number(hourShiftEl.value);
});

function updatePoiMarks() {
  const camX = -camera.position.x;
  const camZ = camera.position.z;
  for (const mark of poiMarks) {
    const nearPlayer = Math.hypot(player.x - mark.x, player.z - mark.z);
    const nearCam = Math.hypot(camX - mark.x, camZ - mark.z);
    mark.pin.visible = nearPlayer > 14 && nearCam > 14 && nearPlayer < 160;
  }
}

function updateLampLights(night) {
  const allow = PRESETS[quality].lamps && night > 0.4;
  const strength = allow ? Math.min(1, (night - 0.4) / 0.35) : 0;
  const nearest = (furniture?.lamps || [])
    .map((lamp) => ({ lamp, dist: (lamp.x - player.x) ** 2 + (lamp.z - player.z) ** 2 }))
    .sort((a, b) => a.dist - b.dist);
  const nearStreet = nearest.filter((item) => item.dist < 75 * 75).slice(0, lampLights.length);
  lampLights.forEach((entry, index) => {
    const hit = nearStreet[index];
    if (!hit || strength <= 0) {
      entry.light.intensity = 0;
      entry.glow.visible = false;
      return;
    }
    const yaw = hit.lamp.rot || 0;
    const armX = Math.sin(yaw) * 0.55;
    const armZ = Math.cos(yaw) * 0.55;
    entry.light.position.set(hit.lamp.x + armX, hit.lamp.y + 4.2, hit.lamp.z + armZ);
    entry.light.intensity = 5.2 * strength;
    entry.glow.position.set(hit.lamp.x + armX, hit.lamp.y + 0.2, hit.lamp.z + armZ);
    entry.glow.visible = true;
  });
  if (lampLights[0]) lampLights[0].glowMat.opacity = 0.22 * strength;
}

function collectWater(water, projector) {
  const points = [];
  for (const feature of water?.features || []) {
    const geometry = feature.geometry;
    const rings = geometry?.type === 'Polygon' ? geometry.coordinates : geometry?.type === 'MultiPolygon' ? geometry.coordinates.flat() : [];
    for (const ring of rings) {
      if (!ring?.length) continue;
      let lon = 0;
      let lat = 0;
      for (const [lo, la] of ring) {
        lon += lo;
        lat += la;
      }
      const [x, z] = projector.toLocal(lon / ring.length, lat / ring.length);
      points.push({ x, z });
    }
  }
  return points;
}

function timeNow() {
  if (forceNight) {
    const d = new Date();
    d.setHours(22, 40, 0, 0);
    return d;
  }
  return new Date(Date.now() + (realClock ? 0 : hourShift) * 3600000);
}

function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, clock.getDelta());
  if (playing && !overlayBlocks()) updatePlayer(dt);
  if (playing && intro > 0) {
    if (keys.size || Math.abs(stickX) > 0.05 || Math.abs(stickY) > 0.05) intro = 0;
    else {
      intro = Math.max(0, intro - dt / 2.6);
      const blend = 1 - intro * intro;
      camBack = 16.5 + (8.2 - 16.5) * blend;
      player.pitch = -0.7 + 0.3 * blend;
    }
  }
  updateCamera();
  let nightNow = 0;
  if (daylight) {
    const skyState = daylight.update(player, { when: timeNow(), weather, allowRain: PRESETS[quality].rain });
    nightNow = skyState.night;
    if (playing) {
      const aqi = Number.isFinite(airQuality?.european_aqi) ? ` · AQI ${Math.round(airQuality.european_aqi)}` : '';
      clockEl.textContent = `${skyState.clock}${aqi}`;
      document.querySelector('#menu-clock').textContent = clockEl.textContent;
      if (groundMat) {
        const shade = (1 - skyState.night * 0.12) * (skyState.wet ? 0.78 : 1);
        groundMat.color.setRGB(shade, shade, shade);
      }
      if (waterMat) {
        waterMat.opacity = 1;
        waterMat.color.set(skyState.wet ? 0x0c3648 : 0x0d3d52);
        if (waterMat.shininess != null) waterMat.shininess = skyState.night > 0.45 ? 48 : 78;
        if (waterMat.specular) waterMat.specular.set(skyState.night > 0.45 ? 0x6a90a0 : 0xb7d4de);
        if (waterMat.emissive) waterMat.emissive.set(skyState.night > 0.45 ? 0x071820 : 0x062430);
      }
      if (lampMat) lampMat.emissiveIntensity = skyState.night > 0.4 ? 2.6 : 0.22;
      nightGlow.value = skyState.night > 0.32 ? 1.7 : 0;
      if (waterMat?.userData?.shader) {
        waterMat.userData.shader.uniforms.uTime.value = now * 0.001;
        waterMat.userData.shader.uniforms.uNight.value = skyState.night;
      }
    }
  }
  if (playing) updatePoiMarks();
  updateLampLights(nightNow);
  if (trolleys && playing) trolleys.update(dt);
  if (traffic && playing) traffic.update(dt, player);
  relief?.update(player.x, player.z);
  if (loose && playing) {
    loose.update(dt, player, (x, z, radius) => walkBlocked(collision, x, z, radius), (x, z) => walkHeight(collision, x, z, terrain.sample(x, z)));
  }
  if (cable && playing) cable.update(dt, terrain.sample.bind(terrain));
  if (playing && trolleys?.riding()) {
    const ride = trolleys.stepRide(dt);
    if (ride) {
      player.x = ride.x;
      player.z = ride.z;
      player.y = walkHeight(collision, player.x, player.z, terrain.sample(player.x, player.z));
      if (Number.isFinite(ride.yaw)) player.yaw = ride.yaw;
    }
  } else if (playing && cable?.riding()) {
    const ride = cable.stepRide(dt, terrain.sample.bind(terrain));
    if (ride) {
      player.x = ride.x;
      player.z = ride.z;
      player.y = ride.y;
      if (Number.isFinite(ride.yaw)) player.yaw = ride.yaw;
      if (ride.done) climbLookout();
    }
  }
  if (playing) {
    updateLabels(labels, camera, {
      maxDist: PRESETS[quality].labels,
      hide: clean || photoMode,
      blockers: hudRects(['#title', '#where', '#clock', '#hint', '#actions', '#status', '#dock', '#touch', '#mini', '#credit', '#quest', '#toast']),
    });
  }
  if (overview && playing) {
    overview.drawMini();
    if (overview.isOpen()) overview.drawMap();
  }
  if (playing) refreshWalkHud(now || performance.now());
  if (composer) composer.render();
  else renderer.render(scene, camera);
}

function loadPublicTexture(url) {
  return new Promise((resolve) => {
    new THREE.TextureLoader().load(url, resolve, undefined, () => resolve(null));
  });
}

function detailZones(water) {
  const segments = [];
  const box = [projector.minX, projector.minZ, projector.maxX, projector.maxZ];
  const onEdge = (ax, az, bx, bz) => {
    const near = (value, limit) => Math.abs(value - limit) < 1.4;
    return (
      (near(ax, projector.minX) && near(bx, projector.minX))
      || (near(ax, projector.maxX) && near(bx, projector.maxX))
      || (near(az, projector.minZ) && near(bz, projector.minZ))
      || (near(az, projector.maxZ) && near(bz, projector.maxZ))
    );
  };
  for (const feature of water?.features || []) {
    if (feature.properties?.water !== 'river') continue;
    const geometry = feature.geometry;
    const rings = geometry?.type === 'Polygon' ? geometry.coordinates : geometry?.type === 'MultiPolygon' ? geometry.coordinates.flat() : [];
    for (const ring of rings) {
      if (!ring?.length) continue;
      const local = ring.map(([lon, lat]) => projector.toLocal(lon, lat));
      for (const part of clipPolyline(local, ...box)) {
        for (let i = 1; i < part.length; i++) {
          const a = part[i - 1];
          const b = part[i];
          if (onEdge(a[0], a[1], b[0], b[1])) continue;
          segments.push(a[0], a[1], b[0], b[1]);
        }
      }
    }
  }
  const [x0, z0] = projector.toLocal(14.036, 50.6544);
  const [x1, z1] = projector.toLocal(14.0438, 50.6576);
  return {
    segments,
    slope: { minX: Math.min(x0, x1), maxX: Math.max(x0, x1), minZ: Math.min(z0, z1), maxZ: Math.max(z0, z1) },
  };
}

async function boot() {
  const jobs = [
    ['meta.json', true],
    ['buildings.geojson', true],
    ['highways.geojson', true],
    ['landuse.geojson', true],
    ['water.geojson', true],
    ['trees.geojson', true],
    ['pois.json', true],
    ['furniture.geojson', false],
  ];
  if (quality !== 'low') jobs.push(['routes.geojson', false]);
  jobs.push(['railways.geojson', false]);
  jobs.push(['addresses.geojson', false]);
  jobs.push(['aerialways.geojson', false]);
  const got = new Map();
  let received = 0;
  const onProgress = (file, amount) => {
    const prev = got.get(file) || 0;
    received += Math.max(0, amount - prev);
    got.set(file, amount);
    setProgress(Math.min(0.7, received / 5200000), `${(received / 1e6).toFixed(1)} MB · ${fileLabel(file)}`);
  };
  const loaded = {};
  await Promise.all(jobs.map(async ([file, required]) => {
    const key = file.replace(/\.(geojson|json)$/, '');
    loaded[key] = required ? parseJson(await fetchBytes(file, onProgress)) : await loadOptionalJson(file, onProgress);
  }));
  let terrainGrid;
  try {
    const bytes = await fetchBytes('terrain.bin', onProgress);
    terrainGrid = terrainFromBin(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  } catch {
    terrainGrid = parseJson(await fetchBytes('terrain.json', onProgress));
  }
  const meta = loaded.meta;
  const sameBox = meta && ['west', 'south', 'east', 'north'].every((key) => Math.abs(area.bbox[key] - meta.bbox[key]) < 1e-6);
  if (!sameBox) {
    const extra = import.meta.env.DEV ? ' Ve složce aplikace spusťte npm run download.' : '';
    hintEl.textContent = `Ohraničení modelu nesedí s daty.${extra}`;
  }
  let detail = null;
  try {
    const extra = await fetchBytes('terrain-detail.bin', onProgress);
    const parsed = terrainDetailFromBin(extra.buffer.slice(extra.byteOffset, extra.byteOffset + extra.byteLength));
    const zones = detailZones(loaded.water);
    detail = { patches: parsed.patches, segments: zones.segments, slope: zones.slope };
  } catch {
    detail = null;
  }
  terrain = makeTerrain(terrainGrid, projector, detail);
  const sceneTex = makeSceneTextures();
  const [asphaltPhoto, pavePhoto, plazaPhoto, grassPhoto] = await Promise.all([
    loadPublicTexture('/textures/asphalt.jpg'),
    loadPublicTexture('/textures/paving.jpg'),
    loadPublicTexture('/textures/plaza.jpg'),
    loadPublicTexture('/textures/grass.jpg'),
  ]);
  for (const tex of [asphaltPhoto, pavePhoto, plazaPhoto, grassPhoto]) {
    if (!tex) continue;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
  }
  addGround(plazaPhoto || grassPhoto || sceneTex?.grass || null, terrain);
  setProgress(0.78, 'Sestavuji budovy…');
  setReliefFacades(quality !== 'low');
  const city = await buildCity(
    {
      buildings: loaded.buildings,
      highways: loaded.highways,
      landuse: loaded.landuse,
      water: loaded.water,
      trees: loaded.trees,
      startHint: area.startHint,
      terrain,
      asphaltMap: asphaltPhoto || sceneTex?.asphalt || null,
      paveMap: pavePhoto || sceneTex?.paving || null,
      plazaMap: plazaPhoto || sceneTex?.plaza || null,
      grassMap: grassPhoto || sceneTex?.grass || null,
      plasterMap: sceneTex?.plaster || null,
      roofMap: sceneTex?.roof || null,
      waterMap: sceneTex?.water || null,
      barkMap: sceneTex?.bark || null,
      leafMap: sceneTex?.leaf || null,
    },
    projector,
    {
      onSlice: ({ phase, done, total }) => {
        const ratio = total ? done / Math.max(total, 1) : 0.4;
        const label = phase === 'buildings' ? `Sestavuji budovy… ${done}` : 'Skládám město…';
        setProgress(0.78 + ratio * 0.18, label);
      },
    },
  );
  view.add(city.group);
  collision = city.collision;
  const asphalt = city.group.getObjectByName('asphalt');
  const heroHits = addHeroBuildings(view, city.heroes, quality !== 'low');
  relief = createFacadeRelief(city.facades, quality);
  view.add(relief.group);
  for (const hit of heroHits) addBlocker(collision, hit);
  labels = city.labels;
  const poiNames = new Set((loaded.pois?.features || []).map((poi) => poi.name));
  for (const sprite of labels) {
    if (poiNames.has(sprite.userData.text)) sprite.userData.poi = true;
  }
  waterMat = city.waterMaterial;
  api.trees = city.trees;
  player.x = city.start.x;
  player.z = city.start.z;
  player.y = walkHeight(collision, player.x, player.z, terrain.sample(player.x, player.z));
  player.yaw = city.start.yaw;
  const aheadX = player.x - Math.sin(player.yaw) * 7;
  const aheadZ = player.z - Math.cos(player.yaw) * 7;
  if (!walkBlocked(collision, aheadX, aheadZ, player.radius)) {
    player.x = aheadX;
    player.z = aheadZ;
    player.y = walkHeight(collision, player.x, player.z, terrain.sample(player.x, player.z));
  }
  api.start = city.start;
  const pois = (loaded.pois?.features || []).map((poi) => {
    const [x, z] = projector.toLocal(poi.lon, poi.lat);
    return { ...poi, x, z };
  });
  const poiGroup = new THREE.Group();
  poiGroup.name = 'pois';
  const ringGeo = new THREE.RingGeometry(0.45, 0.68, 18);
  const pinPole = new THREE.CylinderGeometry(0.03, 0.04, 1.05, 5);
  const pinFlag = new THREE.BoxGeometry(0.36, 0.18, 0.03);
  for (const poi of pois) {
    const y = terrain.sample(poi.x, poi.z);
    const ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: 0xf0d78c, side: THREE.DoubleSide, depthWrite: false }));
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(poi.x, y + 0.16, poi.z);
    const pin = new THREE.Group();
    const pole = new THREE.Mesh(pinPole, new THREE.MeshLambertMaterial({ color: 0xc4923a }));
    pole.position.y = 0.52;
    const flag = new THREE.Mesh(pinFlag, new THREE.MeshLambertMaterial({ color: 0xf0d78c, emissive: 0x8a6a20, emissiveIntensity: 0.2 }));
    flag.position.set(0.18, 0.95, 0);
    pin.add(pole, flag);
    pin.position.set(poi.x, y, poi.z);
    pin.userData.noShadow = true;
    ring.userData.noShadow = true;
    poiGroup.add(ring, pin);
    poiMarks.push({ pin, x: poi.x, z: poi.z });
    const named = city.labelPoints.some((point) => point.text === poi.name && Math.hypot(point.x - poi.x, point.z - poi.z) < 45);
    if (!named) {
      const sprite = makeNameSprite(poi.name);
      sprite.userData.poi = true;
      sprite.position.set(poi.x, y + 2.4, poi.z);
      poiGroup.add(sprite);
      labels.push(sprite);
    }
  }
  view.add(poiGroup);
  goalMark = new THREE.Mesh(
    new THREE.ConeGeometry(0.28, 0.7, 7),
    new THREE.MeshLambertMaterial({ color: 0xf0c14e, emissive: 0x8a6420, emissiveIntensity: 0.35 }),
  );
  goalMark.visible = false;
  goalMark.userData.noShadow = true;
  view.add(goalMark);
  tokenMark = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.42, 0),
    new THREE.MeshLambertMaterial({ color: 0xf0c14e, emissive: 0xc4922a, emissiveIntensity: 0.55 }),
  );
  tokenMark.visible = false;
  tokenMark.userData.noShadow = true;
  view.add(tokenMark);
  furniture = addStreetFurniture(
    view,
    loaded.furniture,
    projector,
    terrain.sample.bind(terrain),
    loaded.highways,
    loaded.landuse,
  );
  const jedno = addJednoUstiMark(view, projector, terrain.sample.bind(terrain), loaded.buildings);
  if (jedno) api.jednoUsti = jedno.userData.shot;
  lampMat = furniture.lampMat;
  parkedCars = (furniture.cars || []).map((car) => ({ x: car.x, z: car.z, yaw: car.rot, radius: 1.42 }));
  const bridges = addSignatureBridges(view, {
    highways: loaded.highways,
    railways: loaded.railways,
    projector,
    sample: terrain.sample.bind(terrain),
    waterY: city.waterY ?? 0.9,
    detail: true,
    centerlines: city.centerlines,
  });
  collision.decks = bridges.decks;
  collision.rails = bridges.rails;
  collision.quayChains = city.quayChains || [];
  collision.waterY = city.waterY ?? 0.9;
  const riverRings = (city.basins || []).filter((basin) => basin.river).map((basin) => basin.outer);
  const quayMap = pavePhoto || sceneTex?.paving || null;
  if (quayMap) {
    quayMap.wrapS = THREE.RepeatWrapping;
    quayMap.wrapT = THREE.RepeatWrapping;
    quayMap.anisotropy = 8;
  }
  const quayRibbon = placeQuayRibbon(
    view,
    city.quayChains,
    bridges.decks,
    terrain.sample.bind(terrain),
    city.waterY ?? 0.9,
    new THREE.MeshLambertMaterial({
      color: quayMap ? 0xffffff : 0x9a9084,
      map: quayMap,
      polygonOffset: true,
      polygonOffsetFactor: -6,
      polygonOffsetUnits: -6,
    }),
    riverRings,
    city.riverSurface ?? null,
  );
  sinkRiverChannel(view, riverRings, city.riverSurface ?? null);
  if (asphalt?.geometry) {
    seatRoadsToDecks(asphalt.geometry, bridges.decks);
  }
  collision.roadHeight = makeRoadHeightIndex([quayRibbon?.mesh?.geometry].filter(Boolean));
  cable = addCableCar(view, {
    aerialways: loaded.aerialways,
    projector,
    sample: terrain.sample.bind(terrain),
    low: quality === 'low',
  });
  for (const stop of furniture.stops || []) {
    if (!stop.name) continue;
    const sprite = makeNameSprite(stop.name);
    sprite.userData.kind = 'stop';
    sprite.position.set(stop.x, stop.y + 4.2, stop.z);
    view.add(sprite);
    labels.push(sprite);
    city.labelPoints.push({ text: stop.name, x: stop.x, z: stop.z, y: stop.y + 4.2, kind: 'stop' });
  }
  trolleys = quality === 'low' ? null : addTrolleys(view, loaded.routes, projector, terrain.sample.bind(terrain));
  traffic = addTraffic(view, loaded.highways, projector, terrain.sample.bind(terrain), quality);
  const square = projector.toLocal(14.040439, 50.660244);
  loose = addLooseProps(view, terrain.sample.bind(terrain), [
    { x: square[0] + 4.2, z: square[1] - 3.1 },
    { x: square[0] - 5.4, z: square[1] + 2.6 },
    { x: square[0] + 7.8, z: square[1] + 5.2 },
    { x: square[0] - 2.2, z: square[1] - 6.4 },
  ]);
  const glowMat = new THREE.MeshBasicMaterial({
    color: 0xffb15a,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  lampLights = Array.from({ length: 8 }, () => {
    const light = new THREE.PointLight(0xffc178, 0, 46, 1);
    light.castShadow = false;
    const glow = new THREE.Mesh(new THREE.CircleGeometry(2.4, 16), glowMat);
    glow.rotation.x = -Math.PI / 2;
    glow.userData.noShadow = true;
    view.add(light, glow);
    return { light, glow, glowMat };
  });
  waterPoints = collectWater(loaded.water, projector);
  const addressRows = Array.isArray(loaded.addresses)
    ? loaded.addresses
    : loaded.addresses?.features?.map((feature) => ({
        name: feature.properties?.name || feature.name,
        lon: feature.lon ?? feature.geometry?.coordinates?.[0],
        lat: feature.lat ?? feature.geometry?.coordinates?.[1],
      })) || [];
  const addresses = addressRows
    .filter((item) => item?.name && Number.isFinite(item.lon) && Number.isFinite(item.lat))
    .map((item) => {
      const [x, z] = projector.toLocal(item.lon, item.lat);
      return { ...item, x, z };
    });
  places = createPlaces({ pois, labelPoints: city.labelPoints, addresses });
  game = createGame({ pois });
  if (import.meta.env.DEV) {
    api.game = () => game?.snapshot();
    api.startGame = () => startGame();
    api.places = () => places?.pois.map((poi) => ({
      id: poi.id,
      x: poi.x,
      z: poi.z,
      spawnLon: poi.spawnLon,
      spawnLat: poi.spawnLat,
      spawnYaw: poi.spawnYaw,
      spawnPitch: poi.spawnPitch,
    }));
    api.clearWeather = () => {
      weather = { temperature_2m: 12, weather_code: 0, cloud_cover: 4, rain: 0, wind_speed_10m: 4 };
    };
    api.setHour = (hours) => {
      realClock = false;
      const parts = new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Europe/Prague',
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
      }).formatToParts(new Date());
      const hour = Number(parts.find((part) => part.type === 'hour')?.value || 0);
      const minute = Number(parts.find((part) => part.type === 'minute')?.value || 0);
      hourShift = (Number(hours) || 0) - (hour + minute / 60);
    };
    api.cars = () => ({
      traffic: (traffic?.cars || []).map((car) => ({ x: car.x, z: car.z, yaw: car.yaw })),
      parked: parkedCars.map((car) => ({ x: car.x, z: car.z })),
    });
  }
  const bounds = { minX: projector.minX, maxX: projector.maxX, minZ: projector.minZ, maxZ: projector.maxZ };
  overview = createOverview({
    mini: document.querySelector('#mini'),
    canvas: document.querySelector('#map-canvas'),
    panel: document.querySelector('#map'),
    geometry: collectMapGeometry(loaded.highways, loaded.water, projector, loaded.railways),
    bounds,
    getPlayer: () => ({ x: player.x, z: player.z, yaw: player.yaw }),
    getWhere: () => places.whereText(player.x, player.z),
    getPois: () => places.pois.map((poi) => ({ ...poi, visited: places.visited.has(poi.id) })),
    getLabels: () => city.labelPoints,
    getGoal: () => {
      if (game?.isActive() && !game.snapshot().finished) return game.currentGoal();
      return places.currentHunt()?.poi || places.currentStop()?.poi || null;
    },
    search: (query) => places.search(query),
    onTeleport: (x, z, poi) => {
      if (poi) spawnAtPoi(poi);
      else placeNear(x, z);
      overview.setOpen(false);
    },
    onPoi: (poi) => {
      spawnAtPoi(poi);
      overview.setOpen(false);
      openPoi(poi);
    },
    onHome: () => goHome(),
    onTour: () => {
      places.startTour();
      const stop = places.currentStop();
      if (stop) spawnAtPoi(stop.poi);
      overview.setOpen(false);
    },
  });
  daylight = createDaylight({ hemi, sun, fill, sky, fog: scene.fog, scene, camera });
  const applyHash = () => {
    const hashed = readHash();
    shotLook = shotLookQuery === 'down' ? 'down' : shotLookQuery === 'join' ? 'join' : shotLookQuery === 'logo' ? 'logo' : '';
    if (shotLookQuery === 'join' || shotLookQuery === 'down') {
      if (frameQuayJoin()) {
        if (shotLookQuery === 'down') shotLook = 'down';
        return true;
      }
    }
    if (!hashed) return false;
    const [x, z] = projector.toLocal(hashed[0], hashed[1]);
    if (shotLookQuery === 'logo' && api.jednoUsti) {
      const mark = api.jednoUsti;
      placeNear(mark.x, mark.z, Math.atan2(-(mark.lookX - mark.x), -(mark.lookZ - mark.z)), -0.08);
      shotLook = 'logo';
      return true;
    }
    const ok = placeNear(x, z, hashed[2], hashed[3]);
    if (Math.abs(hashed[0] - 14.05296) < 0.0008 && Math.abs(hashed[1] - 50.66107) < 0.0008) {
      faceMarianDeck();
      return true;
    }
    return ok;
  };
  applyHash();
  window.addEventListener('hashchange', applyHash);
  applyQuality(quality);
  api.labels = city.labelPoints;
  api.ready = true;
  built = true;
  setProgress(1, 'Hotovo');
  if (!wantPlay) document.getElementById('start-progress').hidden = true;
  refreshVisited();
  if (wantPlay) reveal();
  if (shotMode && !wantPlay) beginPlay(false);
  // Shot mode defaults to a clear midday sample so atmosphere screenshots stay readable
  // (live Open-Meteo rain/overcast washes sky + kills ground shadows). Use &wet to keep live wet.
  if (shotMode && !shotParams.has('wet')) {
    weather = {
      temperature_2m: 18,
      weather_code: 1,
      cloud_cover: 18,
      rain: 0,
      wind_speed_10m: 4,
    };
  }
  fetchWeather()
    .then((current) => {
      if (!(shotMode && !shotParams.has('wet'))) weather = current;
      document.querySelector('#weather-credit').hidden = false;
      clockEl.title = 'Weather data by Open-Meteo.com (CC BY 4.0)';
    })
    .catch(() => {
      if (!(shotMode && !shotParams.has('wet'))) weather = null;
    });
  fetchAirQuality()
    .then((air) => {
      airQuality = air;
    })
    .catch(() => {
      airQuality = null;
    });
}

boot().catch((error) => {
  console.error(error);
  const message = error.message || 'Model se nepodařilo načíst. Zkuste stránku obnovit.';
  document.body.classList.remove('is-loading');
  document.querySelector('#loading').hidden = true;
  document.getElementById('start-progress').hidden = false;
  document.getElementById('start-step').textContent = message;
  statusEl.textContent = message;
});

requestAnimationFrame(frame);
