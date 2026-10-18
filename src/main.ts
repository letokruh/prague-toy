import * as THREE from 'three/webgpu';
import { MapControls } from 'three/addons/controls/MapControls.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { buildWorld, clay, PLINTH, SUN_DIR, type Board } from './world.ts';
import { blockLots, decode, front, inPoly, pick, tap, CELL, INSET, type House, type Lot, type Rings } from './lots.ts';

const FLOOR = 3.2;
const W = CELL - 2 * INSET; // house footprint edge
const WALLS = ['#f2d6a2', '#eab48c', '#f1c4b8', '#cfe0bf', '#f6e7c9', '#e7c066', '#d5e2ea', '#efb9a0'];
const ROOFS = ['#c2553a', '#b4482f', '#cf6a43', '#a94a35'];

const renderer = new THREE.WebGPURenderer({ antialias: true, forceWebGL: new URLSearchParams(location.search).has('webgl') }); // ?webgl tests the fallback
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
document.body.prepend(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(innerWidth < innerHeight ? 55 : 42, innerWidth / innerHeight, 2, 9000);
const controls = new MapControls(camera, renderer.domElement);
Object.assign(controls, { enableDamping: true, dampingFactor: 0.12, screenSpacePanning: false, minDistance: 35, maxDistance: 1100, maxPolarAngle: 1.42, zoomToCursor: true });

const board: Board = await (await fetch('board.json')).json();
const { sun, pickables } = buildWorld(scene, board);
const R = board.rect;

// ---------- lots + houses ----------
const blockRings: Rings[] = board.blocks.map((b) => decode(b.r));
const lots = new Map<string, Lot>();
const lotsByBlock = blockRings.map((r, i) => blockLots(i, r));
for (const ls of lotsByBlock) for (const l of ls) lots.set(l.key, l);
const houses = new Map<string, House>();
const meshes = new Map<string, THREE.Mesh>();
const houseMat = clay({ vertexColors: true, ao: true, rim: 0.14, mottle: 0.06 });
const houseGroup = new THREE.Group();
scene.add(houseGroup);

const hash = (s: string) => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };
const fronts = new Map([...lots.values()].map((l) => [l.key, front(l, blockRings[l.block])]));

// empty lots show as little clay dimples, so a child can see where to tap
const dimples = new THREE.InstancedMesh(new THREE.CylinderGeometry(1.6, 1.9, 0.25, 14), clay({ color: '#b98a5c', rim: 0.05 }), lots.size);
const lotIndex = new Map<string, number>();
{
  const m = new THREE.Matrix4(); let i = 0;
  for (const l of lots.values()) { m.makeTranslation(l.c[0], PLINTH + 0.05, -l.c[1]); dimples.setMatrixAt(i, m); lotIndex.set(l.key, i++); }
  dimples.receiveShadow = true; scene.add(dimples);
}
const hideDimple = (k: string) => { dimples.setMatrixAt(lotIndex.get(k)!, new THREE.Matrix4().makeScale(0, 0, 0)); dimples.instanceMatrix.needsUpdate = true; };

function part(g: THREE.BufferGeometry, col: THREE.ColorRepresentation) {
  const geo = g.index ? g.toNonIndexed() : g;
  geo.deleteAttribute('uv');
  const c = new THREE.Color(col), n = geo.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3);
  geo.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return geo;
}

function gable(w: number, d: number, h: number) { // ridge along X
  const s = new THREE.Shape([new THREE.Vector2(-d / 2, 0), new THREE.Vector2(d / 2, 0), new THREE.Vector2(0, h)]);
  return new THREE.ExtrudeGeometry(s, { depth: w, bevelEnabled: true, bevelThickness: 0.25, bevelSize: 0.25, bevelSegments: 2 }).rotateY(Math.PI / 2).translate(-w / 2, 0, 0);
}

