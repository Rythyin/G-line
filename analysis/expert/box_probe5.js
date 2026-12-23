'use strict';
/* 箱视图（compute 口径，含「视作连上」的 virt 边）：
   实箱子 tris = 6 条边全齐（on 或 virt）的格子数
   统计：hard 的安静决策里，有多少步让 tris 增加；以及对手 VRT 大小的变化 */
const fs = require('fs');
const L = require('./lib.js');
const env = L.H.load();
const { A, G } = env;

function boxState(){
  const W = G.W, H = G.H, N = G.N;
  const K = (x1,y1,x2,y2) => { const a=y1*W+x1, b=y2*W+x2; for (const nb of G.NB[a]) if (nb.to===b) return nb.k; return -1; };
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
  const cw = W-1;
  const box = new Uint8Array(cw*(H-1));
  let tris=0, near=0;   // near = 只差一条线成箱的格子
  for (let y=0; y<H-1; y++) for (let x=0; x<cw; x++){
    const es=[K(x,y,x+1,y),K(x,y+1,x+1,y+1),K(x,y,x,y+1),K(x+1,y,x+1,y+1),K(x,y,x+1,y+1),K(x+1,y,x,y+1)];
    let miss=0;
    for (const k of es) if (!has(k)) miss++;
    if (miss===0){ box[y*cw+x]=1; tris++; }
    else if (miss===1) near++;
  }
  return { tris, near };
}
const vrtSize = d => { let n=0; for (let i=0;i<d.length;i++) if (d[i]>0) n++; return n; };

const data = JSON.parse(fs.readFileSync('out/baseline_hard_hard_s.json','utf8'));
let tot=0, triInc=0, nearInc=0, shrink=0, grow=0, same=0, shrinkBig=0;
const rows=[];
for (const g of data.games.slice(0,6)){
  L.H.newMatch(env,{size:'s'});
  for (let i=0;i<g.moves.length;i++){
    const lg = A.movesAt(G.pos,G.restrict).find(x=>x.to===g.moves[i].to);
    if (!lg) break;
    if (G.chain===0 && G.ply>=6){
      tot++;
      const opp = 1-G.turn;
      const s0 = vrtSize(A.computeVRT(G.owner, opp, 24));
      const b0 = boxState();
      const prev = G.owner.get(lg.k);
      G.owner.set(lg.k, G.turn);
      const s1 = vrtSize(A.computeVRT(G.owner, opp, 24));
      const b1 = boxState();
      if (prev===undefined) G.owner.delete(lg.k); else G.owner.set(lg.k, prev);
      if (b1.tris > b0.tris) triInc++;
      if (b1.near > b0.near) nearInc++;
      if (s1 < s0){ shrink++; if (s0-s1>=2) shrinkBig++; } else if (s1 > s0) grow++; else same++;
      if (rows.length < 30) rows.push({ply:G.ply, tris0:b0.tris, tris1:b1.tris, near0:b0.near, near1:b1.near, s0, s1});
    }
    L.H.play(env, lg);
  }
}
console.log('quiet decision points', tot);
console.log('moves with tris increase', triInc, '| near increase', nearInc);
console.log('opp VRT shrink', shrink, '(by >=2:', shrinkBig+')', 'grow', grow, 'same', same);
console.log(JSON.stringify(rows.slice(0,10)));
