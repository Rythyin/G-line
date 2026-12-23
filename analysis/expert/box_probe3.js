'use strict';
/* 全手数（含连锁）统计：造箱子 / 对手 VRT 缩减；以及箱子数与 VRT 大小的相关 */
const fs = require('fs');
const L = require('./lib.js');
const env = L.H.load();
const { A, G } = env;
function boxCount(){
  const W=G.W,H=G.H;
  const K=(x1,y1,x2,y2)=>{const a=y1*W+x1,b=y2*W+x2; for(const nb of G.NB[a]) if(nb.to===b) return nb.k; return -1;};
  let n=0;
  for(let y=0;y<H-1;y++) for(let x=0;x<W-1;x++){
    const es=[K(x,y,x+1,y),K(x,y+1,x+1,y+1),K(x,y,x,y+1),K(x+1,y,x+1,y+1),K(x,y,x+1,y+1),K(x+1,y,x,y+1)];
    if(es.every(k=>k>=0&&G.owner.has(k))) n++;
  }
  return n;
}
const vrtSize=d=>{let n=0;for(let i=0;i<d.length;i++)if(d[i]>0)n++;return n;};
const data=JSON.parse(fs.readFileSync('out/baseline_hard_hard_s.json','utf8'));
let tot=0, boxInc=0, shrink=0, grow=0, same=0;
let summ=[];
for(const g of data.games.slice(0,6)){
  L.H.newMatch(env,{size:'s'});
  let boxesAtEnd=0;
  for(let i=0;i<g.moves.length;i++){
    const lg=A.movesAt(G.pos,G.restrict).find(x=>x.to===g.moves[i].to);
    if(!lg) break;
    if(G.ply>=6){
      const opp=1-G.turn;
      const s0=vrtSize(A.computeVRT(G.owner,opp,24));
      const b0=boxCount();
      const prev=G.owner.get(lg.k);
      G.owner.set(lg.k,G.turn);
      const s1=vrtSize(A.computeVRT(G.owner,opp,24));
      const b1=boxCount();
      if(prev===undefined) G.owner.delete(lg.k); else G.owner.set(lg.k,prev);
      tot++;
      if(b1>b0) boxInc++;
      if(s1<s0) shrink++; else if(s1>s0) grow++; else same++;
    }
    L.H.play(env,lg);
  }
  summ.push({seed:g.seed, boxes:boxCount(), winner:g.winner, plies:g.moves.length});
}
console.log('all plies', tot, 'creating box', boxInc, '| opp VRT shrink', shrink, 'grow', grow, 'same', same);
console.log(summ.map(s=>JSON.stringify(s)).join('\n'));
