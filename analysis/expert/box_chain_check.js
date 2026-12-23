'use strict';
/* 全手数（含连锁）核对：造箱子步数、裁 VRT 步数、箱子数与实际胜负关联 */
const fs = require('fs');
const L = require('./lib.js');
const env = L.H.load();
const { A, G } = env;
function boxCount(){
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
let all=0, quiet=0, chain=0, boxUpQ=0, boxUpC=0, shrinkQ=0, shrinkC=0;
for(const g of data.games){
  L.H.newMatch(env,{size:'s'});
  for(let i=0;i<g.moves.length;i++){
    const lg=A.movesAt(G.pos,G.restrict).find(x=>x.to===g.moves[i].to);
    if(!lg) break;
    if(G.ply>=8){
      all++;
      const opp=1-G.turn;
      const s0=vrtSize(A.computeVRT(G.owner,opp,24));
      const b0=boxCount();
      const prev=G.owner.get(lg.k);
      G.owner.set(lg.k,G.turn);
      const s1=vrtSize(A.computeVRT(G.owner,opp,24));
      const b1=boxCount();
      if(prev===undefined)G.owner.delete(lg.k); else G.owner.set(lg.k,prev);
      if(G.chain===0){ quiet++; if(b1.tris>b0.tris)boxUpQ++; if(s1<s0)shrinkQ++; }
      else { chain++; if(b1.tris>b0.tris)boxUpC++; if(s1<s0)shrinkC++; }
    }
    L.H.play(env,lg);
  }
}
console.log('plies(>=8)',all,'quiet',quiet,'chain',chain);
console.log('box-creating moves: quiet',boxUpQ,'chain',boxUpC,'| total',boxUpQ+boxUpC, ((boxUpQ+boxUpC)/all*100).toFixed(1)+'%');
console.log('VRT-shrinking moves: quiet',shrinkQ,'chain',shrinkC,'| total',shrinkQ+shrinkC, ((shrinkQ+shrinkC)/all*100).toFixed(1)+'%');
