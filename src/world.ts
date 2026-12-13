// World layer: analytic sky, fog, warm low sun, Gerstner-normal river, and the cardboard board itself.
import * as THREE from 'three/webgpu';
import {
  Fn, vec2, vec3, float, color, uniform, time, positionWorld, cameraPosition, normalView, positionViewDirection,
  normalize, dot, max, pow, mix, cos, reflect, smoothstep, distance, mx_noise_float, mx_worley_noise_float,
} from 'three/tsl';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { decode, type Rings } from './lots.ts';

export const PLINTH = 0.9; // block top height (m)
export const WATER_Y = -1.1;
const LAND_DEPTH = 3;

// Late-afternoon sun from the west-south-west, 22° up: long warm shadows across the river.
const sunAz = THREE.MathUtils.degToRad(245), sunEl = THREE.MathUtils.degToRad(22);
export const SUN_DIR = new THREE.Vector3(Math.sin(sunAz) * Math.cos(sunEl), Math.sin(sunEl), -Math.cos(sunAz) * Math.cos(sunEl)).normalize();
const HORIZON = new THREE.Color('#f3d2ae'), ZENITH = new THREE.Color('#86aed6'), SUN = new THREE.Color('#ffc58a');

const uSun = uniform(SUN_DIR);
const skyColor = Fn(([dir]: [any]) => { // eslint-disable-line
  const h = max(dir.y, 0);
  const clouds = mx_noise_float(dir.xz.div(dir.y.add(0.15)).mul(1.2)).mul(0.05).mul(smoothstep(0.0, 0.15, dir.y)); // faint cloud bands
  const base = mix(color(HORIZON), color(ZENITH), pow(h, 0.55)).add(clouds);
  const s = max(dot(dir, uSun), 0);
  return base.add(color(SUN).mul(pow(s, 6).mul(0.35))).add(color(SUN).mul(pow(s, 900).mul(4)));
});

// Clay: matte, mottled like hand-pressed plasticine, warm rim light as a cheap subsurface tint.
export function clay(opts: { color?: THREE.ColorRepresentation; vertexColors?: boolean; ao?: boolean; rim?: number; mottle?: number } = {}) {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.92, metalness: 0, vertexColors: !!opts.vertexColors });
  const base = color(new THREE.Color(opts.color ?? '#ffffff'));
  const mot = mx_noise_float(positionWorld.mul(2.4)).mul(opts.mottle ?? 0.05).add(mx_noise_float(positionWorld.mul(0.12)).mul(0.04)).add(1);
  const ao = opts.ao ? smoothstep(PLINTH, PLINTH + 3, positionWorld.y).mul(0.3).add(0.7) : float(1);
  m.colorNode = base.mul(mot).mul(ao);
  const ndv = max(dot(normalView, positionViewDirection), 0);
  m.emissiveNode = color('#ff9a6a').mul(pow(float(1).sub(ndv), 3).mul(opts.rim ?? 0.12));
  return m;
}

function shapesOf(rings: Rings): THREE.Shape {
  const s = new THREE.Shape(rings[0].map(([x, y]) => new THREE.Vector2(x, y)));
  s.holes = rings.slice(1).map((h) => new THREE.Path(h.map(([x, y]) => new THREE.Vector2(x, y))));
  return s;
}
// board (x east, y north) lies in XY; rotate so that y -> -z (north is -Z in three)
const flat = (g: THREE.BufferGeometry) => g.rotateX(-Math.PI / 2);

export interface Board { blocks: { id: number; built: number; r: number[][] }[]; water: number[][][]; land: number[][][]; squares: { name: string | null; r: number[][] }[]; bridge: number[][]; deck: number[]; landmarks: Record<string, [number, number]>; rect: { x0: number; x1: number; y0: number; y1: number }; credit: string }

