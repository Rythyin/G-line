'use strict';
/* 箱视图思路验证：
   1) hard 对局里，每一步后双方 VRT 表规模变化；对手 VRT 缩小的步占多少
   2) 箱子（6 条边全画齐的方格）数量随对局变化；hard 是否在「造箱子」
   3) hard 的选着里，有多少步是「对手 VRT 显著缩小 / 造出箱子」的着法 */
const fs = require('fs');
const L = require('./lib.js');
const env = L.H.load();
const { A, G } = env;

function boxCount(){
  const W = G.W, H = G.H;
  const K = (x1,y1,x2,y2) => {
    const a = y1*W+x1, b = y2*W+x2;
    for (const nb of G.NB[a]) if (nb.to === b) return nb.k;
    return -1;
  };
  let n = 0;
  for (let y=0;y<H-1;y++) for (let x=0;x<W-1;x++){
    const es = [K(x,y,x+1,y), K(x,y+1,x+1,y+1), K(x,y,x,y+1), K(x+1,y,x+1,y+1), K(x,y,x+1,y+1), K(x+1,y,x,y+1)];
    if (es.every(k => k >= 0 && G.owner.has(k))) n++;
  }
  return n;
}
const vrtSize = d => { let n=0; for (let i=0;i<d.length;i++) if (d[i] > 0) n++; return n; };

const data = JSON.parse(fs.readFileSync('out/baseline_hard_hard_s.json','utf8'));
let tot=0, boxDelta=0, boxBefore=0, oppShrink=0, oppGrow=0, oppSame=0;
const rows=[];
for (const g of data.games.slice(0,6)){
  L.H.newMatch(env,{size:'s'});
  for (let i=0;i<g.moves.length;i++){
    const lg = A.movesAt(G.pos,G.restrict).find(x=>x.to===g.moves[i].to);
    if (!lg) break;
    if (G.chain === 0 && G.ply >= 6){
      tot++;
      const opp = 1 - G.turn;
      const d0 = A.computeVRT(G.owner, opp, 24); const s0 = vrtSize(d0);
      const b0 = boxCount();
      // simulate the played move (on G.owner directly)
      const prev = G.owner.get(lg.k);
      G.owner.set(lg.k, G.turn);
      const d1 = A.computeVRT(G.owner, opp, 24); const s1 = vrtSize(d1);
      const b1 = boxCount();
      if (prev === undefined) G.owner.delete(lg.k); else G.owner.set(lg.k, prev);
      if (b1 > b0) boxDelta++;
      if (b0 > 0) boxBefore++;
      if (s1 < s0) oppShrink++; else if (s1 > s0) oppGrow++; else oppSame++;
      rows.push({ ply:G.ply, s0, s1, b0, b1 });
    }
    L.H.play(env, lg);
  }
}
console.log('quiet decision points', tot);
console.log('opp VRT shrink', oppShrink, 'grow', oppGrow, 'same', oppSame);
console.log('moves creating a box', boxDelta, '| positions with boxes>0', boxBefore);
const sh = rows.map(r => r.s0 - r.s1);
const avg = sh.reduce((a,b)=>a+b,0)/sh.length;
console.log('avg opp VRT size delta (before-after)', avg.toFixed(2));
console.log('sample rows (first 12):', JSON.stringify(rows.slice(0,12)));
