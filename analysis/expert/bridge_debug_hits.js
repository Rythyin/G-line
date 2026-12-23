'use strict';
/* 为什么对局里 bridgeComboMove 触发 0 次？
   分别统计每次 AI 走子时：① 有桥点吗 ② 有合法桥割吗 ③ 桥割触发吗 ④ 触发后 vrtFindTrapMove 有结果吗 */
const L = require('./lib.js');
const env = L.H.load();
const { A, G } = env;
const stats = { moves:0, withPts:0, legalCut:0, trigCut:0, trapAfter:0 };
for (let i = 0; i < 3; i++){
  L.H.newMatch(env, { size:'s' });
  G.diff = 'hard'; G.budgetOverride = 250;
  for (let pl = 0; pl < 200 && G.winner === null; pl++){
    const root = G.turn;
    const ms = A.movesAt(G.pos, G.restrict);
    stats.moves++;
    const r = A.computeBridgePoints(G.owner, root, 24, 25);
    if (!r.cut && (r.pts||[]).length){
      stats.withPts++;
      const cuts = new Set(); for (const p of r.pts) for (const k of (p.cuts||[])) cuts.add(k);
      const legal = ms.filter(m => cuts.has(m.k));
      if (legal.length){
        stats.legalCut++;
        let trigs = 0, traps = 0;
        for (const m of legal){
          const prev = G.owner.get(m.k); G.owner.set(m.k, root);
          const pT = A.pathTriggered(G.pos, m.to, m.k, root, G.owner), bT = A.isBoundary(m.to);
          if (pT || bT){
            trigs++;
            const op=G.pos, orr=G.restrict; G.pos=m.to; G.restrict=bT;
            let tm=null; try{ tm=A.vrtFindTrapMove(G.owner, root, 24);}catch(e){}
            G.pos=op; G.restrict=orr;
            if (tm) traps++;
          }
          if (prev === undefined) G.owner.delete(m.k); else G.owner.set(m.k, prev);
        }
        if (trigs) stats.trigCut++;
        if (traps) stats.trapAfter++;
      }
    }
    const m = A.aiThink();
    if (!m) break;
    L.H.play(env, m);
  }
}
console.log(JSON.stringify(stats));
