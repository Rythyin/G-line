'use strict';
/* 若把「桥势」作为评估项：在安静决策点测量它的信息量
   · 定义候选特征：对手 VRT 不降？太粗。这里先测：当前方是否存在「准陷阱点（桥点）」
     的个数、其 deepest d、以及「走完这一手后，对方新增桥点数」。
   目标：找出与胜率相关的简单标量。 */
const fs = require('fs');
const L = require('./lib.js');
const env = L.H.load();
const { A, G } = env;
const files = ['out/baseline_hard_hard_s.json','out/final_official_expert1600_vs_hard800_64.json'];
let n = 0;
const rows = [];
for (const f of files){
  const data = JSON.parse(fs.readFileSync(f, 'utf8'));
  for (const g of data.games){
    L.H.newMatch(env, { size:'s' });
    for (let i = 0; i < g.moves.length; i++){
      const lg = A.movesAt(G.pos, G.restrict).find(x => x.to === g.moves[i].to);
      if (!lg) break;
      if (G.chain === 0 && G.ply >= 8 && G.ply <= 60){
        const rO = A.computeBridgePoints(G.owner, G.turn, 24, 30);
        const rP = A.computeBridgePoints(G.owner, 1-G.turn, 24, 30);
        n++;
        rows.push({ own:(rO.pts||[]).length, opp:(rP.pts||[]).length });
      }
      L.H.play(env, lg);
    }
  }
}
console.log('sampled quiet plies', n);
const ownh={}, opph={};
for (const r of rows){ ownh[r.own]=(ownh[r.own]||0)+1; opph[r.opp]=(opph[r.opp]||0)+1; }
console.log('own bridge-point counts dist', JSON.stringify(ownh));
console.log('opp bridge-point counts dist', JSON.stringify(opph));
const nonZero = rows.filter(r => r.own>0 || r.opp>0).length;
console.log('positions with any bridge pts (either side):', nonZero, '/', n, (nonZero/n*100).toFixed(1)+'%');