function houseGeometry(l: Lot, h: House) {
  const rnd = hash(l.key);
  const wall = pick(l.key, WALLS), roofC = pick(l.key, ROOFS, 1);
  const parts: THREE.BufferGeometry[] = [];
  const bodyH = h.floors * FLOOR;
  const tw = h.roof === 'tower' ? W * 0.8 : W;
  if (h.arch) {
    const pier = 1.8;
    for (const sx of [-1, 1]) parts.push(part(new RoundedBoxGeometry(pier, FLOOR, W, 2, 0.6).translate(sx * (W - pier) / 2, FLOOR / 2, 0), wall));
    parts.push(part(new THREE.CylinderGeometry((W - 2 * pier) / 2, (W - 2 * pier) / 2, W, 12, 1, false, -Math.PI / 2, Math.PI).rotateX(Math.PI / 2).translate(0, FLOOR - 0.6, 0), wall));
    parts.push(part(new RoundedBoxGeometry(W, bodyH - FLOOR, W, 3, 1.0).translate(0, FLOOR + (bodyH - FLOOR) / 2, 0), wall));
  } else {
    parts.push(part(new RoundedBoxGeometry(W, bodyH, W, 3, 1.0).translate(0, bodyH / 2, 0), wall));
    parts.push(part(new RoundedBoxGeometry(1.5, 2.3, 0.5, 1, 0.2).translate(0, 1.15, W / 2), '#6b4a36')); // door
  }
  // windows: two per floor on the front and back
  for (let f = h.arch ? 1 : 0; f < h.floors; f++) for (const z of [W / 2, -W / 2]) for (const x of [-W / 4, W / 4]) {
    if (f === 0 && z > 0 && Math.abs(x) < 1) continue;
    parts.push(part(new RoundedBoxGeometry(1.2, 1.6, 0.4, 1, 0.15).translate(x * (f === 0 && z > 0 ? 1.4 : 1), f * FLOOR + 1.8, z), (rnd >> (f + 3)) & 1 ? '#3e4a57' : '#ffd88a'));
  }
  if (h.roof === 'tower') {
    parts.push(part(new RoundedBoxGeometry(tw, FLOOR * 1.4, tw, 3, 0.9).translate(0, bodyH + FLOOR * 0.7, 0), wall));
    parts.push(part(new THREE.ConeGeometry(tw * 0.78, 11, 4).rotateY(Math.PI / 4).translate(0, bodyH + FLOOR * 1.4 + 5.5, 0), '#6f9a86')); // verdigris, like Prague's copper spires
    parts.push(part(new THREE.SphereGeometry(0.6, 8, 6).translate(0, bodyH + FLOOR * 1.4 + 11.2, 0), '#e2b65a'));
  } else {
    const g = gable(W + 0.6, W + 1.0, W * 0.55);
    if (h.ridgeAlongJ !== fronts.get(l.key)!.alongI) g.rotateY(Math.PI / 2); // ridge follows the row
    parts.push(part(g.translate(0, bodyH - 0.1, 0), roofC));
  }
  // handmade wobble: no two houses quite square or quite the same size
  const s = 0.95 + (rnd % 10) * 0.01, tilt = (((rnd >>> 4) % 7) - 3) * 0.004;
  return mergeGeometries(parts)!.scale(s, 1, 0.96 + ((rnd >>> 9) % 9) * 0.01).rotateZ(tilt).rotateY((((rnd >>> 13) % 7) - 3) * 0.015);
}

const grow: { m: THREE.Mesh; t0: number }[] = [];
function setHouse(l: Lot) {
  const h = houses.get(l.key)!;
  let m = meshes.get(l.key);
  if (!m) {
    m = new THREE.Mesh(undefined, houseMat);
    m.castShadow = m.receiveShadow = true;
    m.position.set(l.c[0], PLINTH, -l.c[1]);
    const f = fronts.get(l.key)!.f; m.rotation.y = Math.atan2(f[0], -f[1]); // door (local +z) faces the street
    m.userData.lot = l.key;
    meshes.set(l.key, m); houseGroup.add(m); hideDimple(l.key);
  } else m.geometry.dispose();
  m.geometry = houseGeometry(l, h);
  grow.push({ m, t0: performance.now() });
}

function tapLot(l: Lot) {
  const before = houses.get(l.key);
  const h = tap(l, houses);
  setHouse(l);
  // a new neighbour can turn ridges along the row; refresh direct neighbours' roofs cheaply
  if (!before) for (const [di, dj] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
    const k = `${l.block}:${l.i + di}:${l.j + dj}`, nh = houses.get(k);
    if (nh && nh.roof === 'gable') { nh.ridgeAlongJ = !(houses.has(`${l.block}:${l.i + di - 1}:${l.j + dj}`) || houses.has(`${l.block}:${l.i + di + 1}:${l.j + dj}`)) && (houses.has(`${l.block}:${l.i + di}:${l.j + dj - 1}`) || houses.has(`${l.block}:${l.i + di}:${l.j + dj + 1}`)); meshes.get(k)!.geometry = houseGeometry(lots.get(k)!, nh); }
  }
  return h;
}

