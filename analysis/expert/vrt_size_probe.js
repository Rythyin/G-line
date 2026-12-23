'use strict';
/* 观察 VRT/W 表规模在对局里是否长大 */
const fs = require('fs');
const L = require('./lib.js');
const env = L.H.load();
const { A, G } = env;
const vrtSize = d => { let n=0; for(let i=0;i<d.length;i++) if(d[i]>0) n++; return n; };
const data = JSON.parse(fs.readFileSync('out/baseline_hard_hard_s.json','utf8'));
for (const g of data.games.slice(0,3)){
  L.H.newMatch(env,{size:'s'});
  let line=[];
  for (let i=0;i<g.moves.length;i++){
    const lg = A.movesAt(G.pos,G.restrict).find(x=>x.to===g.moves[i].to);
    if (!lg) break;
    if (G.chain===0 && G.ply>=6 && G.ply<=120 && i%4===0){
      const d0=A.computeVRT(G.owner,0,24), d1=A.computeVRT(G.owner,1,24);
      line.push(G.ply+':'+vrtSize(d0)+'/'+vrtSize(d1));
    }
    L.H.play(env, lg);
  }
  console.log('seed',g.seed, line.join(' '));
}
