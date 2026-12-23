'use strict';
/* 同一个「裁剪对手威胁」量的另一定义：用 computeVRT 的 W_opp（含长链 dist）
   看 hard 的选着是否裁了对手 VRT（点数或 dist 总和），并与实际胜负关联。 */
const fs = require('fs');
const L = require('./lib.js');
const env = L.H.load();
const { A, G } = env;
const vrtSize = d => { let n=0; for(let i=0;i<d.length;i++) if(d[i]>0) n++; return n; };
const vrtSum = d => { let n=0; for(let i=0;i<d.length;i++) if(d[i]>0) n+=d[i]; return n; };
const data = JSON.parse(fs.readFileSync('out/baseline_hard_hard_s.json','utf8'));
let pts=0, hasPos=0, chosePos=0, sumPos=0, choseSumPos=0;
const rows=[];
for (const g of data.games.slice(0,6)){
  L.H.newMatch(env,{size:'s'});
  for (let i=0;i<g.moves.length;i++){
    const lg = A.movesAt(G.pos,G.restrict).find(x=>x.to===g.moves[i].to);
    if (!lg) break;
    if (G.chain===0 && G.ply>=6 && G.ply<=100){
      pts++;
      const root=G.turn, opp=1-root;
      const ms = A.movesAt(G.pos,G.restrict).filter(m=>m.to!==G.T[opp] && m.to!==G.T[root]);
      if (ms.length>=2){
        const s0=vrtSize(A.computeVRT(G.owner,opp,24)), u0=vrtSum(A.computeVRT(G.owner,opp,24));
        let maxS=-1e9, maxU=-1e9; const vals=new Map();
        for (const m of ms){
          const prev=G.owner.get(m.k); G.owner.set(m.k,root);
          const d=A.computeVRT(G.owner,opp,24);
          const s1=vrtSize(d), u1=vrtSum(d);
          if (prev===undefined)G.owner.delete(m.k); else G.owner.set(m.k,prev);
          vals.set(m.to,{ds:s0-s1,du:u0-u1});
          if (s0-s1>maxS)maxS=s0-s1;
          if (u0-u1>maxU)maxU=u0-u1;
        }
        const ch=vals.get(lg.to);
        if (maxS>0){hasPos++; if(ch.ds===maxS)chosePos++;}
        if (maxU>0){sumPos++; if(ch.du===maxU)choseSumPos++;}
        if (rows.length<16) rows.push({ply:G.ply,n:ms.length,maxS,maxU,chS:ch.ds,chU:ch.du});
      }
    }
    L.H.play(env, lg);
  }
}
console.log('pts',pts,'| size cand pos',hasPos,'chose max',chosePos,'| sum cand pos',sumPos,'chose max',choseSumPos);
console.log(JSON.stringify(rows.filter(r=>r.maxS>0||r.maxU>0)));
