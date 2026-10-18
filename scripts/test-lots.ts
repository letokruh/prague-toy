// Self-test for src/lots.ts against the real board (founder case 5: houses only inside blocks).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { blockLots, decode, inPoly, pick, tap, CELL, INSET, MAX_FLOORS, type House, type Lot, type V2 } from '../src/lots.ts';

const board = JSON.parse(fs.readFileSync(new URL('../public/board.json', import.meta.url), 'utf8'));
const water = board.water.map(decode);
const squares = board.squares.map((s: { r: number[][] }) => decode(s.r));
const blocks = board.blocks.map((b: { r: number[][] }) => decode(b.r));

let total = 0, withLots = 0;
for (let b = 0; b < blocks.length; b++) {
  const lots = blockLots(b, blocks[b]);
  total += lots.length; if (lots.length) withLots++;
  for (const l of lots) {
    const h = CELL / 2 - INSET;
    for (const [su, sv] of [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, 0]]) {
      const p: V2 = [l.c[0] + su * h * l.ax[0] + sv * h * l.ay[0], l.c[1] + su * h * l.ax[1] + sv * h * l.ay[1]];
      assert.ok(inPoly(p, blocks[b]), `lot ${l.key} corner inside its block`);
      assert.ok(!water.some((w: V2[][]) => inPoly(p, w)), `lot ${l.key} not in the Vltava`);
      assert.ok(!squares.some((s: V2[][]) => inPoly(p, s)), `lot ${l.key} not on a square`);
    }
  }
}
assert.ok(total > 1500, `enough lots (${total})`);
assert.ok(withLots / blocks.length > 0.8, `most blocks have lots (${withLots}/${blocks.length})`);
console.log(`ok   ${total} lots in ${withLots}/${blocks.length} blocks, all inside blocks, none in water or squares`);

// growth rules on a synthetic row of lots
const lot = (i: number, j = 0): Lot => ({ key: `0:${i}:${j}`, block: 0, i, j, c: [i * CELL, j * CELL], ax: [1, 0], ay: [0, 1] });
const hs = new Map<string, House>();
assert.equal(tap(lot(0), hs).floors, 1, 'first tap raises a 1-floor house');
assert.equal(tap(lot(0), hs).floors, 2, 'second tap adds a floor');
for (let k = 0; k < 5; k++) tap(lot(0), hs);
assert.equal(hs.get('0:0:0')!.roof, 'gable', 'a lone house stays gabled even at 5 floors');
tap(lot(1), hs); tap(lot(1), hs);
const twr = new Map<string, House>([['0:1:0', { floors: 2, roof: 'gable', arch: false, ridgeAlongJ: false }]]);
for (let k = 0; k < 5; k++) tap(lot(0), twr);
assert.equal(twr.get('0:0:0')!.roof, 'tower', 'a 5-floor house 2+ floors over its neighbour becomes a tower');
assert.deepEqual(tap(lot(0), twr), twr.get('0:0:0'), 'a tower is finished');
const row = new Map<string, House>();
for (let k = 0; k < 2; k++) { tap(lot(0), row); tap(lot(2), row); }
const gate = tap(lot(1), row);
assert.ok(gate.arch && gate.floors === 2, 'the gap between two 2-floor houses becomes an arch');
for (let k = 0; k < 10; k++) tap(lot(5), row), tap(lot(6), row);
assert.ok(row.get('0:5:0')!.floors <= MAX_FLOORS, 'floors capped');
assert.equal(row.get('0:5:0')!.roof, 'gable', 'houses that grow together stay gabled');
assert.equal(tap(lot(9, 0), new Map([['0:9:1', { floors: 1, roof: 'gable', arch: false, ridgeAlongJ: false } as House]])).ridgeAlongJ, true, 'ridge follows the neighbour axis');
const pal = ['a', 'b', 'c', 'd'];
let allLots = 0;
for (let b = 0; b < blocks.length; b++) for (const l of blockLots(b, blocks[b])) { allLots++; for (const s of [0, 1, 2]) assert.ok(pick(l.key, pal, s) !== undefined, `palette pick defined for ${l.key}`); }
console.log(`ok   growth rules: storey, tower, arch, cap, ridge; palette defined for all ${allLots} lots`);
