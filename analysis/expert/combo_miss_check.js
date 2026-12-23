'use strict';
/* 检查 combo 审计里 MISS 的局面：实际走的着法是否也已必胜（一步进中点 / 两步杀 / 陷阱手 / 另一 combo） */
const fs = require('fs');
const L = require('./lib.js');
const env = L.H.load();
const { A, G } = env;
const files = ['out/baseline_hard_hard_s.json','out/final_official_expert1600_vs_hard800_64.json','out/proto20_turn1600_fixed_32.json'];
const xy = v => '(' + (v % G.W) + ',' + ((v / G.W) | 0) + ')';
function findGame(seed){ for (const f of files){ const d=JSON.parse(fs.readFileSync(f,'utf8')); const g=d.games.find(x=>x.seed===seed); if(g) return {file:f,g}; } return null; }
function replay(seed, at, comboList){
  const {g} = findGame(seed);
  L.H.newMatch(env, { size:'s' });
  for (let i=0;i<at;i++){ const lg=A.movesAt(G.pos,G.restrict).find(x=>x.to===g.moves[i].to); if(!lg) return false; L.H.play(env,lg); }
  return G.winner===null;
}
// reuse the combo audit logic
const cases=[];
for (const f of files){
  const data=JSON.parse(fs.readFileSync(f,'utf8'));
  for (const g of data.games){
    L.H.newMatch(env,{size:'s'});
    for(let i=0;i<g.moves.length;i++){
      const lg=A.movesAt(G.pos,G.restrict).find(x=>x.to===g.moves[i].to); if(!lg) break;
      if(G.ply>=4){
        const rO=A.computeBridgePoints(G.owner,G.turn,24,25);
        if(!rO.cut && (rO.pts||[]).length){
          const cO=new Set(); for(const p of rO.pts) for(const k of (p.cuts||[])) cO.add(k);
          if(cO.size){
            const ms=A.movesAt(G.pos,G.restrict); const legal=ms.filter(m=>cO.has(m.k));
            const combos=[];
            for(const m of legal){
              const prev=G.owner.get(m.k); G.owner.set(m.k,G.turn);
              const pT=A.pathTriggered(G.pos,m.to,m.k,G.turn,G.owner), bT=A.isBoundary(m.to);
              if(pT||bT){ const op=G.pos,orr=G.restrict; G.pos=m.to; G.restrict=bT;
                let tm=null; try{tm=A.vrtFindTrapMove(G.owner,G.turn,24);}catch(e){}
                G.pos=op; G.restrict=orr; if(tm) combos.push(m.to); }
              if(prev===undefined) G.owner.delete(m.k); else G.owner.set(m.k,prev);
            }
            if(combos.length) cases.push({file:f,seed:g.seed,ply:i,turn:G.turn,combos,played:lg.to});
          }
        }
      }
      L.H.play(env,lg);
    }
  }
}
let miss=0, missButAltWin=0;
for(const c of cases){
  if (c.combos.includes(c.played)) continue;
  miss++;
  if (!replay(c.seed, c.ply)) continue;
  const root=G.turn; const ms=A.movesAt(G.pos,G.restrict);
  // 判断实际走法是否本身就是某类必胜手
  const mPlayed=ms.find(x=>x.to===c.played);
  let altWin=false;
  if (mPlayed){
    if (mPlayed.to===G.T[root]) altWin=true;
    else {
      // 模拟：触发→可交付陷阱 / 非触发→陷阱手
      const prev=G.owner.get(mPlayed.k); G.owner.set(mPlayed.k,root);
      const pT=A.pathTriggered(G.pos,mPlayed.to,mPlayed.k,root,G.owner), bT=A.isBoundary(mPlayed.to);
      if(pT||bT){ const op=G.pos,orr=G.restrict; G.pos=mPlayed.to; G.restrict=bT;
        let tm=null; try{tm=A.vrtFindTrapMove(G.owner,root,24);}catch(e){}
        G.pos=op; G.restrict=orr; if(tm) altWin=true; }
      else { const w=A.trapAfterMove?A.trapAfterMove(G.owner,root,mPlayed,24):null; if(w) altWin=true; }
      if(prev===undefined) G.owner.delete(mPlayed.k); else G.owner.set(mPlayed.k,prev);
    }
  }
  if (altWin) missButAltWin++;
  console.log((altWin?'ALT-WIN ':'REAL-MISS'), 'seed',c.seed,'ply',c.ply,'turn',c.turn,'played',xy(c.played),'combos',c.combos.map(xy).join(','));
}
console.log('MISS',miss,'of which played move is also a forced win:',missButAltWin);
