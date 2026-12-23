/* ============================================================
   诊断 3：胜负是如何被「挤」出来的
   ------------------------------------------------------------
   对基线对局逐手回放，记录每个决策点（一方接手、且不在连锁中）：
     · safe = 不送表 / 不自陷 / 不自杀 的落点数（触发连锁的落点算 safe，
       因为回合没有交还；但连锁最终仍可能被迫走坏）
     · 双方 VRT 规模
     · 该手是否触发连锁
   目的：
     1) 输方 safe 从「充裕」掉到 0 是一手突变，还是逐步挤压？
     2) 赢方的「绝杀手」（走后令对手 safe=0）出现在终局前多少手？
     3) 赢方绝杀手的特征：是否触发连锁、落点是否在自己的 VRT 内
   ============================================================ */
'use strict';
const fs = require('fs');
const L = require('./lib.js');

const FILE = process.argv[2] || 'out/baseline_hard_hard_s.json';
const data = JSON.parse(fs.readFileSync(__dirname + '/' + FILE, 'utf8'));
const env = L.H.load();
const { A, G } = env;

function safeCount(mover){
  const opp = 1 - mover;
  const ms = A.movesAt(G.pos, G.restrict);
  const trigOf = m => A.pathTriggered(G.pos, m.to, m.k, mover, G.owner) || A.isBoundary(m.to);
  let n = 0;
  for (const m of ms){
    if (m.to === G.T[opp]) continue;
    if (m.to === G.T[mover]) { n++; continue; }
    if (A.selfStuckAfter(new Map(G.owner), G.pos, m.to, mover, G.prevK)) continue;
    if (trigOf(m)) { n++; continue; }
    if (A.vrtOppDistAfter(G.owner, opp, G.pos, m.to, m.k) < 1) n++;
  }
  return n;
}

const out = [];
for (const g of data.games){
  if (g.winner === null || g.winner < 0) continue;
  const loser = 1 - g.winner;
  L.H.newMatch(env, { size:data.size, cover:data.cover, life:data.life, lastStand:data.lastStand });
  const trace = [];
  const N = g.moves.length;
  for (let i = 0; i < N; i++){
    const legal = A.movesAt(G.pos, G.restrict).find(x => x.to === g.moves[i].to);
    if (!legal) break;
    const mover = G.turn;
    const inChain = G.chain > 0 || G.mustExtend;
    const sc = inChain ? null : safeCount(mover);
    trace.push({ i, mover, inChain, safe:sc, ply:G.ply });
    L.H.play(env, legal);
  }
  /* 输方所有非连锁决策点的 safe 序列 */
  const losDec = trace.filter(t => t.mover === loser && !t.inChain);
  /* 输方 safe==0 的第一次（且此后都是输方） */
  const firstZero = losDec.findIndex(t => t.safe === 0);
  /* 赢方的绝杀手：走后对手（非连锁）接手时 safe===0；找最早的那一手 */
  let killAt = -1;
  for (let k = 0; k < trace.length; k++){
    if (trace[k].mover !== g.winner) continue;
    /* 找到赢方走完后紧接着的输方非连锁决策点 */
    let j = k + 1;
    /* 如果后面还是赢方（连锁续走），跳过 */
    while (j < trace.length && trace[j].mover === g.winner) j++;
    if (j < trace.length && !trace[j].inChain && trace[j].safe === 0){ killAt = k; break; }
  }
  out.push({
    seed:g.seed, reason:g.reason, plies:g.plies, loser,
    losSafes: losDec.map(t => t.safe),
    firstZeroIdx: firstZero,
    fromEnd: firstZero < 0 ? null : (losDec.length - firstZero),
    killAt, killFromEnd: killAt < 0 ? null : (N - killAt),
    killInChain: killAt >= 0 ? trace[killAt].inChain : null
  });
}
for (const o of out){
  console.log(`seed ${o.seed} ${o.reason} 总${o.plies}手 输方safe序列: [${o.losSafes.join(',')}]`);
  console.log(`    输方safe首次归零: 第${o.firstZeroIdx}个决策 (距输方最后一次决策 ${o.fromEnd}); 赢方绝杀手在总第${o.killAt}手 (距终局 ${o.killFromEnd} 手)`);
}
