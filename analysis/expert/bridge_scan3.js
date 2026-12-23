'use strict';
/* 精确统计：quiet / chain 下，己方桥割 / 对方桥割的合法可走比例 */
const fs = require('fs');
const L = require('./lib.js');
const env = L.H.load();
const { A, G } = env;
const files = ['out/baseline_hard_hard_s.json','out/final_official_expert1600_vs_hard800_64.json','out/proto20_turn1600_fixed_32.json'];
const st = { quiet:{tot:0, own:0, opp:0, any:0}, chain:{tot:0, own:0, opp:0, any:0} };
const samples = [];
for (const f of files){
  const data = JSON.parse(fs.readFileSync(f, 'utf8'));
  for (const g of data.games){
    L.H.newMatch(env, { size:'s' });
    for (let i = 0; i < g.moves.length; i++){
      const lg = A.movesAt(G.pos, G.restrict).find(x => x.to === g.moves[i].to);
      if (!lg) break;
      const kind = G.chain === 0 ? 'quiet' : 'chain';
      st[kind].tot++;
      // 己方桥割
      let ownLegal = 0, oppLegal = 0;
      if (G.ply >= 4){
        const ms = A.movesAt(G.pos, G.restrict);
        const rO = A.computeBridgePoints(G.owner, G.turn, 24, 25);
        const cO = new Set(); for (const p of (rO.pts||[])) for (const k of (p.cuts||[])) cO.add(k);
        if (cO.size){ ownLegal = ms.filter(m => cO.has(m.k)).length; }
        if (!rO.cut){
          const rP = A.computeBridgePoints(G.owner, 1-G.turn, 24, 25);
          const cP = new Set(); for (const p of (rP.pts||[])) for (const k of (p.cuts||[])) cP.add(k);
          if (cP.size){ oppLegal = ms.filter(m => cP.has(m.k)).length; }
        }
      }
      if (ownLegal) st[kind].own++;
      if (oppLegal) st[kind].opp++;
      if (ownLegal || oppLegal){
        st[kind].any++;
        if (samples.length < 40) samples.push({ seed:g.seed, ply:i, kind, turn:G.turn, ownLegal, oppLegal, played:lg.to });
      }
      L.H.play(env, lg);
    }
  }
}
console.log(JSON.stringify(st));
console.log('samples (first 40):');
for (const s of samples) console.log(JSON.stringify(s));