export function buildWorld(scene: THREE.Scene, board: Board) {
  // sky dome + fog in the horizon colour, so the board edge melts into haze
  const skyMat = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, depthWrite: false, fog: false });
  skyMat.colorNode = skyColor(normalize(positionWorld.sub(cameraPosition)));
  const sky = new THREE.Mesh(new THREE.SphereGeometry(4000, 32, 16), skyMat);
  sky.frustumCulled = false; sky.renderOrder = -1;
  scene.add(sky);
  scene.fog = new THREE.Fog(HORIZON, 450, 2200);

  const sun = new THREE.DirectionalLight(SUN, 2.4);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -260, right: 260, top: 260, bottom: -260, near: 1, far: 1400 });
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.6; sun.shadow.radius = 4;
  sun.shadow.autoUpdate = false; // main.ts sets needsUpdate when houses or the view move
  scene.add(sun, sun.target);
  scene.add(new THREE.HemisphereLight('#c3d6ef', '#c7a07a', 1.25));

  // table under everything, so the horizon is never a void
  const table = new THREE.Mesh(flat(new THREE.CircleGeometry(4000, 48)), clay({ color: '#e2c7a2', mottle: 0.02 }));
  table.position.y = -LAND_DEPTH - 0.2; table.receiveShadow = true;
  scene.add(table);

  // land (streets): cardboard slab with rounded banks
  const landGeo = new THREE.ExtrudeGeometry(board.land.map((p) => shapesOf(decode(p))), { depth: LAND_DEPTH, bevelEnabled: true, bevelThickness: 0.5, bevelSize: 0.5, bevelSegments: 2, curveSegments: 1 });
  const land = new THREE.Mesh(flat(landGeo).translate(0, -LAND_DEPTH - 0.5 + 0, 0), clay({ color: '#a68b6e', mottle: 0.04, rim: 0.05 }));
  land.receiveShadow = true; land.position.y = 0;
  scene.add(land);

  // blocks: raised cardboard plinths (the only place houses can grow)
  const blockGeo = new THREE.ExtrudeGeometry(board.blocks.map((b) => shapesOf(decode(b.r))), { depth: PLINTH - 0.4, bevelEnabled: true, bevelThickness: 0.2, bevelSize: 0.35, bevelSegments: 2, curveSegments: 1 });
  const blocks = new THREE.Mesh(flat(blockGeo).translate(0, 0.2, 0), clay({ color: '#dcc095', mottle: 0.04, rim: 0.06 }));
  blocks.receiveShadow = true; blocks.castShadow = true;
  scene.add(blocks);

  // squares: pale paper cobbles; the two named ones a touch warmer
  const sqMat = clay({ color: '#e4cfa8', mottle: 0.05, rim: 0.03 });
  sqMat.colorNode = sqMat.colorNode!.mul(mx_worley_noise_float(positionWorld.xz.mul(1.2)).mul(0.28).add(0.8)); // cobbles
  const squares = new THREE.Mesh(flat(new THREE.ShapeGeometry(board.squares.map((s) => shapesOf(decode(s.r))))).translate(0, 0.06, 0), sqMat);
  squares.receiveShadow = true;
  scene.add(squares);

  // Charles Bridge: OSM outline (piers + cutwaters) as the stone base, a 10 m deck along the OSM footway centreline on top
  const stone = clay({ color: '#b2a28e', mottle: 0.08 });
  const pierGeo = new THREE.ExtrudeGeometry([shapesOf(decode(board.bridge))], { depth: 1.2, bevelEnabled: true, bevelThickness: 0.3, bevelSize: 0.3, bevelSegments: 1, curveSegments: 1 });
  const piers = new THREE.Mesh(flat(pierGeo).translate(0, WATER_Y - 0.4, 0), stone);
  const [ox, oy] = board.landmarks.oldTownBridgeTower, [lx, ly] = board.landmarks.lesserTownBridgeTower;
  const bridgeAngle = Math.atan2(oy - ly, ox - lx);
  const cl = decode([board.deck])[0], left: THREE.Vector2[] = [], right: THREE.Vector2[] = [];
  cl.forEach((q, i) => {
    const a = cl[Math.max(0, i - 1)], b = cl[Math.min(cl.length - 1, i + 1)], len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const nx = -(b[1] - a[1]) / len * 5, ny = (b[0] - a[0]) / len * 5;
    left.push(new THREE.Vector2(q[0] + nx, q[1] + ny)); right.unshift(new THREE.Vector2(q[0] - nx, q[1] - ny));
  });
  const deckGeo = new THREE.ExtrudeGeometry(new THREE.Shape([...left, ...right]), { depth: 1.6, bevelEnabled: true, bevelThickness: 0.3, bevelSize: 0.3, bevelSegments: 2, curveSegments: 1 });
  const deck = new THREE.Mesh(flat(deckGeo).translate(0, -0.2, 0), stone);
  const bridge = new THREE.Group(); bridge.add(piers, deck);
  for (const m of [piers, deck]) m.castShadow = m.receiveShadow = true;
  scene.add(bridge);

  // bridge towers (placeholders until the day-2 module kit): gothic block + steep slate spire
  const towerMat = clay({ color: '#b9a58a', mottle: 0.07, ao: true }), slate = clay({ color: '#66717a', rim: 0.2, ao: true });
  for (const k of ['oldTownBridgeTower', 'lesserTownBridgeTower'] as const) {
    const [x, y] = board.landmarks[k];
    const g = new THREE.Group();
    const body = new THREE.Mesh(new RoundedBoxGeometry(11, 26, 11, 2, 0.8), towerMat); body.position.y = 13;
    const roof = new THREE.Mesh(new THREE.ConeGeometry(8.6, 17, 4, 1), slate); roof.position.y = 34.5; roof.rotation.y = Math.PI / 4;
    for (const m of [body, roof]) { m.castShadow = m.receiveShadow = true; g.add(m); }
    g.position.set(x, 0, -y); g.rotation.y = bridgeAngle;
    scene.add(g);
  }

  // the Vltava: flat plane, all motion in the fragment shader (Gerstner slopes + flow noise)
  const waterGeo = flat(new THREE.ShapeGeometry(board.water.map((p) => shapesOf(decode(p)))));
  const waterMat = new THREE.MeshBasicNodeMaterial();
  // [dirX, dirZ, wavelength m, steepness*amp, speed m/s]; river flows north (-Z)
  const WAVES: [number, number, number, number, number][] = [[0.15, -1, 9, 0.07, 1.1], [-0.6, -0.8, 5.3, 0.05, 0.8], [0.8, -0.55, 3.1, 0.04, 0.6], [-0.2, 1, 1.9, 0.025, 0.4]];
  waterMat.colorNode = Fn(() => {
    const p = positionWorld.xz.add(mx_noise_float(positionWorld.xz.mul(0.03)).mul(6)); // domain warp: no parallel stripes
    let sx: any = float(0), sz: any = float(0);
    for (const [dx, dz, L, A, c] of WAVES) {
      const d = new THREE.Vector2(dx, dz).normalize(), k = (2 * Math.PI) / L;
      const fade = L < 4 ? float(1).sub(smoothstep(80, 350, distance(cameraPosition, positionWorld))) : float(1); // no moiré far away
      const g = cos(dot(p, vec2(d.x, d.y)).mul(k).sub(time.mul(c * k))).mul(fade.mul(A));
      sx = sx.add(g.mul(d.x)); sz = sz.add(g.mul(d.y));
    }
    const flow = mx_noise_float(vec3(p.x.mul(0.08), p.y.mul(0.02).add(time.mul(0.05)), time.mul(0.05))).mul(0.12);
    const n = normalize(vec3(sx.negate().add(flow), 1, sz.negate()));
    const v = normalize(cameraPosition.sub(positionWorld));
    const fres = pow(float(1).sub(max(dot(n, v), 0)), 5).mul(0.85).add(0.06);
    const r = reflect(v.negate(), n);
    const body = mix(color('#4f8082'), color('#6f9c93'), smoothstep(-0.14, 0.14, flow));
    const spec = pow(max(dot(r, uSun), 0), 220).mul(3);
    return mix(body, skyColor(normalize(vec3(r.x, max(r.y, 0.02), r.z))), fres).add(color(SUN).mul(spec));
  })();
  const water = new THREE.Mesh(waterGeo.translate(0, WATER_Y, 0), waterMat);
  scene.add(water);

  return { sun, pickables: [blocks, land, squares, bridge, water] as THREE.Object3D[] };
}
