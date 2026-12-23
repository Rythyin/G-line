/* ============================================================
   局面级基准（可复现）：同局面下比较不同引擎所选着法的「裁判损失」
   ------------------------------------------------------------
   流程：
     1) 从已存对局里采样安静决策点（chain=0，ply 6..110）作为基准局面；
     2) 每个引擎在时间/深度限制下给出着法 m；
     3) 裁判：落子 m 后，用固定深度 d 的搜索（aiProbeDepth，确定性、不按时间截断）
        给出该局面的分数 v（从走子方视角）；引擎着法的「值」= v；
     4) 同局面下各引擎的值可直接比较（同一裁判、同一深度、确定性）。
   ============================================================ */
'use strict';
const fs = require('fs');
const path = require('path');
const L = require('./lib.js');
const env = L.H.load(process.env.GLINE_HTML || path.join(__dirname, 'index.proto.html'));
const { A, G } = env;

const SRC = process.argv[2] || 'out/baseline_hard_hard_s.json';
const MAX = +(process.argv[3] || 40);
const REF_D = +(process.argv[4] || 4);
const data = JSON.parse(fs.readFileSync(path.join(__dirname, SRC), 'utf8'));

/* 采样局面 */
const positions = [];
for (const g of data.games){
  if (!g.moves) continue;
  L.H.newMatch(env, { size:data.size || 's', cover:data.cover, life:data.life, lastStand:data.lastStand });
  for (let i = 0; i < g.moves.length; i++){
    const lg = A.movesAt(G.pos, G.restrict).find(x => x.to === g.moves[i].to);
    if (!lg) break;
    if (G.chain === 0 && G.ply >= 8 && G.ply <= 110 && (i % 17 === 3)){
      positions.push({ seed:g.seed, i, side:G.turn, ply:G.ply });
      if (positions.length >= MAX) break;
    }
    L.H.play(env, lg);
  }
  if (positions.length >= MAX) break;
}
console.log('基准局面数', positions.length, '裁判深度', REF_D);

function refValue(move){
  /* 落子后裁判 */
  if (G.winner !== null){
    return G.winner === (G.moves[G.moves.length - 1].turn) ? 999000 : -999000;
  }
  const r = A.aiProbeDepth(REF_D);
  /* aiProbeDepth 站在 G.turn 视角；我们需要走子方视角 = 落子方视角 */
  const mover = G.moves[G.moves.length - 1].turn;
  return (G.turn === mover) ? r.score : -r.score;
}

function run(engineName, budget){
  const out = [];
  for (const p of positions){
    L.H.newMatch(env, { size:data.size || 's', cover:data.cover, life:data.life, lastStand:data.lastStand });
    for (let i = 0; i < p.i; i++){
      const lg = A.movesAt(G.pos, G.restrict).find(x => x.to === g_moves(p, i));
      L.H.play(env, lg);
    }
    G.budgetOverride = budget;
    let m;
    if (engineName === 'hard'){ G.diff = 'hard'; m = A.aiThink(); }
    else if (engineName === 'master'){ G.diff = 'master'; m = A.aiThink ? (typeof A.masterThink === 'function' ? A.masterThink() : null) : A.aiThink(); }
    else { G.diff = 'hard'; m = A.aiThink(); }
    if (!m){ out.push({ ...p, move:-1, val:-999999 }); continue; }
    L.H.play(env, m);
    const v = refValue(m.to);
    out.push({ ...p, move:m.to, val:v });
  }
  return out;
}
function g_moves(p, i){ return DATA_MOVES[p.seed][i]; }
const DATA_MOVES = {};
for (const g of data.games) if (g.moves) DATA_MOVES[g.seed] = g.moves.map(x => x.to);

if (require.main === module){
  const budget = +(process.argv[5] || 300);
  const t0 = Date.now();
  const r = run('hard', budget);
  console.log('hard 完成', r.length, '个局面', Math.round((Date.now() - t0) / 1000) + 's');
  console.log('平均裁判值', (r.reduce((s, x) => s + x.val, 0) / r.length).toFixed(1));
  fs.writeFileSync(path.join(__dirname, 'out', 'bench_hard.json'), JSON.stringify(r));
}
module.exports = { run, positions, DATA_MOVES };
