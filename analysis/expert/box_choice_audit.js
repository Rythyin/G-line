'use strict';
/* 审计：在安静决策点，对每个合法候选计算
     ΔoppVRT = s_opp(before) - s_opp(after)   （正 = 裁对手表）
     Δtris    = tris(after) - tris(before)    （正 = 造箱子）
     Δnear    = near(after) - near(before)    （正 = 接近成箱）
   看 hard 实际选的那手在这些量上排第几（相对全部合法候选）。 */
const fs = require('fs');
const L = require('./lib.js');
const env = L.H.load();
const { A, G } = env;

const boxCache = new Map();
function makeBoxFn(){
  const W=G.W, H=G.H, N=G.N, Wc=W-1;
  // 边键 -> 单元格索引列表（一个格子 6 条边）
  return function boxState(){
    const on = k => k >= 0 && G.owner.has(k);
    const exits = new Uint8Array(N);
    for (let v=0; v<N; v++){
      let c=0; for (const nb of G.NB[v]) if (!on(nb.k) && !A.alongBoundary(v, nb.to)) c++;
      exits[v]=c;
    }
    const virt = new Set();
    for (let v=0; v<N; v++) for (const nb of G.NB[v]) if (v < nb.to && A.alongBoundary(v, nb.to)) virt.add(nb.k);
    for (let v=0; v<N; v++){
      const x=v%W, y=(v/W)|0;
      const corner=(x===0||x===W-1)&&(y===0||y===H-1);
      const rimPt=x===0||x===W-1||y===0||y===H-1;
      if (corner || (rimPt && exits[v]<=1)) for (const nb of G.NB[v]) virt.add(nb.k);
    }
    const has = k => k>=0 && (on(k) || virt.has(k));
    const ek = (x1,y1,x2,y2) => { const a=y1*W+x1,b=y2*W+x2; for(const nb of G.NB[a]) if(nb.to===b) return nb.k; return -1; };
    let tris=0, near=0;
    for (let y=0; y<H-1; y++) for (let x=0; x<Wc; x++){
      const es=[ek(x,y,x+1,y),ek(x,y+1,x+1,y+1),ek(x,y,x,y+1),ek(x+1,y,x+1,y+1),ek(x,y,x+1,y+1),ek(x+1,y,x,y+1)];
      let miss=0; for (const k of es) if (!has(k)) miss++;
      if (miss===0) tris++; else if (miss===1) near++;
    }
    return { tris, near };
  };
}
const vrtSize = d => { let n=0; for(let i=0;i<d.length;i++) if(d[i]>0) n++; return n; };

const data = JSON.parse(fs.readFileSync('out/baseline_hard_hard_s.json','utf8'));
let pts=0, shrinkRankSum=0, boxRankSum=0, chosenShrink=0, chosenBox=0;
const rows=[];
for (const g of data.games.slice(0,6)){
  L.H.newMatch(env,{size:'s'});
  const boxState = makeBoxFn();
  for (let i=0;i<g.moves.length;i++){
    const lg = A.movesAt(G.pos,G.restrict).find(x=>x.to===g.moves[i].to);
    if (!lg) break;
    if (G.chain===0 && G.ply>=6 && G.ply<=100){
      pts++;
      const root=G.turn, opp=1-root;
      const ms = A.movesAt(G.pos,G.restrict).filter(m=>m.to!==G.T[opp] && m.to!==G.T[root]);
      const s0 = vrtSize(A.computeVRT(G.owner, opp, 24));
      const b0 = boxState();
      const stats = [];
      for (const m of ms){
        const prev = G.owner.get(m.k);
        G.owner.set(m.k, root);
        const s1 = vrtSize(A.computeVRT(G.owner, opp, 24));
        const b1 = boxState();
        if (prev===undefined) G.owner.delete(m.k); else G.owner.set(m.k, prev);
        stats.push({ to:m.to, shrink:s0-s1, dtris:b1.tris-b0.tris, dnear:b1.near-b0.near });
      }
      // rank of chosen move
      const chosen = stats.find(x=>x.to===lg.to);
      if (chosen){
        const rankS = 1 + stats.filter(x=>x.shrink > chosen.shrink).length;
        const rankB = 1 + stats.filter(x=>x.dtris > chosen.dtris).length;
        shrinkRankSum += rankS; boxRankSum += rankB;
        if (chosen.shrink>0) chosenShrink++;
        if (chosen.dtris>0) chosenBox++;
        if (rows.length<25) rows.push({ ply:G.ply, n:ms.length, chosen:lg.to, shrink:chosen.shrink, dtris:chosen.dtris, rankS, rankB, maxShrink:Math.max(...stats.map(x=>x.shrink)), maxDtri:Math.max(...stats.map(x=>x.dtris)) });
      }
    }
    L.H.play(env, lg);
  }
}
console.log('quiet pts', pts, 'chosen with shrink>0', chosenShrink, 'with dtris>0', chosenBox);
console.log('avg rank of chosen by shrink', (shrinkRankSum/pts).toFixed(2), 'by dtris', (boxRankSum/pts).toFixed(2));
console.log(JSON.stringify(rows.slice(0,12)));
