/* 检查某局某一手之前的局面：候选、守卫、VRT 归属 */
'use strict';
const fs = require('fs');
const L = require('./lib.js');
const FILE = process.argv[2] || 'out/baseline_hard_hard_s.json';
const SEED = +(process.argv[3] || 20838);
const AT = +(process.argv[4] || 80);   // 在走第 AT 手之前停下（0 起）
const data = JSON.parse(fs.readFileSync(__dirname + '/' + FILE, 'utf8'));
const env = L.H.load();
const { A, G } = env;
const g = data.games.find(x => x.seed === SEED);
const W = data.size === 's' ? 7 : data.size === 'm' ? 11 : 15;
const xy = v => '(' + (v % W) + ',' + ((v / W) | 0) + ')';

L.H.newMatch(env, { size:data.size, cover:data.cover, life:data.life, lastStand:data.lastStand });
for (let i = 0; i < AT; i++){
  const legal = A.movesAt(G.pos, G.restrict).find(x => x.to === g.moves[i].to);
  L.H.play(env, legal);
}
const mover = G.turn, opp = 1 - mover;
console.log(`seed ${SEED} 停在第 ${AT} 手之前: pos=${xy(G.pos)} mover=${mover} chain=${G.chain} mustExtend=${G.mustExtend} restrict=${G.restrict} ply=${G.ply}`);
console.log(`  下一手(实际): ${xy(g.moves[AT].to)}`);
const Wme = A.computeVRT(G.owner, mover, 24), Wopp = A.computeVRT(G.owner, opp, 24);
const cnt = d => { let c = 0; for (let v = 0; v < G.N; v++) if (d[v] > 0) c++; return c; };
console.log(`  |Wme|=${cnt(Wme)} |Wopp|=${cnt(Wopp)}  pos in Wme=${Wme[G.pos]} pos in Wopp=${Wopp[G.pos]}`);
const ms = A.movesAt(G.pos, G.restrict);
for (const m of ms){
  const trig = A.pathTriggered(G.pos, m.to, m.k, mover, G.owner) || A.isBoundary(m.to);
  const stuck = A.selfStuckAfter(new Map(G.owner), G.pos, m.to, mover, G.prevK);
  let dAfter = '-';
  if (!trig && m.to !== G.T[mover] && m.to !== G.T[opp]) dAfter = A.vrtOppDistAfter(G.owner, opp, G.pos, m.to, m.k);
  console.log(`   -> ${xy(m.to).padEnd(7)} trig=${trig ? 1 : 0} selfStuck=${stuck ? 1 : 0} dOppAfter=${dAfter}  Wme[to]=${Wme[m.to]}  ${m.to === g.moves[AT].to ? '  <== played' : ''}`);
}
/* 打印棋盘上的边归属（简要）：每行用点阵 */
G.diff = 'hard'; G.budgetOverride = 0;
const st = A.aiProbeDepth(5); console.log('  probe d5:', st.nodes, Math.round(st.ms) + 'ms', 'score', st.score);
