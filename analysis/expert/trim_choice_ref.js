'use strict';
/* 在「存在能缩小对手威胁表候选」的局面里，比较：
   · 最大裁剪候选（ΔW_opp 最大，平手取 ΔVRT 最大）
   · hard 同预算实际选着
   裁判：aiProbeDepth(3)（确定性） */
const fs = require('fs');
const L = require('./lib.js');
const env = L.H.load();
const { A, G } = env;
const xy = v => '(' + (v % G.W) + ',' + ((v / G.W) | 0) + ')';
const wSize = d => { let n=0; for(let i=0;i<d.length;i++) if(d[i]>0) n++; return n; };
const REFD = 3;
const data = JSON.parse(fs.readFileSync('out/baseline_hard_hard_s.json','utf8'));

function replay(seed, at){
  L.H.newMatch(env,{size:'s'});
  const g = data.games.find(x=>x.seed===seed);
  for (let i=0;i<at;i++){ const lg=A.movesAt(G.pos,G.restrict).find(x=>x.to===g.moves[i].to); if(!lg) return false; L.H.play(env,lg); }
  return G.winner===null;
}
function refAfter(seed, at, to){
  if (!replay(seed, at)) return null;
  const turn = G.turn;
  const m = A.movesAt(G.pos,G.restrict).find(x=>x.to===to);
  if (!m) return null;
  L.H.play(env, m);
  if (G.winner !== null) return (G.winner === turn) ? 900000 : -900000;
  const r = A.aiProbeDepth(REFD);
  return (G.turn === turn) ? r.score : -r.score;
}

const cases = [];
for (const g of data.games.slice(0,6)){
  L.H.newMatch(env,{size:'s'});
  for (let i=0;i<g.moves.length;i++){
    const lg=A.movesAt(G.pos,G.restrict).find(x=>x.to===g.moves[i].to);
    if (!lg) break;
    if (G.ply>=6 && G.ply<=110){
      const root=G.turn, opp=1-root;
      const ms=A.movesAt(G.pos,G.restrict).filter(m=>m.to!==G.T[opp] && m.to!==G.T[root]);
      if (ms.length>=2){
        A.buildTables(); A.syncSearch();
        const s0=wSize(A.exWin(opp));
        let bestD=-1e9, bestTo=-1; const dmap=new Map();
        for (const m of ms){
          const prev=G.owner.get(m.k); G.owner.set(m.k,root);
          A.syncSearch();
          const s1=wSize(A.exWin(opp));
          if (prev===undefined) G.owner.delete(m.k); else G.owner.set(m.k, prev);
          const d=s0-s1; dmap.set(m.to,d);
          if (d>bestD){ bestD=d; bestTo=m.to; }
        }
        if (bestD>0) cases.push({seed:g.seed, ply:i, root, bestD, bestTo, chosen:lg.to});
      }
    }
    L.H.play(env, lg);
  }
}
console.log('shrink-candidate cases:', cases.length);
let better=0, worse=0, tie=0, diff=0;
for (const c of cases){
  if (c.bestTo === c.chosen) continue;
  diff++;
  const vBest = refAfter(c.seed, c.ply, c.bestTo);
  const vChosen = refAfter(c.seed, c.ply, c.chosen);
  if (vBest > vChosen) better++; else if (vBest < vChosen) worse++; else tie++;
  if (diff<=20) console.log('seed',c.seed,'ply',c.ply,'maxShrink',xy(c.bestTo),'v',vBest,'| chosen',xy(c.chosen),'v',vChosen,'delta',c.bestD);
}
console.log('candidates differ from chosen:', diff, '-> max-shrink better', better, 'worse', worse, 'tie', tie);
