/* ============================================================
   诊断：困难档输棋的机制
   ------------------------------------------------------------
   读 arena 的输出（含逐手 moves），回放每局，取「输方最后一次
   自己决策的局面」做检查（每局只保留最后一次，不逐手累积）：
     1) 终局方式分布（goal / stuckExt / stuck / suicide / draw）
     2) 输方最后一手是否「送表」：不触发连锁且落点在对手 VRT 表内
     3) 输方最后一手决策时是否存在安全落点
     4) 该时刻对手 VRT 覆盖率、己方一步杀是否存在
   ============================================================ */
'use strict';
const fs = require('fs');
const L = require('./lib.js');

const FILE = process.argv[2] || 'out/baseline_hard_hard_s.json';
const data = JSON.parse(fs.readFileSync(__dirname + '/' + FILE, 'utf8'));
const env = L.H.load();
const { A, G } = env;

const stat = { total:0, reason:{}, loserLastGift:0, loserHadSafe:0, loserNoSafe:0,
               vrtCovAtLast:[], plies:[], loserLastTrig:0, loserDistAtLast:[],
               ownWinAvail:0, lastStuck:0 };

for (const g of data.games){
  if (g.winner === null || g.winner < 0) continue;
  stat.total++;
  stat.reason[g.reason] = (stat.reason[g.reason] || 0) + 1;
  stat.plies.push(g.plies);

  const loser = 1 - g.winner;
  let last = null;

  L.H.newMatch(env, { size: data.size, cover: data.cover, life: data.life, lastStand: data.lastStand });
  const N = g.moves.length;
  for (let i = 0; i < N; i++){
    const legal = A.movesAt(G.pos, G.restrict).find(x => x.to === g.moves[i].to);
    if (!legal){ console.log('  回放失败 seed', g.seed, 'at', i); break; }
    const mover = G.turn;
    if (mover === loser){
      const opp = 1 - mover;
      const Wopp = A.computeVRT(G.owner, opp, 24);
      let cnt = 0; for (let v = 0; v < G.N; v++) if (Wopp[v] > 0) cnt++;
      const ms = A.movesAt(G.pos, G.restrict);
      const selfStuck = m => A.selfStuckAfter(new Map(G.owner), G.pos, m.to, mover, G.prevK);
      const trigOf = m => A.pathTriggered(G.pos, m.to, m.k, mover, G.owner) || A.isBoundary(m.to);
      let safe = 0, ownWin = 0;
      for (const m of ms){
        if (m.to === G.T[mover]) { ownWin++; safe++; continue; }
        if (m.to === G.T[opp]) continue;
        if (selfStuck(m)) continue;
        if (trigOf(m)) { safe++; continue; }
        const d = A.vrtOppDistAfter(G.owner, opp, G.pos, m.to, m.k);
        if (d < 1) safe++;
      }
      const pTrig = trigOf(legal);
      let playedGift = false, playedDist = -2;
      if (legal.to !== G.T[mover] && legal.to !== G.T[opp]){
        if (!pTrig){
          playedDist = A.vrtOppDistAfter(G.owner, opp, G.pos, legal.to, legal.k);
          playedGift = playedDist >= 1;
        } else { playedDist = -1; }
      }
      last = { safe, ownWin, pTrig, playedGift, playedDist, cov:cnt / G.N,
               selfStuckNow: selfStuck(legal) };
    }
    L.H.play(env, legal);
  }
  if (last){
    stat.loserLastGift += last.playedGift ? 1 : 0;
    stat.loserLastTrig += last.pTrig ? 1 : 0;
    if (last.ownWin) stat.ownWinAvail++;
    if (last.selfStuckNow) stat.lastStuck++;
    stat.loserDistAtLast.push(last.playedDist);
    if (last.safe > 0) stat.loserHadSafe++; else stat.loserNoSafe++;
    stat.vrtCovAtLast.push(last.cov);
  }
}

console.log('局数', stat.total, '终局方式', stat.reason);
stat.plies.sort((a, b) => a - b);
console.log('步数 中位', stat.plies[stat.plies.length >> 1], '范围', stat.plies[0], '-', stat.plies[stat.plies.length - 1]);
console.log('输方最后一次决策：存在安全落点', stat.loserHadSafe, '/ 无安全落点', stat.loserNoSafe);
console.log('  最后一手送表(非触发且落在对手表内 dist>=1):', stat.loserLastGift);
console.log('  最后一手触发连锁(未交还回合):', stat.loserLastTrig);
console.log('  最后一手自陷:', stat.lastStuck);
console.log('  最后一手时己方有一步杀:', stat.ownWinAvail);
console.log('  最后一手落点对手表 dist:', stat.loserDistAtLast.join(', '));
console.log('  该时刻对手 VRT 覆盖率均值', (stat.vrtCovAtLast.reduce((a, b) => a + b, 0) / Math.max(1, stat.vrtCovAtLast.length)).toFixed(3));
