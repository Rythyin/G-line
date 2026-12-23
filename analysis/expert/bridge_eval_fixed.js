'use strict';
/* 桥手受控实验（固定预算/确定性近似）：
   在桥割连招局面，用 aiProbeDepth(3) 裁判比较「桥手开」与「桥手关」的选着。
   只看两者不同的局面。 */
const fs = require('fs');
const L = require('./lib.js');
const env = L.H.load();
const { A, G } = env;
const files = ['out/baseline_hard_hard_s.json','out/final_official_expert1600_vs_hard800_64.json','out/proto20_turn1600_fixed_32.json'];
const xy = v => '(' + (v % G.W) + ',' + ((v / G.W) | 0) + ')';
const REFD = 3;

function findGame(seed){
  for (const f of files){
    const d = JSON.parse(fs.readFileSync(f, 'utf8'));
    const g = d.games.find(x => x.seed === seed);
    if (g) return g;
  }
  return null;
}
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
function refAfter(seed, at, to){
  if (!replay(seed, at)) return null;
  const turn = G.turn;
  const m = A.movesAt(G.pos, G.restrict).find(x => x.to === to);
  if (!m) return null;
  L.H.play(env, m);
  if (G.winner !== null) return (G.winner === turn) ? 900000 : -900000;
  const r = A.aiProbeDepth(REFD);
  return (G.turn === turn) ? r.score : -r.score;
}
const cases = JSON.parse(fs.readFileSync('out/combo_cases.json', 'utf8'));
const BUDGET = 300;
let better = 0, worse = 0, tie = 0;
const rows = [];
for (const c of cases){
  if (!replay(c.seed, c.ply)) continue;
  G.budgetOverride = BUDGET; G.diff = 'hard'; A.setBridgeMove(false);
  const mOff = A.aiThink();
  if (!replay(c.seed, c.ply)) continue;
  G.budgetOverride = BUDGET; G.diff = 'hard'; A.setBridgeMove(true);
  const mOn = A.aiThink();
  A.setBridgeMove(false);
  if (!mOff || !mOn || mOff.to === mOn.to) continue;
  const vOff = refAfter(c.seed, c.ply, mOff.to);
  const vOn = refAfter(c.seed, c.ply, mOn.to);
  if (vOn > vOff) better++; else if (vOn < vOff) worse++; else tie++;
  rows.push({ seed:c.seed, ply:c.ply, off:xy(mOff.to), on:xy(mOn.to), vOff, vOn });
  console.log(JSON.stringify(rows[rows.length-1]));
}
console.log('controlled: bridge on better', better, 'worse', worse, 'tie', tie);
fs.writeFileSync('out/bridge_eval_fixed.json', JSON.stringify({ rows, better, worse, tie }, null, 1));
