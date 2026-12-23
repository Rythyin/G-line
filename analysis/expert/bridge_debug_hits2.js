'use strict';
/* 漏斗里那 3 个 combo 局面，AI 实际走了什么？是不是被更早的通道截走了？ */
const L = require('./lib.js');
const env = L.H.load();
const { A, G } = env;
for (let i = 0; i < 3; i++){
  L.H.newMatch(env, { size:'s' });
  G.diff = 'hard'; G.budgetOverride = 250;
  for (let pl = 0; pl < 200 && G.winner === null; pl++){
    const root = G.turn;
    const ms = A.movesAt(G.pos, G.restrict);
    const r = A.computeBridgePoints(G.owner, root, 24, 25);
    let combo = null;
    if (!r.cut && (r.pts||[]).length){
      const cuts = new Set(); for (const p of r.pts) for (const k of (p.cuts||[])) cuts.add(k);
      const legal = ms.filter(m => cuts.has(m.k));
      if (legal.length){
        const comboList = [];
        for (const m of legal){
          const prev = G.owner.get(m.k); G.owner.set(m.k, root);
          const pT = A.pathTriggered(G.pos, m.to, m.k, root, G.owner), bT = A.isBoundary(m.to);
          if (pT || bT){
            const op=G.pos, orr=G.restrict; G.pos=m.to; G.restrict=bT;
            let tm=null; try{ tm=A.vrtFindTrapMove(G.owner, root, 24);}catch(e){}
            G.pos=op; G.restrict=orr;
            if (tm) comboList.push(m.to);
          }
          if (prev === undefined) G.owner.delete(m.k); else G.owner.set(m.k, prev);
        }
        if (comboList.length) combo = comboList;
      }
    }
    if (combo){
      const tmDirect = A.vrtFindTrapMove(G.owner, root, 24);
      A.setBridgeMove(true);
      const mOn = A.aiThink();
      const hitsAfter = A.bridgeMoveHits();
      A.setBridgeMove(false);
      console.log('game', i, 'ply', G.ply, 'root', root, 'comboMoves', combo.join(','), '| directTrapMove', tmDirect && tmDirect.to, '| aiThinkOn ->', mOn && mOn.to, '| hits total', hitsAfter);
    }
    const m = A.aiThink();
    if (!m) break;
    L.H.play(env, m);
  }
}
