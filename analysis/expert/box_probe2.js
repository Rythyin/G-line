'use strict';
/* 大棋盘（11×19）上：箱子数与对手 VRT 缩减统计 */
const fs = require('fs');
const L = require('./lib.js');
const env = L.H.load();
const { A, G } = env;
function boxCount(){
  const W = G.W, H = G.H;
  const K = (x1,y1,x2,y2) => { const a=y1*W+x1, b=y2*W+x2; for (const nb of G.NB[a]) if (nb.to===b) return nb.k; return -1; };
  let n = 0;
  for (let y=0;y<H-1;y++) for (let x=0;x<W-1;x++){
    const es=[K(x,y,x+1,y),K(x,y+1,x+1,y+1),K(x,y,x,y+1),K(x+1,y,x+1,y+1),K(x,y,x+1,y+1),K(x+1,y,x,y+1)];
    if (es.every(k=>k>=0&&G.owner.has(k))) n++;
  }
  return n;
}
const vrtSize = d => { let n=0; for(let i=0;i<d.length;i++) if(d[i]>0)n++; return n; };
// use the m-board expert-vs-hard game file
const file = 'out/proto16_expert_vs_hard_m11x19.json';
const data = JSON.parse(fs.readFileSync(file,'utf8'));
console.log('m-board games:', data.games.length);
let tot=0, boxInc=0, shrink=0, grow=0, same=0;
const samples=[];
for (const g of data.games.slice(0,4)){
  L.H.newMatch(env,{size:'m'});
  for (let i=0;i<g.moves.length;i++){
    const lg = A.movesAt(G.pos,G.restrict).find(x=>x.to===g.moves[i].to);
    if (!lg) break;
    if (G.chain===0 && G.ply>=10 && G.ply<=200){
      const opp = 1-G.turn;
      const s0 = vrtSize(A.computeVRT(G.owner, opp, 24));
      const b0 = boxCount();
      const prev = G.owner.get(lg.k);
      G.owner.set(lg.k, G.turn);
      const s1 = vrtSize(A.computeVRT(G.owner, opp, 24));
      const b1 = boxCount();
      if (prev===undefined) G.owner.delete(lg.k); else G.owner.set(lg.k, prev);
      tot++;
      if (b1>b0) boxInc++;
      if (s1<s0) shrink++; else if (s1>s0) grow++; else same++;
      if (samples.length<10) samples.push({ply:G.ply,b0,b1,s0,s1});
    }
    L.H.play(env, lg);
  }
}
console.log('quiet pts', tot, 'moves creating box', boxInc, '| opp VRT shrink', shrink, 'grow', grow, 'same', same);
console.log(JSON.stringify(samples));
