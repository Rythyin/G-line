'use strict';
/* 防守视角：根节点每个候选（安静）走后，对手是否有 killer？
   统计 baseline 对局里 hard 的实际着法及其替代：是否送了对手 killer。 */
const fs = require('fs');
const L = require('./lib.js');
const C = require('./safeland_core.js');
const T = require('./threat_lib.js');
const env = L.H.load();
const { A, G } = env;
const FILE = process.argv[2] || 'out/baseline_hard_hard_s.json';
const NG = +(process.argv[3] || 3);
const data = JSON.parse(fs.readFileSync(__dirname + '/' + FILE, 'utf8'));
const EA = C.makeEA(G);
const b0 = T.mkBuf(G), b1 = T.mkBuf(G), b2 = T.mkBuf(G);

function isQuiet(mover, m){
  if (C.isB(G, m.to)) return false;
  for (const x of G.NB[m.to]) if (x.k !== m.k && EA[x.k] === mover) return false;
  return true;
}
const agg = {
  decisions: 0, quietDecisions: 0,
  actualGivesKiller: 0, alternativesCleanExist: 0, choseBadHadChoice: 0,
  givesKillerAndMoverLost: 0, chosenClean: 0,
  statesWithSomeClean: 0,
};
const samples = [];
let t0 = Date.now();
for (const g of data.games.slice(0, NG)){
  if (g.winner === null || g.winner < 0) continue;
  L.H.newMatch(env, { size: data.size || 's' });
  let anchor = G.pos;
  for (let i = 0; i < g.moves.length; i++){
    if (G.winner !== null) break;
    if (G.chain === 0) anchor = G.pos;
    const mover = G.turn, rec = g.moves[i];
    const ms = A.movesAt(G.pos, G.restrict);
    const m = ms.find(x => x.to === rec.to); if (!m) break;
    T.loadEA(G, EA, G.owner);
    agg.decisions++;
    if (G.chain === 0 || G.chain > 0){
      /* 先判定实际着法是否 quiet */
      const aq = isQuiet(mover, m);
      if (aq && m.to !== G.T[mover]){
        agg.quietDecisions++;
        let actualBad = false, anyClean = false;
        const oldM = EA[m.k]; EA[m.k] = mover;
        const ao = {};
        actualBad = T.hasKiller(G, EA, 1 - mover, m.to, m.to, false, b1, b2, ao);
        EA[m.k] = oldM;
        /* 遍历其它候选 quiet */
        for (const c of ms){
          if (c.to === G.T[1 - mover] || c.to === G.T[mover]) continue;
          const old = EA[c.k]; EA[c.k] = mover;
          const q = isQuiet(mover, c);
          if (q){
            const o = {};
            const bad = T.hasKiller(G, EA, 1 - mover, c.to, c.to, false, b1, b2, o);
            if (!bad) anyClean = true;
          }
          EA[c.k] = old;
        }
        if (anyClean) agg.statesWithSomeClean++;
        if (actualBad){
          agg.actualGivesKiller++;
          if (g.winner !== mover) agg.givesKillerAndMoverLost++;
          if (anyClean){
            agg.choseBadHadChoice++;
            if (samples.length < 12) samples.push({ seed:g.seed, ply:G.ply, mover, from:G.pos, to:m.to, lost:g.winner!==mover });
          }
        } else agg.chosenClean++;
      }
    }
    L.H.play(env, m);
  }
}
agg.sec = ((Date.now() - t0) / 1000).toFixed(1);
console.log(JSON.stringify(agg, null, 1));
console.log(JSON.stringify(samples));
process.exit(0);
