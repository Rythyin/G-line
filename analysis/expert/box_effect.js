'use strict';
/* 箱子 → 对手 VRT 的关系：
   ① 有箱子 vs 无箱子 的局面，对手 VRT 规模与距离差是否不同
   ② 成箱后，对手 VRT 是否下降（同局面单步对比）
   ③ 走「造箱/近箱」候选 vs hard 实际选着的裁判分对比 */
const fs = require('fs');
const L = require('./lib.js');
const env = L.H.load();
const { A, G } = env;
const xy = v => '(' + (v % G.W) + ',' + ((v / G.W) | 0) + ')';

function boxes(){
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
const vrtSum=d=>{let n=0;for(let i=0;i<d.length;i++)if(d[i]>0)n+=d[i];return n;};

// ① 有/无箱子局面，对手 VRT / 距离差
const files=['out/baseline_hard_hard_s.json','out/final_official_expert1600_vs_hard800_64.json'];
const rows=[];
for(const f of files){
  const data=JSON.parse(fs.readFileSync(f,'utf8'));
  for(const g of data.games.slice(0, f.includes('final')?20:12)){
    L.H.newMatch(env,{size:'s'});
    for(let i=0;i<g.moves.length;i++){
      const lg=A.movesAt(G.pos,G.restrict).find(x=>x.to===g.moves[i].to);
      if(!lg) break;
      if(G.chain===0 && G.ply>=8 && G.ply<=120){
        const opp=1-G.turn;
        const b=boxes();
        const d=A.computeVRT(G.owner,opp,24);
        const dist=A.distancesFrom(G.pos);
        const dMe=dist[G.T[G.turn]], dOp=dist[G.T[opp]];
        rows.push({tris:b.tris, near:b.near, vN:vrtSize(d), vS:vrtSum(d), dd:(dMe>=0&&dOp>=0)?(dOp-dMe):null, ply:G.ply});
      }
      L.H.play(env,lg);
    }
  }
}
const withBox=rows.filter(r=>r.tris>0), noBox=rows.filter(r=>r.tris===0);
const avg=(a,s)=>a.length? (a.reduce((x,y)=>x+y[s],0)/a.length).toFixed(2):'-';
console.log('quiet pts', rows.length, 'with box', withBox.length);
console.log('avg | VRT size: box', avg(withBox,'vN'), 'nobox', avg(noBox,'vN'), '| VRT sum: box', avg(withBox,'vS'), 'nobox', avg(noBox,'vS'), '| dd: box', avg(withBox,'dd'), 'nobox', avg(noBox,'dd'));
// correlation tris vs vN
function corr(xs,ys){const n=xs.length;const mx=xs.reduce((a,b)=>a+b)/n,my=ys.reduce((a,b)=>a+b)/n;let sxy=0,sxx=0,syy=0;for(let i=0;i<n;i++){sxy+=(xs[i]-mx)*(ys[i]-my);sxx+=(xs[i]-mx)**2;syy+=(ys[i]-my)**2;}return sxy/Math.sqrt(sxx*syy);}
console.log('corr(tris, oppVRTsize)', corr(rows.map(r=>r.tris), rows.map(r=>r.vN)).toFixed(3));
console.log('corr(near, oppVRTsize)', corr(rows.map(r=>r.near), rows.map(r=>r.vN)).toFixed(3));
console.log('corr(ply, tris)', corr(rows.map(r=>r.ply), rows.map(r=>r.tris)).toFixed(3));
fs.writeFileSync('out/box_effect_rows.json', JSON.stringify(rows));
