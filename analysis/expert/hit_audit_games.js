'use strict';
const fs = require('fs');
const L = require('./lib.js');
const env = L.H.load('index.sl.html');
const { A, G } = env;
const files = process.argv.slice(2).length ? process.argv.slice(2) : [
  'out/sl_expert_exactKiller_vs_hard_32.json',
  'out/sl_expert_exactKiller_vs_hard_32b.json'
];
let totGames=0, hitGames=0, hitWins=0, noHitGames=0, noHitWins=0, hits=0, hitChosen=0;
const rows=[];
for (const file of files){
  const data = JSON.parse(fs.readFileSync(__dirname+'/'+file,'utf8'));
  for (const g of data.games){
    if (!g.ok || g.winner === null || g.winner < 0) continue;
    const aSide = g.aIsRed ? 0 : 1;
    const aWin = g.aWin === true;
    L.H.newMatch(env, { size:'s' });
    let gh = 0, gch = 0;
    for (const mv of g.moves){
      if (G.winner !== null) break;
      const ms = A.movesAt(G.pos, G.restrict);
      const m = ms.find(x => x.to === mv.to); if (!m) break;
      if (G.turn === aSide && G.ply >= 4){
        A.slLoadEA();
        const h = A.slExactKillerMove(ms, G.pos, G.turn, G.restrict, null);
        if (h){ gh++; hits++; if (h.to === m.to) gch++, hitChosen++; }
      }
      L.H.play(env, m);
    }
    totGames++;
    if (gh){ hitGames++; if (aWin) hitWins++; } else { noHitGames++; if (aWin) noHitWins++; }
    if (gh) rows.push({file:file.slice(-12), seed:g.seed, aWin, gh, gch, plies:g.plies});
  }
}
console.log(JSON.stringify({totGames,hitGames,hitWins,noHitGames,noHitWins,hits,hitChosen}));
console.log(rows.map(r=>JSON.stringify(r)).join('\n'));
process.exit(0);
