'use strict';
/* 盘点：立即 quiet 出口的 sound killer（对手 Q_opt=false）机会与命中 */
const fs = require('fs');
const L = require('./lib.js');
const C = require('./safeland_core.js');
const Q = require('./qopt_lib.js');
const env = L.H.load();
const { A, G } = env;
const FILE = process.argv[2] || 'out/baseline_hard_hard_s.json';
const data = JSON.parse(fs.readFileSync(__dirname + '/' + FILE, 'utf8'));
const EA = C.makeEA(G);
const b0 = Q.mkBuf(G), b1 = Q.mkBuf(G), b2 = Q.mkBuf(G);
function isQuiet(mover, to, k){
  if (C.isB(G, to)) return false;
  for (const x of G.NB[to]) if (x.k !== k && EA[x.k] === mover) return false;
  return true;
}
const agg = { decisions:0, statesAnySK:0, statesAnySKWin:0, statesImmSK:0, statesImmSKWin:0,
  statesMultiOnlySK:0, immHits:0, immChosen:0, multiHits:0, multiChosen:0, candidates:0 };
const samples = [];
for (const g of data.games){
  if (g.winner === null || g.winner < 0) continue;
  L.H.newMatch(env, { size: data.size || 's' });
  let anchor = G.pos;
  for (let i = 0; i < g.moves.length; i++){
    if (G.winner !== null) break;
    if (G.chain === 0) anchor = G.pos;
    const mover = G.turn, rec = g.moves[i];
    const ms = A.movesAt(G.pos, G.restrict);
    const m = ms.find(x => x.to === rec.to); if (!m) break;
    if (G.ply >= 4){
      Q.loadEA(G, EA, G.owner);
      const moverWin = (g.winner === mover);
      agg.decisions++;
      /* closure exits + sound killer check */
      const cl = C.turnClosure(G, EA, mover, G.pos, anchor, G.restrict, b0.S, null);
      let anySK = null, immSK = null, multiSK = null, nSK = 0;
      if (!cl.win){
        for (const e of cl.exits){
          const old = EA[e.k]; EA[e.k] = mover;
          const opp = Q.qoptState(G, EA, 1 - mover, e.v, e.v, false, b1);
          const doomed = !opp.win && opp.safeOpt === 0;
          EA[e.k] = old;
          if (!doomed) continue;
          nSK++;
          const isImm = ms.some(x => x.k === e.k && x.to === e.v);
          if (!anySK) anySK = e;
          if (isImm && !immSK) immSK = e;
          if (!isImm && !multiSK) multiSK = e;
        }
      }
      if (anySK){ agg.statesAnySK++; if (moverWin) agg.statesAnySKWin++; }
      if (immSK){
        agg.statesImmSK++; if (moverWin) agg.statesImmSKWin++;
        agg.immHits++; if (m.to === immSK.v && m.k === immSK.k) agg.immChosen++;
        if (samples.length < 20) samples.push({ seed:g.seed, ply:G.ply, chain:G.chain, kTo:immSK.v, chosen:m.to, chosenIsSK:(m.to===immSK.v&&m.k===immSK.k), moverWin, nSK });
      }
      if (!immSK && multiSK){ agg.statesMultiOnlySK++; agg.multiHits++; if (m.to === multiSK.v && m.k === multiSK.k) agg.multiChosen++; }
      agg.candidates += nSK;
    }
    L.H.play(env, m);
  }
}
console.log(JSON.stringify(agg, null, 1));
console.log(JSON.stringify(samples));
process.exit(0);
