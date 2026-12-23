'use strict';
const L = require('./lib.js');
const C = require('./safeland_core.js');
const env = L.H.load();
const { A, G } = env;
const EA = C.makeEA(G), S = new Uint8Array(G.N), W = new Uint8Array(G.N), Good = new Uint8Array(G.N);
const rng = L.mulberry32(4242);
outer:
for (let game = 0; game < 6; game++){
  L.H.newMatch(env, { size: 's' });
  for (let ply = 0; ply < 100 && G.winner === null; ply++){
    if (ply % 7 === 0){
      A.buildTables(); A.syncSearch();
      C.loadEA(G, EA, G.owner);
      for (const t of [0, 1]){
        const wt = C.winTable(G, EA, t, S, W, Good);
        const ew = A.exWin(t);
        const vrt = A.computeVRT(G.owner, t, 24);
        for (let v = 0; v < G.N; v++){
          if ((wt[v] > 0) !== (ew[v] > 0)){
            console.log('diff at game', game, 'ply', ply, 'turn', t, 'v', v, '(' + (v % G.W) + ',' + ((v / G.W) | 0) + ')', 'wt', wt[v], 'ew', ew[v], 'vrt24', vrt[v], 'isB', C.isB(G, v));
            console.log('  owner', [...G.owner].map(([k, c]) => ((k / G.N | 0) + '-' + (k % G.N) + ':' + c)).join(' '));
            console.log('  tgt', G.T[t], 'bad', G.T[1 - t], 'pos', G.pos, 'chain', G.chain, 'restrict', G.restrict);
            break outer;
          }
        }
      }
    }
    const ms = A.movesAt(G.pos, G.restrict); if (!ms.length) break;
    const cand = ms.filter(m => m.to !== G.T[1 - G.turn]);
    L.H.play(env, (cand.length ? cand : ms)[Math.floor(rng() * (cand.length ? cand.length : ms.length))]);
  }
}
process.exit(0);
