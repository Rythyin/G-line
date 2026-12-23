'use strict';
/* 探针 2：在「己方桥割合法可走」的局面上，比较走桥割 vs AI（hard 同预算）实际选择：
   · 裁判：aiProbeDepth(3) 固定深度分（确定性）
   · 样本：所有 quiet 局面中 cuts 可走的局面
   输出：走桥割是否更优 / 更差 / 相同；以及桥割在裁判下的排名 */
const fs = require('fs');
const L = require('./lib.js');
const env = L.H.load();
const { A, G } = env;
const files = ['out/baseline_hard_hard_s.json','out/final_official_expert1600_vs_hard800_64.json','out/proto20_turn1600_fixed_32.json'];
const xy = v => '(' + (v % G.W) + ',' + ((v / G.W) | 0) + ')';
const REFD = 3;
const cases = [];
for (const f of files){
  const data = JSON.parse(fs.readFileSync(f, 'utf8'));
  for (const g of data.games){
    L.H.newMatch(env, { size:'s' });
    for (let i = 0; i < g.moves.length; i++){
      const lg = A.movesAt(G.pos, G.restrict).find(x => x.to === g.moves[i].to);
      if (!lg) break;
      if (G.ply >= 6 && G.chain === 0){
        const rO = A.computeBridgePoints(G.owner, G.turn, 24, 30);
        if (!rO.cut){
          const ms = A.movesAt(G.pos, G.restrict);
          const cO = new Map();
          for (const p of (rO.pts||[])) for (const k of (p.cuts||[])){ if(!cO.has(k)) cO.set(k, []); cO.get(k).push(p.v); }
          const legal = ms.filter(m => cO.has(m.k));
          if (legal.length && G.ply < 140) cases.push({ file:f, seed:g.seed, ply:i, turn:G.turn, pos:G.pos, legal:legal.map(m => m.to), played:lg.to, cuts:[...cO.keys()] });
        }
      }
      L.H.play(env, lg);
    }
  }
}
console.log('quiet bridge-cut cases:', cases.length);
function replay(seed, at){
  L.H.newMatch(env, { size:'s' });
  const g = (()=>{ for(const f of files){ const d=JSON.parse(fs.readFileSync(f,'utf8')); const gg=d.games.find(x=>x.seed===seed); if(gg) return gg; } return null; })();
  if(!g) return false;
  for (let i = 0; i < at; i++){
    const lg = A.movesAt(G.pos, G.restrict).find(x => x.to === g.moves[i].to);
    if (!lg) return false;
    L.H.play(env, lg);
  }
  return G.winner === null;
}
function refTo(seed, at, to){
  if (!replay(seed, at)) return null;
  const turn = G.turn;
  const m = A.movesAt(G.pos, G.restrict).find(x => x.to === to);
  if (!m) return null;
  L.H.play(env, m);
  if (G.winner !== null) return (G.winner === turn) ? 900000 : -900000;
  const r = A.aiProbeDepth(REFD);
  return (G.turn === turn) ? r.score : -r.score;
}
const rows=[];
for (const c of cases.slice(0, 40)){
  if (!replay(c.seed, c.ply)) continue;
  const ms = A.movesAt(G.pos, G.restrict).map(m => m.to);
  const vals = {}; for (const to of ms) vals[to] = refTo(c.seed, c.ply, to);
  const sorted = ms.slice().sort((a,b)=>vals[b]-vals[a]);
  const best = sorted[0], bestV = vals[best];
  const cutBest = Math.max(...c.legal.map(t => vals[t]));
  rows.push({ seed:c.seed, ply:c.ply, turn:c.turn, legal:c.legal.map(xy), played:xy(c.played), playedV:vals[c.played], cutBestV:cutBest, bestV, bestIsCut:c.legal.includes(best), cutWorseThanPlayed: cutBest < vals[c.played] });
  console.log(JSON.stringify(rows[rows.length-1]));
}
let better=0, worse=0, same=0;
for(const r of rows){ if(r.cutBestV>r.playedV) better++; else if(r.cutBestV<r.playedV) worse++; else same++; }
console.log('cut-best vs played: better',better,'worse',worse,'same',same);
