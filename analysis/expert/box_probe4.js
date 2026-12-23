'use strict';
/* 对手 VRT 什么时候被「大幅」裁掉？看绝对值：W 表规模（含长链）是否被忽视。
   之前只统计「棋盘格点 VRT」——注意 computeVRT 的 W（dist）在 7x15 中盘大多只有 3 个点，
   因为 VRT 只在「己方旧边」上扩展。真正的威胁可能来自「长连锁」而不在 VRT 表里。
   这里改为统计：① 对手 VRT 的 dist 总和（含层深）② 用 exWin（W 表）规模，比较两者。 */
const fs = require('fs');
const L = require('./lib.js');
const env = L.H.load();
const { A, G } = env;
const vrtSum = d => { let n=0; for(let i=0;i<d.length;i++) if(d[i]>0) n+=d[i]; return n; };
function wSize(turn){ const d=A.exWin(turn); let n=0; for(let i=0;i<d.length;i++) if(d[i]>0) n++; return n; }
const data=JSON.parse(fs.readFileSync('out/baseline_hard_hard_s.json','utf8'));
let rows=[];
for(const g of data.games.slice(0,4)){
  L.H.newMatch(env,{size:'s'});
  for(let i=0;i<g.moves.length;i++){
    const lg=A.movesAt(G.pos,G.restrict).find(x=>x.to===g.moves[i].to);
    if(!lg) break;
    if(G.chain===0 && G.ply>=6 && G.ply<=100){
      A.buildTables(); A.syncSearch();
      const opp=1-G.turn;
      const vS0=vrtSum(A.computeVRT(G.owner,opp,24));
      const w0=wSize(opp);
      rows.push({ply:G.ply, vSum:vS0, wSize:w0, wMe:wSize(G.turn)});
    }
    L.H.play(env,lg);
  }
}
console.log('rows', rows.length);
console.log('vrtSum dist', rows.filter(r=>r.vSum>0).length, '/', rows.length, 'wSize opp>0', rows.filter(r=>r.wSize>0).length, '/', rows.length);
console.log(JSON.stringify(rows.slice(0,14)));
