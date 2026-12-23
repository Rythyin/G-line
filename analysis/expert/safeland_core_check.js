'use strict';
/* winTable(自写) 与页面 exWin / computeVRT 逐点对照 + 解释器开销 */
const L = require('./lib.js');
const C = require('./safeland_core.js');
const env = L.H.load();
const { A, G } = env;

A.buildTables(); A.syncSearch();
const EA = C.makeEA(G);
const S = new Uint8Array(G.N), W = new Uint8Array(G.N), Good = new Uint8Array(G.N);
let boards = 0, diff = 0, diffV = 0;
const rng = L.mulberry32(4242);
for (let game = 0; game < 6; game++){
  L.H.newMatch(env, { size: 's' });
  for (let ply = 0; ply < 100 && G.winner === null; ply++){
    if (ply % 7 === 0){
      C.loadEA(G, EA, G.owner);
      A.syncSearch();
      for (const t of [0, 1]){
        const wt = C.winTable(G, EA, t, S, W, Good);
        const ew = A.exWin(t);
        const vrt = A.computeVRT(G.owner, t, 24);
        boards++;
        for (let v = 0; v < G.N; v++){
          if ((wt[v] > 0) !== (ew[v] > 0)) diff++;
          if ((ew[v] > 0) !== (vrt[v] > 0)) diffV++;
        }
      }
    }
    const ms = A.movesAt(G.pos, G.restrict); if (!ms.length) break;
    const cand = ms.filter(m => m.to !== G.T[1 - G.turn]);
    L.H.play(env, (cand.length ? cand : ms)[Math.floor(rng() * (cand.length ? cand.length : ms.length))]);
  }
}
console.log(JSON.stringify({ boards, diff_winTable_vs_exWin: diff, diff_exWin_vs_vrt24: diffV }));

/* 计时 */
C.loadEA(G, EA, G.owner);
const T = 20000;
let t0 = performance.now();
for (let i = 0; i < T; i++){ C.winTable(G, EA, 0, S, W, Good); }
let ms1 = performance.now() - t0;
t0 = performance.now();
for (let i = 0; i < T; i++){ A.exWin(0); }
let ms2 = performance.now() - t0;
const out = new Uint8Array(G.N);
t0 = performance.now();
for (let i = 0; i < T; i++){ C.turnClosure(G, EA, 0, G.pos, G.pos, false, S, null); }
let ms3 = performance.now() - t0;
console.log(JSON.stringify({ winTable_us: +(1000 * ms1 / T).toFixed(2), exWin_us: +(1000 * ms2 / T).toFixed(2), closure_us: +(1000 * ms3 / T).toFixed(2) }));
process.exit(0);
