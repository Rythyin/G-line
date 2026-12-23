/* 在原型对局某一手之前停下，逐候选做深搜评估（不限时），定位错误决策 */
'use strict';
const fs = require('fs');
const L = require('./lib.js');
const FILE = process.argv[2] || 'out/proto_expert_vs_hard_s.json';
const SEED = +(process.argv[3] || 30000);
const AT = +(process.argv[4] || 73);
const NODE_D = +(process.argv[5] || 3);
const data = JSON.parse(fs.readFileSync(__dirname + '/' + FILE, 'utf8'));
const env = L.H.load(process.env.GLINE_HTML || 'index.proto.html');
const { A, G } = env;
const g = data.games.find(x => x.seed === SEED);
const Wh = data.size === 's' ? 7 : data.size === 'm' ? 11 : 15;
const xy = v => '(' + (v % Wh) + ',' + ((v / Wh) | 0) + ')';

L.H.newMatch(env, { size:data.size, cover:data.cover, life:data.life, lastStand:data.lastStand });
for (let i = 0; i < AT; i++){
  const legal = A.movesAt(G.pos, G.restrict).find(x => x.to === g.moves[i].to);
  L.H.play(env, legal);
}
const mover = G.turn, opp = 1 - mover;
console.log(`seed ${SEED} 第 ${AT} 手前: pos=${xy(G.pos)} mover=${mover} chain=${G.chain} mustExt=${G.mustExtend} restrict=${G.restrict} 实际走 ${xy(g.moves[AT].to)}`);
const W0 = A.computeVRT(G.owner, 0, 24), W1 = A.computeVRT(G.owner, 1, 24);
const cnt = d => { let c = 0; for (let v = 0; v < G.N; v++) if (d[v] > 0) c++; return c; };
console.log(`  |W0|=${cnt(W0)} |W1|=${cnt(W1)}  pos in W[mover]=${(mover?W1:W0)[G.pos]}`);
/* 候选评估：用原型引擎逐候选、限时 */
const ms = A.movesAt(G.pos, G.restrict);
A.EX_OPTS.maxD = NODE_D;
for (const m of ms){
  /* 临时把该手放到 G 上：直接调用 expert 内部不现实，这里只报告几何特征 */
  const trig = A.pathTriggered(G.pos, m.to, m.k, mover, G.owner) || A.isBoundary(m.to);
  const stuck = A.selfStuckAfter(new Map(G.owner), G.pos, m.to, mover, G.prevK);
  console.log(`   候选 ${xy(m.to).padEnd(7)} trig=${trig?1:0} selfStuck=${stuck?1:0}${m.to===g.moves[AT].to?'  <== 实际':''}`);
}
/* 让专家在此时刻思考（预算 1400），观察其选择与深度 */
G.budgetOverride = 1400;
const pick = A.expertThink();
console.log('  重新思考:', pick ? xy(pick.to) : 'null', JSON.stringify(A.EX_LAST()));
