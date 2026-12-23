'use strict';
/* 汇总：安静决策点有多少比例「存在」能裁对手VRT / 造箱子的候选；hard 是否选了它 */
const fs = require('fs');
const L = require('./lib.js');
const env = L.H.load();
const { A, G } = env;
function boxState(){
  const W=G.W,H=G.H,N=G.N;
  const on=k=>k>=0&&G.owner.has(k);
  const exits=new Uint8Array(N);
  for(let v=0;v<N;v++){let c=0;for(const nb of G.NB[v]) if(!on(nb.k)&&!A.alongBoundary(v,nb.to))c++; exits[v]=c;}
  const virt=new Set();
  for(let v=0;v<N;v++)for(const nb of G.NB[v]) if(v<nb.to&&A.alongBoundary(v,nb.to)) virt.add(nb.k);
  for(let v=0;v<N;v++){const x=v%W,y=(v/W)|0;const corner=(x===0||x===W-1)&&(y===0||y===H-1);const rimPt=x===0||x===W-1||y===0||y===H-1;
    if(corner||(rimPt&&exits[v]<=1))for(const nb of G.NB[v]) virt.add(nb.k);}
  const has=k=>k>=0&&(on(k)||virt.has(k));
  const ek=(x1,y1,x2,y2)=>{const a=y1*W+x1,b=y2*W+x2;for(const nb of G.NB[a])if(nb.to===b)return nb.k;return -1;};
  let tris=0,near=0;
  for(let y=0;y<H-1;y++)for(let x=0;x<W-1;x++){
    const es=[ek(x,y,x+1,y),ek(x,y+1,x+1,y+1),ek(x,y,x,y+1),ek(x+1,y,x+1,y+1),ek(x,y,x+1,y+1),ek(x+1,y,x,y+1)];
    let miss=0;for(const k of es)if(!has(k))miss++;
    if(miss===0)tris++;else if(miss===1)near++;
  }
  return {tris,near};
}
const vrtSize=d=>{let n=0;for(let i=0;i<d.length;i++)if(d[i]>0)n++;return n;};
const data=JSON.parse(fs.readFileSync('out/baseline_hard_hard_s.json','utf8'));
let pts=0, hasShrinkCand=0, choseShrink=0, hasBoxCand=0, choseBox=0, hasNearCand=0, choseNear=0;
for(const g of data.games.slice(0,6)){
  L.H.newMatch(env,{size:'s'});
  for(let i=0;i<g.moves.length;i++){
    const lg=A.movesAt(G.pos,G.restrict).find(x=>x.to===g.moves[i].to);
    if(!lg)break;
    if(G.chain===0&&G.ply>=6&&G.ply<=100){
      pts++;
      const root=G.turn,opp=1-root;
      const ms=A.movesAt(G.pos,G.restrict).filter(m=>m.to!==G.T[opp]&&m.to!==G.T[root]);
      const s0=vrtSize(A.computeVRT(G.owner,opp,24));
      const b0=boxState();
      let maxS=0,maxT=0,maxN=0;
      const vals=new Map();
      for(const m of ms){
        const prev=G.owner.get(m.k);G.owner.set(m.k,root);
        const s1=vrtSize(A.computeVRT(G.owner,opp,24));
        const b1=boxState();
        if(prev===undefined)G.owner.delete(m.k);else G.owner.set(m.k,prev);
        const dS=s0-s1,dT=b1.tris-b0.tris,dN=b1.near-b0.near;
        vals.set(m.to,{dS,dT,dN});
        if(dS>maxS)maxS=dS; if(dT>maxT)maxT=dT; if(dN>maxN)maxN=dN;
      }
      const ch=vals.get(lg.to);
      if(maxS>0){hasShrinkCand++; if(ch.dS===maxS)choseShrink++;}
      if(maxT>0){hasBoxCand++; if(ch.dT===maxT)choseBox++;}
      if(maxN>0){hasNearCand++; if(ch.dN===maxN)choseNear++;}
    }
    L.H.play(env,lg);
  }
}
console.log('pts',pts,'| shrink cand exists',hasShrinkCand,'chose max',choseShrink,'| box cand exists',hasBoxCand,'chose max',choseBox,'| near cand exists',hasNearCand,'chose max',choseNear);
