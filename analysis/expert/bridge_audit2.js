'use strict';
/* 审计：在己方桥割可走 / 对方桥割可走的局面里，AI 实际走了什么 */
const fs = require('fs');
const L = require('./lib.js');
const env = L.H.load();
const { A, G } = env;
const files = ['out/baseline_hard_hard_s.json','out/final_official_expert1600_vs_hard800_64.json','out/proto20_turn1600_fixed_32.json'];
let ownPos=0, ownPlayed=0, oppPos=0, oppPlayed=0;
const samples=[];
for (const f of files){
  const data = JSON.parse(fs.readFileSync(f, 'utf8'));
  for (const g of data.games){
    L.H.newMatch(env, { size:'s' });
    for (let i = 0; i < g.moves.length; i++){
      const lg = A.movesAt(G.pos, G.restrict).find(x => x.to === g.moves[i].to);
      if (!lg) break;
      if (G.ply >= 4){
        const rO = A.computeBridgePoints(G.owner, G.turn, 24, 30);
        if (!rO.cut){
          const ms = A.movesAt(G.pos, G.restrict);
          const cO = new Set(); for (const p of (rO.pts||[])) for (const k of (p.cuts||[])) cO.add(k);
          if (cO.size){
            const legal = ms.filter(m => cO.has(m.k));
            if (legal.length){
              ownPos++;
              const hit = cO.has(lg.k);
              if (hit) ownPlayed++;
              if (samples.length < 25) samples.push({type:'own', seed:g.seed, ply:i, turn:G.turn, legal:legal.length, playedIsCut:hit});
            }
          }
          const rP = A.computeBridgePoints(G.owner, 1-G.turn, 24, 30);
          const cP = new Set(); for (const p of (rP.pts||[])) for (const k of (p.cuts||[])) cP.add(k);
          if (cP.size){
            const legalP = ms.filter(m => cP.has(m.k));
            if (legalP.length){
              oppPos++;
              if (cP.has(lg.k)) oppPlayed++;
              if (samples.length < 25) samples.push({type:'opp', seed:g.seed, ply:i, turn:G.turn, legal:legalP.length, playedIsCut:cP.has(lg.k)});
            }
          }
        }
      }
      L.H.play(env, lg);
    }
  }
}
console.log('own-cut positions', ownPos, 'AI played cut', ownPlayed, '| opp-cut positions', oppPos, 'AI played opp cut', oppPlayed);
for (const s of samples) console.log(JSON.stringify(s));
