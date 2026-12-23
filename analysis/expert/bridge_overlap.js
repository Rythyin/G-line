'use strict';
/* 桥手通道与既有快速通道的重叠度：
   在 30 个 combo 局面里，quickWinTwo / vrtFindTrapMove 是否已经能命中同一手？ */
const fs = require('fs');
const L = require('./lib.js');
const env = L.H.load();
const { A, G } = env;
const files = ['out/baseline_hard_hard_s.json','out/final_official_expert1600_vs_hard800_64.json','out/proto20_turn1600_fixed_32.json'];
const xy = v => '(' + (v % G.W) + ',' + ((v / G.W) | 0) + ')';
function findGame(seed){
  for (const f of files){ const d = JSON.parse(fs.readFileSync(f,'utf8')); const g = d.games.find(x=>x.seed===seed); if (g) return g; }
  return null;
}
function replay(seed, at){
  const g = findGame(seed);
  L.H.newMatch(env, { size:'s' });
  for (let i=0;i<at;i++){ const lg = A.movesAt(G.pos,G.restrict).find(x=>x.to===g.moves[i].to); if(!lg) return false; L.H.play(env,lg); }
  return G.winner===null;
}
const cases = JSON.parse(fs.readFileSync('out/combo_cases.json','utf8'));
let qw=0, trap=0, combo=0, exclusive=0;
const rows=[];
for (const c of cases){
  if (!replay(c.seed, c.ply)) continue;
  const root = G.turn, ms = A.movesAt(G.pos, G.restrict);
  const q = A.quickWinTwo(ms, G.pos, root);
  const t = A.vrtFindTrapMove(G.owner, root, 24);
  const b = A.bridgeComboMove(G.owner, root, 24);
  if (q) qw++;
  if (t) trap++;
  if (b) combo++;
  const bHit = b && c.combos.includes(b.to);
  const qHit = q && c.combos.includes(q.to);
  if (bHit && !qHit && !(t && c.combos.includes(t.to))) exclusive++;
  rows.push({seed:c.seed, ply:c.ply, q:q&&xy(q.to), t:t&&xy(t.to), b:b&&xy(b.to), combos:c.combos.map(xy).join(',')});
  console.log(JSON.stringify(rows[rows.length-1]));
}
console.log('of', cases.length, ': quickWinTwo', qw, '| trapMove', trap, '| bridgeCombo', combo, '| bridge exclusive hits', exclusive);
