'use strict';
/* 受控实验：在「存在桥割+同回合陷阱交付」的 32 个局面里，
   比较 hard(同预算) 在桥手开 / 关时的选择差异与命中。
   期待：关时漏走（REAL-MISS），开时应选中 combo 着法。 */
const fs = require('fs');
const L = require('./lib.js');
const env = L.H.load();
const { A, G } = env;
const files = ['out/baseline_hard_hard_s.json','out/final_official_expert1600_vs_hard800_64.json','out/proto20_turn1600_fixed_32.json'];
const xy = v => '(' + (v % G.W) + ',' + ((v / G.W) | 0) + ')';

function findGame(seed){
  for (const f of files){
    const d = JSON.parse(fs.readFileSync(f, 'utf8'));
    const g = d.games.find(x => x.seed === seed);
    if (g) return g;
  }
  return null;
}
// rebuild same combos list as audit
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
              const prev = G.owner.get(m.k); G.owner.set(m.k, G.turn);
              const pT = A.pathTriggered(G.pos, m.to, m.k, G.turn, G.owner), bT = A.isBoundary(m.to);
              if (pT || bT){
                const op = G.pos, or = G.restrict; G.pos = m.to; G.restrict = bT;
                let tm = null; try { tm = A.vrtFindTrapMove(G.owner, G.turn, 24); } catch(e){}
                G.pos = op; G.restrict = or;
                if (tm) combos.push(m.to);
              }
              if (prev === undefined) G.owner.delete(m.k); else G.owner.set(m.k, prev);
            }
            if (combos.length) cases.push({ seed:g.seed, ply:i, turn:G.turn, combos, played:lg.to });
          }
        }
      }
      L.H.play(env, lg);
    }
  }
}
console.log('combo cases loaded:', cases.length);

function replay(seed, at){
  const g = findGame(seed);
  L.H.newMatch(env, { size:'s' });
  for (let i = 0; i < at; i++){
    const lg = A.movesAt(G.pos, G.restrict).find(x => x.to === g.moves[i].to);
    if (!lg) return false;
    L.H.play(env, lg);
  }
  return G.winner === null;
}
const BUDGET = 300;
let offHit = 0, onHit = 0, onChanged = 0, onBetter = 0, onWorse = 0, onSame = 0;
for (const c of cases){
  // off
  if (!replay(c.seed, c.ply)) continue;
  G.budgetOverride = BUDGET; G.diff = 'hard'; A.setBridgeMove(false);
  const mOff = A.aiThink();
  // on
  if (!replay(c.seed, c.ply)) continue;
  G.budgetOverride = BUDGET; G.diff = 'hard'; A.setBridgeMove(true);
  const mOn = A.aiThink();
  A.setBridgeMove(false);
  const isOffCombo = mOff && c.combos.includes(mOff.to);
  const isOnCombo = mOn && c.combos.includes(mOn.to);
  if (isOffCombo) offHit++;
  if (isOnCombo) onHit++;
  if (mOff && mOn && mOff.to !== mOn.to){
    onChanged++;
    if (isOnCombo && !isOffCombo) onBetter++;
    else if (!isOnCombo && isOffCombo) onWorse++;
    else onSame++;
  }
  if (!isOffCombo && isOnCombo)
    console.log('bridge changed decision:', c.seed, c.ply, xy(mOff.to), '->', xy(mOn.to), '(combo', c.combos.map(xy).join(','), ')');
}
console.log('off hits combo', offHit, '/', cases.length, '| on hits combo', onHit, '| changed', onChanged, 'better', onBetter, 'worse', onWorse, 'neutral', onSame);