// ---------- picking: tap = short, still pointer press ----------
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
let down: { x: number; y: number; t: number } | null = null;
renderer.domElement.addEventListener('pointerdown', (e) => { down = e.isPrimary ? { x: e.clientX, y: e.clientY, t: performance.now() } : null; });
renderer.domElement.addEventListener('pointerup', (e) => {
  if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 10 || performance.now() - down.t > 450) return;
  pickAt(e.clientX, e.clientY);
  hint.style.opacity = '0';
});
function pickAt(px: number, py: number) {
  ndc.set((px / innerWidth) * 2 - 1, -(py / innerHeight) * 2 + 1);
  ray.setFromCamera(ndc, camera);
  const hit = ray.intersectObjects([houseGroup, ...pickables], true)[0];
  if (!hit) return;
  if (hit.object.userData.lot) return tapLot(lots.get(hit.object.userData.lot)!);
  const p: [number, number] = [hit.point.x, -hit.point.z];
  const b = blockRings.findIndex((r) => inPoly(p, r));
  if (b < 0) return; // streets, squares and the river never take houses
  let best: Lot | undefined, bd = 14 ** 2; // must tap near a lot (the open courtyard middle has none)
  for (const l of lotsByBlock[b]) { const d = (l.c[0] - p[0]) ** 2 + (l.c[1] - p[1]) ** 2; if (d < bd) { bd = d; best = l; } }
  if (best) tapLot(best);
}

// ---------- UI ----------
const hint = document.getElementById('hint')!, needle = document.getElementById('needle')!;
document.getElementById('credit')!.textContent = 'data base © IPR Praha · Karlův most © OpenStreetMap';

// ---------- views (also used by the screenshot script) ----------
// three coords: x = east, z = south. Portrait phone: look across the river so it runs left-right.
const VIEWS: Record<string, [number[], number[]]> = {
  start: [[420, 160, 125], [100, 0, 45]], // from Old Town (east) over the bridge to Malá Strana
  bridge: [[316, 70, 81], [-12, 0, -7]], // on the bridge axis, 120 m behind Old Town Bridge Tower
  oldtown: [[600, 230, 120], [731, 0, -105]], // Old Town Square from the south-west
  kampa: [[-20, 180, 380], [-200, 0, 170]], // Kampa and Čertovka from the river
};
function setView(name: string) {
  const [p, t] = VIEWS[name]; camera.position.set(p[0], p[1], p[2]); controls.target.set(t[0], t[1], t[2]); controls.update();
  if (camera.position.distanceTo(new THREE.Vector3(p[0], p[1], p[2])) > 1) console.error(`view ${name} was clamped by the controls`);
}
setView('start');

// ---------- loop ----------
const backend = (renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend ? 'webgpu' : 'webgl2';
const frames: number[] = [];
const ease = (t: number) => 1 + 2.2 * Math.pow(t - 1, 3) + 1.2 * Math.pow(t - 1, 2); // springy overshoot
renderer.setAnimationLoop((now) => {
  controls.update();
  const t = controls.target; // keep the camera over the board
  t.x = THREE.MathUtils.clamp(t.x, R.x0, R.x1); t.z = THREE.MathUtils.clamp(t.z, -R.y1, -R.y0);
  sun.position.copy(t).addScaledVector(SUN_DIR, 600); sun.target.position.copy(t);
  for (let i = grow.length - 1; i >= 0; i--) {
    const k = Math.min(1, (now - grow[i].t0) / 380);
    grow[i].m.scale.set(1, 0.55 + 0.45 * ease(k), 1);
    if (k >= 1) grow.splice(i, 1);
  }
  needle.style.transform = `rotate(${controls.getAzimuthalAngle()}rad)`;
  renderer.render(scene, camera);
  frames.push(now); while (frames.length && now - frames[0] > 2000) frames.shift();
});
addEventListener('resize', () => { camera.aspect = innerWidth / innerHeight; camera.fov = camera.aspect < 1 ? 55 : 42; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); });

function screenOfBoard(x: number, y: number, h = 0) { const v = new THREE.Vector3(x, h, -y).project(camera); return [((v.x + 1) / 2) * innerWidth, ((1 - v.y) / 2) * innerHeight, v.z]; }
// debug/test hooks for Playwright
Object.assign(window, {
  __toy: {
    backend, setView, lots: () => [...lots.keys()], tapLot: (k: string) => tapLot(lots.get(k)!),
    fps: () => (frames.length > 1 ? ((frames.length - 1) * 1000) / (frames.at(-1)! - frames[0]) : 0),
    houses: () => houses.size,
    towers: () => [...houses.values()].filter((h) => h.roof === 'tower').length,
    built: (k: string) => houses.has(k),
    screenOf: (k: string) => { const l = lots.get(k)!; return screenOfBoard(l.c[0], l.c[1], PLINTH); },
    screenOfBoard,
  },
});
document.body.dataset.ready = '1';
