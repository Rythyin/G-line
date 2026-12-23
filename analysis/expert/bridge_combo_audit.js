'use strict';
/* 审计：组合连招局面下，当前 hard AI（300ms 与 800ms）是否走了那条必杀割边 */
const fs = require('fs');
const L = require('./lib.js');
const env = L.H.load();
const { A, G } = env;
const files = ['out/baseline_hard_hard_s.json','out/final_official_expert1600_vs_hard800_64.json','out/proto20_turn1600_fixed_32.json'];
const xy = v => '(' + (v % G.W) + ',' + ((v / G.W) | 0) + ')';
const cases = [];
for (const f of files){
  const data = JSON.parse(fs.readFileSync(f, 'utf8'));
  for (const g of data.games){
    L.H.newMatch(env, { size:'s' });
    for (let i = 0; i < g.moves.length; i++){
      const lg = A.movesAt(G.pos, G.restrict).find(x => x.to === g.moves[i].to);
      if (!lg) break;
      if (G.ply >= 4){
        const rO = A.computeBridgePoints(G.owner, G.turn, 24, 25);
        if (!rO.cut && (rO.pts||[]).length){
          const cO = new Set(); for (const p of rO.pts) for (const k of (p.cuts||[])) cO.add(k);
          if (cO.size){
            const ms = A.movesAt(G.pos, G.restrict);
            const legal = ms.filter(m => cO.has(m.k));
            const combos = [];
            for (const m of legal){
              const prev = G.owner.get(m.k);
              G.owner.set(m.k, G.turn);
              const pT = A.pathTriggered(G.pos, m.to, m.k, G.turn, G.owner);
              const bT = A.isBoundary(m.to);
              if (pT || bT){
                const op=G.pos, or=G.restrict;
                G.pos = m.to; G.restrict = bT;
                let tm = null; try { tm = A.vrtFindTrapMove(G.owner, G.turn, 24); } catch(e){}
                G.pos = op; G.restrict = or;
                if (tm) combos.push({ to:m.to, deliver:tm.to });
              }
              if (prev === undefined) G.owner.delete(m.k); else G.owner.set(m.k, prev);
            }
            if (combos.length) cases.push({ file:f, seed:g.seed, ply:i, turn:G.turn, pos:G.pos, played:lg.to, combos });
          }
        }
      }
      L.H.play(env, lg);
    }
  }
}
console.log('combo cases', cases.length);
function replay(file, seed, at){
  const data = JSON.parse(fs.readFileSync(file,'utf8'));
  const g = data.games.find(x=>x.seed===seed);
  L.H.newMatch(env, { size:'s' });
  for (let i=0;i<at;i++){ const lg=A.movesAt(G.pos,G.restrict).find(x=>x.to===g.moves[i].to); if(!lg) return false; L.H.play(env,lg); }
  return G.winner===null;
}
let playedCombo=0;
for (const c of cases){
  replay(c.file, c.seed, c.ply);
  const comboTo = c.combos.map(x=>x.to);
  const hit = comboTo.includes(c.played);
  if (hit) playedCombo++;
  console.log((hit?'HIT ':'MISS') , 'seed',c.seed,'ply',c.ply,'turn',c.turn,'pos',xy(c.pos),'played',xy(c.played),'combos',comboTo.map(xy).join(','),'deliver',c.combos.map(x=>xy(x.deliver)).join(','));
}
console.log('AI played a combo-winning cut:', playedCombo, '/', cases.length);
