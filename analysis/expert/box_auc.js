'use strict';
/* 预测力对比：安静决策点的特征 → 「走子方最终获胜」的 AUC
   特征：箱数(boxes)、近箱数(near)、置箱/近箱变化、对手W表规模、
         自由边BFS距离差(dOpp-dMe)、对手VRT点数 */
const fs = require('fs');
const L = require('./lib.js');
const env = L.H.load();
const { A, G } = env;

function makeBox(){
  const W=G.W,H=G.H,N=G.N;
  const on=k=>k>=0&&G.owner.has(k);
  return function(){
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
  };
}
const wSize=d=>{let n=0;for(let i=0;i<d.length;i++)if(d[i]>0)n++;return n;};
const vrtSize=d=>{let n=0;for(let i=0;i<d.length;i++)if(d[i]>0)n++;return n;};

const files=['out/baseline_hard_hard_s.json'];
const rows=[];
for(const f of files){
  const data=JSON.parse(fs.readFileSync(f,'utf8'));
  for(const g of data.games){
    L.H.newMatch(env,{size:'s'});
    const box=makeBox();
    for(let i=0;i<g.moves.length;i++){
      const lg=A.movesAt(G.pos,G.restrict).find(x=>x.to===g.moves[i].to);
      if(!lg) break;
      if(G.chain===0 && G.ply>=8 && G.ply<=110 && g.moves[i].side===G.turn){
        const mover=G.turn, opp=1-mover;
        const b0=box();
        A.buildTables(); A.syncSearch();
        const w0=wSize(A.exWin(opp));
        const v0=vrtSize(A.computeVRT(G.owner,opp,24));
        // free-edge BFS distances
        const dist=A.distancesFrom(G.pos);
        const dMe=dist[G.T[mover]], dOp=dist[G.T[opp]];
        // make move
        const prev=G.owner.get(lg.k); G.owner.set(lg.k,mover);
        const b1=box();
        A.syncSearch();
        const w1=wSize(A.exWin(opp));
        const v1=vrtSize(A.computeVRT(G.owner,opp,24));
        if(prev===undefined)G.owner.delete(lg.k); else G.owner.set(lg.k,prev);
        const win = (g.winner===mover) ? 1 : 0;
        rows.push({ ply:G.ply, win,
          boxes:b0.tris, near:b0.near, dBox:b1.tris-b0.tris, dNear:b1.near-b0.near,
          dW:w0-w1, dV:v0-v1, dd:(dMe>=0&&dOp>=0)?(dOp-dMe):null, w0, v0 });
      }
      L.H.play(env,lg);
    }
  }
}
console.log('rows', rows.length, 'wins', rows.reduce((s,r)=>s+r.win,0));
function auc(vals, labels){
  const pairs=[]; for(let i=0;i<vals.length;i++) for(let j=i+1;j<vals.length;j++) if(labels[i]!==labels[j]) pairs.push([vals[i],vals[j],labels[i]-labels[j]]);
  let c=0; for(const [a,b,d] of pairs){ if(d>0&&a>b)c++; else if(d<0&&a<b)c++; else if(a===b)c+=0.5; }
  return pairs.length? (c/pairs.length) : NaN;
}
const F=['boxes','near','dBox','dNear','dW','dV','dd'];
for(const k of F){
  const ok=rows.filter(r=>r[k]!==null);
  console.log(k.padEnd(6),'AUC', auc(ok.map(r=>r[k]), ok.map(r=>r.win)).toFixed(3), 'n', ok.length);
}
fs.writeFileSync('out/box_auc_rows.json', JSON.stringify(rows));
