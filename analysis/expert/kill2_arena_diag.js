'use strict';
const L = require('./lib.js');
const env = L.H.load('index.sl.html');
const { A, G } = env;
const data = JSON.parse(require('fs').readFileSync(__dirname + '/' + process.argv[2], 'utf8'));
let totCalls=0, totHits=0, hitsPicked=0, hitGames=0, hitWins=0, noHitGames=0, noHitWins=0;
const evs = [];
const pt = v => '(' + (v % 7) + ',' + ((v / 7) | 0) + ')';
for (const g of data.games){
  if (!g.ok) continue;
  L.H.newMatch(env, { size: 's' });
  A.SL_OPTS.kill2 = false;
  const aSide = g.aIsRed ? 0 : 1;
  let hits = 0;
  for (const mv of g.moves){
    if (G.winner !== null) break;
    const ms = A.movesAt(G.pos, G.restrict);
    const m = ms.find(x => x.to === mv.to); if (!m) break;
    if (G.turn === aSide){
      totCalls++;
      const k = A.slKill2Move(ms, G.pos, G.turn, G.restrict, null);
      if (k){
        hits++; totHits++;
        const picked = (k.to === m.to);
        if (picked) hitsPicked++;
        evs.push({ seed:g.seed, ply:G.ply, mover:G.turn, chain:G.chain, picked, killerTo:pt(k.to), chosen:pt(m.to), aWon:(g.winner===aSide) });
      }
    }
    L.H.play(env, m);
  }
  if (hits){ hitGames++; if (g.winner===aSide) hitWins++; }
  else { noHitGames++; if (g.winner===aSide) noHitWins++; }
}
console.log(JSON.stringify({ totCalls, totHits, hitsPicked, hitGames, hitWins, noHitGames, noHitWins }));
const bySeed = {};
for (const e of evs){ (bySeed[e.seed] = bySeed[e.seed] || []).push(e); }
for (const s of Object.keys(bySeed)){
  const arr = bySeed[s];
  console.log('seed', s, 'aWon', arr[0].aWon, 'hits', arr.length, arr.map(e => `ply${e.ply}${e.picked?'*':''}`).join(' '));
}
process.exit(0);
