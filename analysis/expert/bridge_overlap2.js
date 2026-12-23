'use strict';
/* 检查 combo 局面里 quickWinTwo 的命中着法与 combo 着法是否同一手 */
const fs = require('fs');
const L = require('./lib.js');
const env = L.H.load();
const { A, G } = env;
const files = ['out/baseline_hard_hard_s.json','out/final_official_expert1600_vs_hard800_64.json','out/proto20_turn1600_fixed_32.json'];
const xy = v => '(' + (v % G.W) + ',' + ((v / G.W) | 0) + ')';
function findGame(seed){ for (const f of files){ const d=JSON.parse(fs.readFileSync(f,'utf8')); const g=d.games.find(x=>x.seed===seed); if(g) return g; } return null; }
function replay(seed, at){
  const g = findGame(seed);
  L.H.newMatch(env, { size:'s' });
  for (let i=0;i<at;i++){ const lg=A.movesAt(G.pos,G.restrict).find(x=>x.to===g.moves[i].to); if(!lg) return false; L.H.play(env,lg); }
  return G.winner===null;
}
const cases = JSON.parse(fs.readFileSync('out/combo_cases.json','utf8'));
let qwSame=0, qwDiff=0, trapSame=0, trapDiff=0, none=0;
for (const c of cases){
  if (!replay(c.seed, c.ply)) continue;
  const root=G.turn, ms=A.movesAt(G.pos,G.restrict);
  const q=A.quickWinTwo(ms, G.pos, root);
  let qMove=null;
  if (q){
    for (const m of ms){
      if (m.to===G.T[root]){ qMove=m.to; break; }
      const pv=G.owner.get(m.k); G.owner.set(m.k,root);
      const p0=A.pathTriggered(G.pos,m.to,m.k,root,G.owner), b0=A.isBoundary(m.to);
      let hit=false;
      if (p0||b0){ const n0=A.movesAt(m.to,b0,G.owner,m.k); for(const x of n0) if (x.to===G.T[root]){ hit=true; break; } }
      if (pv===undefined) G.owner.delete(m.k); else G.owner.set(m.k,pv);
      if (hit){ qMove=m.to; break; }
    }
  }
  const t=A.vrtFindTrapMove(G.owner, root, 24);
  if (q) { if (c.combos.includes(qMove)) qwSame++; else qwDiff++; }
  if (t) { if (c.combos.includes(t.to)) trapSame++; else trapDiff++; }
  if (!q && !t) none++;
}
console.log('of', cases.length, ': qw exists', qwSame+qwDiff, '(same as combo', qwSame, ', diff', qwDiff, ') | trap exists', trapSame+trapDiff, '(same', trapSame, 'diff', trapDiff, ') | neither', none);
