// Pure board logic: decode IPR blocks, cut them into house lots, and the Townscaper-like growth rules.
// No three.js here so `npm test` can run it in plain Node.
export type V2 = [number, number];
export type Rings = V2[][];

export const CELL = 9; // lot width/depth in metres (a narrow Prague burgher house)
export const FRONT_DEPTH = 20; // lots only along the block edge: courtyards stay open, like the real blocks
export const INSET = 0.3; // keep walls this far inside the block outline

export const decode = (rings: number[][]): Rings =>
  rings.map((r) => { const o: V2[] = []; for (let i = 0; i < r.length; i += 2) o.push([r[i] / 10, r[i + 1] / 10]); return o; });

export function inRing([x, y]: V2, r: V2[]): boolean {
  let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, yi] = r[i], [xj, yj] = r[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}
export const inPoly = (p: V2, rings: Rings) => inRing(p, rings[0]) && !rings.slice(1).some((h) => inRing(p, h));

export function distToEdges([x, y]: V2, rings: Rings): number {
  let d = Infinity;
  for (const r of rings) for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [ax, ay] = r[j], [bx, by] = r[i], dx = bx - ax, dy = by - ay;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
    d = Math.min(d, Math.hypot(x - ax - t * dx, y - ay - t * dy));
  }
  return d;
}

export interface Lot { key: string; block: number; i: number; j: number; c: V2; ax: V2; ay: V2 }

/** Grid of lots aligned to the block's longest edge; every lot corner lies inside the block (minus INSET). */
export function blockLots(block: number, rings: Rings): Lot[] {
  const r = rings[0];
  let best = 0, ax: V2 = [1, 0];
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const dx = r[i][0] - r[j][0], dy = r[i][1] - r[j][1], l = Math.hypot(dx, dy);
    if (l > best) { best = l; ax = [dx / l, dy / l]; }
  }
  const ay: V2 = [-ax[1], ax[0]];
  const o = r[0];
  const loc = (p: V2): V2 => [(p[0] - o[0]) * ax[0] + (p[1] - o[1]) * ax[1], (p[0] - o[0]) * ay[0] + (p[1] - o[1]) * ay[1]];
  const world = (u: number, v: number): V2 => [o[0] + u * ax[0] + v * ay[0], o[1] + u * ax[1] + v * ay[1]];
  let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
  for (const p of r) { const [u, v] = loc(p); u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
  const h = CELL / 2 - INSET;
  const ok = (p: V2) => inPoly(p, rings) && distToEdges(p, rings) >= INSET * 0.99;
  const lots: Lot[] = [];
  for (let i = Math.floor(u0 / CELL); i * CELL < u1; i++) for (let j = Math.floor(v0 / CELL); j * CELL < v1; j++) {
    const cu = (i + 0.5) * CELL, cv = (j + 0.5) * CELL, c = world(cu, cv);
    if (!ok(c) || distToEdges(c, rings) > FRONT_DEPTH) continue;
    const corners = [world(cu - h, cv - h), world(cu + h, cv - h), world(cu + h, cv + h), world(cu - h, cv + h)];
    if (!corners.every(ok)) continue;
    // edge midpoints too, so a lot can't straddle a narrow notch in the outline
    if (![world(cu, cv - h), world(cu + h, cv), world(cu, cv + h), world(cu - h, cv)].every(ok)) continue;
    lots.push({ key: `${block}:${i}:${j}`, block, i, j, c, ax, ay });
  }
  return lots;
}

/** Deterministic per-lot pick from a palette (unsigned: `>>` once gave negative indices and white roofs). */
export function pick<T>(key: string, list: readonly T[], salt = 0): T {
  let h = 2166136261 ^ salt;
  for (const c of key) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return list[(h >>> 0) % list.length];
}

/** Which side of the lot faces the street: the side whose midpoint is nearest the block edge. */
export function front(l: Lot, rings: Rings): { f: V2; alongI: boolean } {
  const opts: [V2, boolean][] = [[l.ay, false], [[-l.ay[0], -l.ay[1]], false], [l.ax, true], [[-l.ax[0], -l.ax[1]], true]];
  let best = opts[0], bd = Infinity;
  for (const o of opts) {
    const p: V2 = [l.c[0] + (o[0][0] * CELL) / 2, l.c[1] + (o[0][1] * CELL) / 2];
    const d = inPoly(p, rings) ? distToEdges(p, rings) : 0;
    if (d < bd) { bd = d; best = o; }
  }
  return { f: best[0], alongI: best[1] };
}

// ---------- growth rules ----------
export type Roof = 'gable' | 'tower';
export interface House { floors: number; roof: Roof; arch: boolean; ridgeAlongJ: boolean }
export const MAX_FLOORS = 5;

const nb = (l: Lot, di: number, dj: number) => `${l.block}:${l.i + di}:${l.j + dj}`;

/** One tap on a lot. Returns the new house (or the same one if it is already finished). */
export function tap(l: Lot, houses: Map<string, House>): House {
  const get = (di: number, dj: number) => houses.get(nb(l, di, dj));
  const cur = houses.get(l.key);
  let h: House;
  if (!cur) {
    // arch: an empty gap between two houses of 2+ floors becomes a gateway with a room over it
    const tall = (a?: House) => !!a && a.floors >= 2;
    const arch = (tall(get(-1, 0)) && tall(get(1, 0))) || (tall(get(0, -1)) && tall(get(0, 1)));
    h = { floors: arch ? 2 : 1, roof: 'gable', arch, ridgeAlongJ: false };
  } else if (cur.roof === 'tower') {
    return cur; // finished
  } else {
    h = { ...cur, floors: Math.min(MAX_FLOORS, cur.floors + 1) };
  }
  // tower: a 5-floor house standing 2+ floors over its neighbours (it needs at least one) gets a spire
  const around = [get(-1, 0), get(1, 0), get(0, -1), get(0, 1)];
  const maxN = Math.max(0, ...around.map((a) => a?.floors ?? 0));
  if (cur && h.floors >= MAX_FLOORS && maxN > 0 && h.floors - maxN >= 2) h.roof = 'tower';
  // ridge runs along the row: follow whichever axis has neighbours (street-parallel by default)
  h.ridgeAlongJ = !(get(-1, 0) || get(1, 0)) && !!(get(0, -1) || get(0, 1));
  houses.set(l.key, h);
  return h;
}
