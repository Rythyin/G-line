/* ============================================================
   诊断 4：输方最后一手的上下文（是否在连锁中）
   ------------------------------------------------------------
   对基线每一局，重放到终局前输方的最后一手，记录：
     - 是否处于连锁中（G.chain > 0 或 G.mustExtend）
     - 连锁已持续步数 chain、restrict
     - 若不在连锁中：落点是否送表
     - 若在连锁中：这一手是否触发（不走就停）/ 是否自陷
   ============================================================ */
'use strict';
const fs = require('fs');
const L = require('./lib.js');

const FILE = process.argv[2] || 'out/baseline_hard_hard_s.json';
const data = JSON.parse(fs.readFileSync(__dirname + '/' + FILE, 'utf8'));
const env = L.H.load();
const { A, G } = env;

const rows = [];
for (const g of data.games){
  if (g.winner === null || g.winner < 0) continue;
  const loser = 1 - g.winner;
  L.H.newMatch(env, { size:data.size, cover:data.cover, life:data.life, lastStand:data.lastStand });
  let last = null;
  const N = g.moves.length;
  for (let i = 0; i < N; i++){
    const legal = A.movesAt(G.pos, G.restrict).find(x => x.to === g.moves[i].to);
    if (!legal) break;
    const mover = G.turn;
    if (mover === loser){
      const trig = A.pathTriggered(G.pos, legal.to, legal.k, mover, G.owner) || A.isBoundary(legal.to);
      last = { ply:i, chain:G.chain, mustExtend:G.mustExtend, restrict:G.restrict,
               trig, to:legal.to, tgt:mover===0?'T0':'T1',
               goal: legal.to === G.T[mover], suicide: legal.to === G.T[1-mover] };
    }
    L.H.play(env, legal);
  }
  if (last){
    rows.push(Object.assign({ seed:g.seed, reason:g.reason, plies:g.plies }, last));
  }
}
console.log('seed      reason   plies chain mustExt restrict trig goal suicide');
for (const r of rows){
  console.log([r.seed, r.reason.padEnd(9), String(r.plies).padStart(4), String(r.chain).padStart(5),
    String(r.mustExtend).padStart(5), String(r.restrict).padStart(8), String(r.trig).padStart(5),
    String(r.goal).padStart(5), String(r.suicide).padStart(7)].join('  '));
}
const inChain = rows.filter(r => r.chain > 0 || r.mustExtend).length;
console.log('\n输方最后一手处于连锁中:', inChain, '/', rows.length);
console.log('连锁中且不触发（被迫停手交还）:', rows.filter(r => (r.chain > 0 || r.mustExtend) && !r.trig).length);
console.log('连锁中且触发（续走）:', rows.filter(r => (r.chain > 0 || r.mustExtend) && r.trig).length);
