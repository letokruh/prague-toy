// Builds public/board.json from IPR Praha open data (CC BY 4.0) + the Charles Bridge outline from OSM (ODbL).
// Run: node scripts/build-board.mjs        (downloads raw layers into data/raw on first run, then self-tests)
//      node scripts/build-board.mjs --test (self-test the existing board.json only)
import fs from 'node:fs';
import pc from 'polygon-clipping';

const RAW = new URL('../data/raw/', import.meta.url);
const OUT = new URL('../public/board.json', import.meta.url);
const IPR = 'https://mp.iprpraha.cz/arcgis/rest/services/Hosted/';
const LAYERS = {
  blocks: 'URK_CUR_URK_BLOKY_P', // Bloky (urban blocks)
  squares: 'URK_CUR_URK_SS_NAMESTI_P', // Náměstí, návsi, prostranství
  water: 'URK_CUR_URK_SS_VODASPOJITA_P', // Voda spojitá (continuous water, incl. Čertovka)
};
const FETCH_BBOX = [14.396, 50.080, 14.428, 50.093]; // lon/lat, a bit wider than the play rect
const ORIGIN = { lat: 50.0866, lon: 14.4108 }; // Charles Bridge, mid-river
const RECT = { x0: -700, x1: 960, y0: -430, y1: 420 }; // play area in local metres (x east, y north)
const MAX_BYTES = 300_000;

// Known landmark points (lat, lon): used only to name squares and to assert geography.
const P = {
  oldTownSquare: [50.08755, 14.42103],
  malostranskeNam: [50.08796, 14.40423], // lower (Dolní) part, east of St Nicholas
  kampa: [50.08479, 14.40842],
  // bridge towers: replaced by OSM outline centroids in build()
  oldTownBridgeTower: [50.08630, 14.41370],
  lesserTownBridgeTower: [50.08720, 14.40690],
};

const KX = Math.cos((ORIGIN.lat * Math.PI) / 180) * 111320;
const KY = 110574;
const proj = ([lon, lat]) => [(lon - ORIGIN.lon) * KX, (lat - ORIGIN.lat) * KY];
const projLL = ([lat, lon]) => proj([lon, lat]);

// ---------- geometry helpers ----------
const ringArea = (r) => { let a = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j][0] - r[i][0]) * (r[j][1] + r[i][1]); return a / 2; }; // >0 = CCW
const polyArea = (p) => Math.abs(ringArea(p[0])) - p.slice(1).reduce((s, h) => s + Math.abs(ringArea(h)), 0);
const multiArea = (m) => m.reduce((s, p) => s + polyArea(p), 0);
const inRing = ([x, y], r) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [xi, yi] = r[i], [xj, yj] = r[j]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c; } return c; };
const inPoly = (pt, p) => inRing(pt, p[0]) && !p.slice(1).some((h) => inRing(pt, h));
const inMulti = (pt, m) => m.some((p) => inPoly(pt, p));

function simplify(ring, tol) { // Douglas–Peucker on a closed ring (first point != last)
  if (ring.length < 5) return ring;
  const keep = new Uint8Array(ring.length); keep[0] = keep[ring.length - 1] = 1;
  const stack = [[0, ring.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop(); const [ax, ay] = ring[a], [bx, by] = ring[b];
    const dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy) || 1e-9; let md = 0, mi = -1;
    for (let i = a + 1; i < b; i++) { const d = Math.abs(dy * ring[i][0] - dx * ring[i][1] + bx * ay - by * ax) / len; if (d > md) { md = d; mi = i; } }
    if (md > tol) { keep[mi] = 1; stack.push([a, mi], [mi, b]); }
  }
  return ring.filter((_, i) => keep[i]);
}
const openRing = (r) => (r.length > 1 && r[0][0] === r.at(-1)[0] && r[0][1] === r.at(-1)[1] ? r.slice(0, -1) : r);
const closeRing = (r) => [...r, r[0]];
const rectPoly = [[[RECT.x0, RECT.y0], [RECT.x1, RECT.y0], [RECT.x1, RECT.y1], [RECT.x0, RECT.y1], [RECT.x0, RECT.y0]]];

// geojson Polygon/MultiPolygon -> projected multipolygon (closed rings, as polygon-clipping wants)
function toMulti(geom) {
  const polys = geom.type === 'Polygon' ? [geom.coordinates] : geom.type === 'MultiPolygon' ? geom.coordinates : [];
  return polys.map((p) => p.map((r) => r.map(proj)));
}
// clean a multipolygon: simplify, round to 0.1 m, drop slivers; returns open rings
function clean(m, tol = 0.6, minArea = 4) {
  const out = [];
  for (const p of m) {
    const rings = p.map((r) => simplify(openRing(r), tol).map(([x, y]) => [Math.round(x * 10) / 10, Math.round(y * 10) / 10]));
    const ok = (r) => r.length >= 3 && Math.abs(ringArea(r)) >= minArea;
    if (ok(rings[0])) out.push([rings[0], ...rings.slice(1).filter(ok)]);
  }
  return out;
}
const enc = (rings) => rings.map((r) => r.flatMap(([x, y]) => [Math.round(x * 10), Math.round(y * 10)])); // decimetre ints
const dec = (rings) => rings.map((r) => { const o = []; for (let i = 0; i < r.length; i += 2) o.push([r[i] / 10, r[i + 1] / 10]); return o; });

