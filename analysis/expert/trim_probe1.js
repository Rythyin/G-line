'use strict';
/* 用户假设：「困难 AI 的许多决策都是在制造箱子、裁剪对手的 VRT（甚至彻底隔断）」
   这里把「对手威胁表」取成 W_opp = exWin(opp) 的点数（对手在哪些落点能一回合杀我），
   在 quiet / chain 决策点统计：
     · 全候选里 ΔW_opp 的最大值（正=我方裁剪了对手威胁）
     · hard 实际着法的 ΔW_opp
     · 「彻底隔断」= 走完后 W_opp 归零 的次数
*/
const fs = require('fs');
const L = require('./lib.js');
const env = L.H.load();
const { A, G } = env;
const wSize = d => { let n=0; for(let i=0;i<d.length;i++) if(d[i]>0) n++; return n; };

const data = JSON.parse(fs.readFileSync('out/baseline_hard_hard_s.json','utf8'));
const st = { quiet:{pts:0, maxPos:0, maxZero:0, chosenPos:0, chosenMax:0, bigTrim:0}, chain:{pts:0, maxPos:0, maxZero:0, chosenPos:0, chosenMax:0, bigTrim:0} };
const rows=[];
for (const g of data.games.slice(0,6)){
  L.H.newMatch(env,{size:'s'});
  for (let i=0;i<g.moves.length;i++){
    const lg = A.movesAt(G.pos,G.restrict).find(x=>x.to===g.moves[i].to);
    if (!lg) break;
    if (G.ply>=6 && G.ply<=110){
      const kind = G.chain===0?'quiet':'chain';
      st[kind].pts++;
      const root = G.turn, opp = 1-root;
      const ms = A.movesAt(G.pos,G.restrict).filter(m=>m.to!==G.T[opp] && m.to!==G.T[root]);
      if (ms.length>=2){
        A.buildTables(); A.syncSearch();
        const s0 = wSize(A.exWin(opp));
        let maxD = -1e9, zeroHit = false;
        const vals = new Map();
        for (const m of ms){
          const prev = G.owner.get(m.k);
          G.owner.set(m.k, root);
          A.syncSearch();
          const s1 = wSize(A.exWin(opp));
          if (prev===undefined) G.owner.delete(m.k); else G.owner.set(m.k, prev);
          const d = s0 - s1;
          vals.set(m.to, d);
          if (d > maxD) maxD = d;
          if (s1===0) zeroHit = true;
        }
        const ch = vals.get(lg.to);
        if (maxD > 0){ st[kind].maxPos++; const chMax = ch===maxD; if (chMax) st[kind].chosenMax++; }
        if (zeroHit) st[kind].maxZero++;
        if (ch > 0) st[kind].chosenPos++;
        if (ch >= 2) st[kind].bigTrim++;
        if (rows.length<20) rows.push({ ply:G.ply, kind, s0, n:ms.length, maxD, chosenD:ch, zeroHit });
      }
    }
    L.H.play(env, lg);
  }
}
console.log(JSON.stringify(st, null, 1));
console.log(JSON.stringify(rows.slice(0,14)));
