'use strict';
/* baseline 决策点：
   1) 有穷 Q_opt 必败状态（mover 真必败）分布/结果
   2) 防守：mover 实际 quiet 着法是否让对手拿到「sound killer」（对手有安静出口使 mover Q_opt 必败）；
      是否存在不给的替代 quiet 候选。
   3) 进攻：mover 是否存在 sound killer 着法（quiet 出口使对手 Q_opt 必败），实际选了没。 */
const fs = require('fs');
const L = require('./lib.js');
const C = require('./safeland_core.js');
const Q = require('./qopt_lib.js');
const env = L.H.load();
const { A, G } = env;
const FILE = process.argv[2] || 'out/baseline_hard_hard_s.json';
const NG = +(process.argv[3] || 999);
const data = JSON.parse(fs.readFileSync(__dirname + '/' + FILE, 'utf8'));
const EA = C.makeEA(G);
const b0 = Q.mkBuf(G), b1 = Q.mkBuf(G), b2 = Q.mkBuf(G);

function isQuiet(mover, to, k){
  if (C.isB(G, to)) return false;
  for (const x of G.NB[to]) if (x.k !== k && EA[x.k] === mover) return false;
  return true;
}
const agg = {
  decisions:0, quietDec:0,
  doomedStates:0, doomedWins:0,
  actualGivesSK:0, actualGivesSK_lost:0, hadCleanAlt:0,
  hasSKStates:0, hasSKChosen:0, hasSKStatesWin:0, noSKStatesWin:0,
};
const t0 = Date.now();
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
    Q.loadEA(G, EA, G.owner);
    const cur = Q.qoptState(G, EA, mover, G.pos, anchor, G.restrict, b0);
    agg.decisions++;
    const moverWin = (g.winner === mover);
    if (!cur.win && cur.safeOpt === 0){ agg.doomedStates++; if (moverWin) agg.doomedWins++; }
    /* actual move threat & killer */
    const aq = isQuiet(mover, m.to, m.k);
    if (aq && m.to !== G.T[mover]){
      agg.quietDec++;
      const old = EA[m.k]; EA[m.k] = mover;
      const oppSK = Q.hasSoundKiller(G, EA, 1 - mover, m.to, m.to, false, b1, b2);
      EA[m.k] = old;
      if (oppSK){
        agg.actualGivesSK++; if (!moverWin) agg.actualGivesSK_lost++;
        /* alternatives */
        let clean = false;
        for (const c of ms){
          if (c.to === G.T[1 - mover] || c.to === G.T[mover]) continue;
          if (!isQuiet(mover, c.to, c.k)) continue;
          const o = EA[c.k]; EA[c.k] = mover;
          const sk = Q.hasSoundKiller(G, EA, 1 - mover, c.to, c.to, false, b1, b2);
          EA[c.k] = o;
          if (!sk){ clean = true; break; }
        }
        if (clean) agg.hadCleanAlt++;
      }
    }
    /* mover 是否有 sound killer（quiet 出口） */
    const sk = Q.hasSoundKiller(G, EA, mover, G.pos, anchor, G.restrict, b1, b2);
    if (sk){
      agg.hasSKStates++; if (moverWin) agg.hasSKStatesWin++;
      if (aq && sk.to === m.to && sk.k === m.k) agg.hasSKChosen++;
    } else { if (moverWin) agg.noSKStatesWin++; }
    L.H.play(env, m);
  }
}
agg.sec = ((Date.now() - t0) / 1000).toFixed(1);
console.log(JSON.stringify(agg, null, 1));
process.exit(0);