// ---------- fetch ----------
async function layer(name) {
  const f = new URL(`${name}.geojson`, RAW);
  if (!fs.existsSync(f)) {
    const q = new URLSearchParams({ where: '1=1', geometry: FETCH_BBOX.join(','), geometryType: 'esriGeometryEnvelope', inSR: '4326', spatialRel: 'esriSpatialRelIntersects', outSR: '4326', outFields: '*', f: 'geojson' });
    const res = await fetch(`${IPR}${name}/FeatureServer/0/query?${q}`);
    if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`);
    fs.mkdirSync(RAW, { recursive: true }); fs.writeFileSync(f, await res.text());
  }
  return JSON.parse(fs.readFileSync(f, 'utf8')).features;
}

async function build() {
  const clip = (m) => (m.length ? pc.intersection(rectPoly, m) : []);
  const water = clean(pc.union(clip((await layer(LAYERS.water)).flatMap((f) => toMulti(f.geometry)))), 0.8, 20);
  const waterClosed = water.map((p) => p.map(closeRing));

  const squaresRaw = (await layer(LAYERS.squares)).flatMap((f) => clip(toMulti(f.geometry)).map((p) => clean([p])[0]).filter(Boolean));
  const named = { oldTownSquare: 'Staroměstské náměstí', malostranskeNam: 'Malostranské náměstí' };
  const squares = squaresRaw.map((rings) => {
    const key = Object.keys(named).find((k) => inPoly(projLL(P[k]), rings));
    return { name: key ? named[key] : null, rings };
  });
  const squaresClosed = squares.map((s) => s.rings.map(closeRing));

  const osm = JSON.parse(fs.readFileSync(new URL('../data/osm_bridge.json', import.meta.url), 'utf8')).elements;
  const bw = osm.find((e) => e.tags.name === 'Karlův most');
  const bridge = clean([[bw.geometry.map((g) => proj([g.lon, g.lat]))]], 0.5)[0];
  const centroid = (name) => { const g = osm.find((e) => e.tags.name === name).geometry; return [g.reduce((a, q) => a + q.lat, 0) / g.length, g.reduce((a, q) => a + q.lon, 0) / g.length]; };
  P.oldTownBridgeTower = centroid('Staroměstská mostecká věž');
  P.lesserTownBridgeTower = centroid('Malostranská mostecká věž');
  // deck centreline: OSM pedestrian ways west→east, from tower to tower
  const way = (id) => osm.find((e) => e.id === id).geometry.map((g) => [g.lat, g.lon]);
  const deckLL = [P.lesserTownBridgeTower, ...way(132415117), ...way(1234073376).slice(1), ...way(4053134).slice(1), P.oldTownBridgeTower];
  const deck = deckLL.map((q) => projLL(q).map((n) => Math.round(n * 10)));

  const blocks = [];
  for (const f of await layer(LAYERS.blocks)) {
    let m = clip(toMulti(f.geometry));
    if (!m.length) continue;
    // ponytail: blocks should never overlap water/squares in IPR data; subtract anyway so houses can't reach them
    if (waterClosed.length) m = pc.difference(m, waterClosed);
    if (squaresClosed.length && m.length) m = pc.difference(m, squaresClosed);
    for (const rings of clean(m, 0.5, 60)) {
      blocks.push({ id: blocks.length, built: +(f.properties.zastavenost ?? 0.5).toFixed(2), rings });
    }
  }

  const board = {
    credit: 'data base © IPR Praha (CC BY 4.0); Karlův most outline © OpenStreetMap contributors (ODbL)',
    origin: ORIGIN, rect: RECT, units: 'dm',
    landmarks: Object.fromEntries(Object.entries(P).map(([k, v]) => [k, projLL(v).map((n) => Math.round(n))])),
    blocks: blocks.map((b) => ({ id: b.id, built: b.built, r: enc(b.rings) })),
    water: water.map(enc),
    land: clean(pc.difference(rectPoly, waterClosed), 0.3, 20).map(enc), // ground = play rect minus water
    squares: squares.map((s) => ({ name: s.name, r: enc(s.rings) })),
    bridge: enc(bridge),
    deck: deck.flat(), // centreline, dm
  };
  fs.writeFileSync(OUT, JSON.stringify(board));
}

// ---------- self-test (asserts founder cases 1–5 on the data) ----------
function selfTest() {
  const assert = (c, msg) => { if (!c) { console.error('FAIL:', msg); process.exitCode = 1; throw new Error(msg); } console.log('ok  ', msg); };
  const bytes = fs.statSync(OUT).size;
  const b = JSON.parse(fs.readFileSync(OUT, 'utf8'));
  const blocks = b.blocks.map((x) => dec(x.r));
  const water = b.water.map(dec);
  const squares = b.squares.map((s) => ({ name: s.name, rings: dec(s.rings ?? s.r) }));
  const bridge = dec(b.bridge);
  const L = b.landmarks;

  assert(bytes < MAX_BYTES, `board.json is ${(bytes / 1024).toFixed(0)} KB (< ${MAX_BYTES / 1000} KB)`);
  assert(blocks.length >= 60, `${blocks.length} blocks`);
  assert(b.credit.includes('data base © IPR Praha'), 'credit text present');
  // FC1: river runs roughly north-south through the middle, Old Town east, Malá Strana west
  const wet = (x, y) => inMulti([x, y], water);
  const riverXAt = (y) => { const xs = []; for (let x = -300; x <= 300; x += 5) if (wet(x, y)) xs.push(x); return xs.length ? (xs[0] + xs.at(-1)) / 2 : NaN; };
  const [rs, rn] = [riverXAt(-350), riverXAt(250)];
  assert(Number.isFinite(rs) && Number.isFinite(rn), `Vltava present at south (x≈${rs}) and north (x≈${rn}) edges`);
  assert(Math.abs(rn - rs) < 400, 'Vltava runs roughly north-south (drift < 400 m over 600 m)');
  assert(L.oldTownSquare[0] > riverXAt(L.oldTownSquare[1] > 250 ? 250 : L.oldTownSquare[1]) , 'Old Town Square is east of the river');
  assert(L.malostranskeNam[0] < riverXAt(Math.min(L.malostranskeNam[1], 250)), 'Malostranské náměstí is west of the river');
  // FC2: Charles Bridge spans the water between the two bridge towers
  const bxs = bridge[0].map((p) => p[0]);
  assert(Math.min(...bxs) < L.lesserTownBridgeTower[0] + 30 && Math.max(...bxs) > L.oldTownBridgeTower[0] - 30, 'Charles Bridge reaches both bridge towers');
  const deckPts = dec([b.deck])[0];
  assert(deckPts.slice(2, -1).every((q) => inPoly(q, bridge)), 'deck centreline runs inside the bridge outline'); // [1] sits on the outline's end edge
  const overWater = bridge[0].filter((q) => wet(...q)).length / bridge[0].length;
  assert(overWater > 0.4, `Charles Bridge crosses the Vltava (${(overWater * 100).toFixed(0)}% of its outline over water)`);
  // FC3: Kampa is land, cut from Malá Strana by Čertovka (water between Kampa and the Malá Strana bank)
  const [kx, ky] = L.kampa;
  assert(!wet(kx, ky) && blocks.some((p) => inPoly([kx, ky], p)), 'Kampa is land with a block on it');
  let cert = false; for (let x = kx - 150; x < kx; x += 1) if (wet(x, ky)) cert = true;
  assert(cert, 'Čertovka: water west of Kampa');
  // FC4: the two squares exist, are open, and no block covers them
  for (const n of ['Staroměstské náměstí', 'Malostranské náměstí']) {
    const s = squares.find((q) => q.name === n);
    assert(s && polyArea(s.rings) > 3000, `${n} is an open square (${s ? polyArea(s.rings).toFixed(0) : 0} m²)`);
  }
  assert(!blocks.some((p) => inPoly(L.oldTownSquare, p) || inPoly(L.malostranskeNam, p)), 'no block covers either square centre');
  // FC5: blocks never overlap water or squares (sampled per block at its vertices' inward midpoints)
  let bad = 0;
  for (const p of blocks) {
    const r = p[0]; for (let i = 0; i < r.length; i++) { const c = [(r[i][0] + r[(i + 2) % r.length][0]) / 2, (r[i][1] + r[(i + 2) % r.length][1]) / 2]; if (inPoly(c, p) && (wet(...c) || squares.some((s) => inPoly(c, s.rings)))) bad++; }
  }
  assert(bad === 0, `no block sample point lies in water or a square (${bad} bad)`);
  const wa = multiArea(water), ba = blocks.reduce((s, p) => s + polyArea(p), 0);
  console.log(`info: water ${(wa / 1e4).toFixed(1)} ha, blocks ${(ba / 1e4).toFixed(1)} ha, squares ${squares.length}`);
}

if (!process.argv.includes('--test')) await build();
selfTest();
