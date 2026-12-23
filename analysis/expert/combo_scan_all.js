'use strict';
/* 统计「触发续走 → 同回合 vrtFindTrapMove 可交付陷阱」的连招（不限于桥割），
   并标记其中属于桥割的占比。quiet / chain 分开。 */
const fs = require('fs');
const L = require('./lib.js');
const env = L.H.load();
const { A, G } = env;
const files = ['out/baseline_hard_hard_s.json','out/final_official_expert1600_vs_hard800_64.json','out/proto20_turn1600_fixed_32.json'];
const res = { quiet:{tot:0, comboPos:0, comboMoves:0, bridgeComboPos:0}, chain:{tot:0, comboPos:0, comboMoves:0, bridgeComboPos:0} };
const list = [];
for (const f of files){
  const data = JSON.parse(fs.readFileSync(f, 'utf8'));
  for (const g of data.games){
    L.H.newMatch(env, { size:'s' });
    for (let i = 0; i < g.moves.length; i++){
      const lg = A.movesAt(G.pos, G.restrict).find(x => x.to === g.moves[i].to);
      if (!lg) break;
      const kind = G.chain === 0 ? 'quiet' : 'chain';
      res[kind].tot++;
      if (G.ply >= 2){
        const ms = A.movesAt(G.pos, G.restrict);
        const root = G.turn;
        let combo = 0;
        for (const m of ms){
          if (m.to === G.T[root] || m.to === G.T[1-root]) continue;
          const prev = G.owner.get(m.k);
          G.owner.set(m.k, root);
          const pT = A.pathTriggered(G.pos, m.to, m.k, root, G.owner);
          const bT = A.isBoundary(m.to);
          if (pT || bT){
            const op=G.pos, or=G.restrict;
            G.pos = m.to; G.restrict = bT;
            let tm = null; try { tm = A.vrtFindTrapMove(G.owner, root, 24); } catch(e){}
            G.pos = op; G.restrict = or;
            if (tm){ combo++; }
          }
          if (prev === undefined) G.owner.delete(m.k); else G.owner.set(m.k, prev);
        }
        if (combo){ res[kind].comboPos++; res[kind].comboMoves += combo; }
      }
      L.H.play(env, lg);
    }
  }
}
console.log(JSON.stringify(res));
