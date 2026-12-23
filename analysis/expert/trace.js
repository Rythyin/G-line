/* ============================================================
   诊断 2：逐手轨迹
   ------------------------------------------------------------
   对每局每一个「决策点」（非触发连锁的换手前），计算：
     - 走子方能否在本回合内直接赢（VRT[pos] > 0）：机会
     - 走子方是否有一步杀 / 两步杀
     - 走子方「安全落点」个数（不送表、不自陷；触发连锁的算安全）
     - 走子方走的是否是安全落点
     - 走完以后，对手能否一回合赢
   输出：
     1) 输方在过程中错过的「本回合可赢」机会（VRT 说能赢但没赢）
     2) 输方第一次落到「只剩 ≤1 个安全落点」是在终局前多少手
     3) 多少手是「交还时不在对手表内，但 2 手后被逼死」——用搜索分衡量
   ============================================================ */
'use strict';
const fs = require('fs');
const L = require('./lib.js');

const FILE = process.argv[2] || 'out/baseline_hard_hard_s.json';
const data = JSON.parse(fs.readFileSync(__dirname + '/' + FILE, 'utf8'));
const env = L.H.load();
const { A, G } = env;
const P = v => '(' + (v % G.W) + ',' + ((v / G.W) | 0) + ')';

let missedWin = 0, winOpp = 0;
const loseTrace = [];
const summary = { games:0, decisions:0, unsafeChosen:0, safeAvail:0, missedWinPositions:0 };

for (const g of data.games){
  if (g.winner === null || g.winner < 0) continue;
  summary.games++;
  const loser = 1 - g.winner;

  L.H.newMatch(env, { size: data.size, cover: data.cover, life: data.life, lastStand: data.lastStand });
  const N = g.moves.length;
  const rows = [];
  for (let i = 0; i < N; i++){
    const legal = A.movesAt(G.pos, G.restrict).find(x => x.to === g.moves[i].to);
    if (!legal){ break; }
    const mover = G.turn, opp = 1 - mover;
    const trigOf = m => A.pathTriggered(G.pos, m.to, m.k, mover, G.owner) || A.isBoundary(m.to);

    /* 该决策点：是否本回合可赢 */
    let canWinNow = false;
    const Wme = A.computeVRT(G.owner, mover, 24);
    if (Wme[G.pos] > 0) canWinNow = true;
    const msNow = A.movesAt(G.pos, G.restrict);
    const selfStuck = m => A.selfStuckAfter(new Map(G.owner), G.pos, m.to, mover, G.prevK);

    let safe = 0, unsafeNoTrig = 0;
    for (const m of msNow){
      if (m.to === G.T[mover]) { safe++; continue; }
      if (m.to === G.T[opp]) continue;
      if (selfStuck(m)) continue;
      if (trigOf(m)) { safe++; continue; }
      const d = A.vrtOppDistAfter(G.owner, opp, G.pos, m.to, m.k);
      if (d < 1) safe++;
    }
    const playedTrig = trigOf(legal);
    const playedSafe = playedTrig || legal.to === G.T[mover] ||
       (legal.to !== G.T[opp] && !selfStuck(legal) && A.vrtOppDistAfter(G.owner, opp, G.pos, legal.to, legal.k) < 1);
    if (canWinNow){
      summary.missedWinPositions++;
    }
    rows.push({ ply:i, mover, canWinNow, safe, playedSafe, trig:playedTrig,
                chain:G.chain, pos:G.pos, nLegal:msNow.length });
    if (!playedSafe) summary.unsafeChosen++;
    if (safe > 0) summary.safeAvail++;
    summary.decisions++;

    L.H.play(env, legal);
  }

  /* 输方相关 */
  const losRows = rows.filter(r => r.mover === loser);
  const winRows = rows.filter(r => r.mover !== loser && r.canWinNow);
  const losWinRows = losRows.filter(r => r.canWinNow);
  if (losWinRows.length) missedWin++;
  /* 输方第一次 safe <= 1 的决策点 */
  let firstLow = -1;
  for (let k = 0; k < losRows.length; k++){ if (losRows[k].safe <= 1){ firstLow = k; break; } }
  const lastLow = losRows.length - 1;
  loseTrace.push({
    seed:g.seed, reason:g.reason, plies:g.plies, loser,
    loserDecisions: losRows.length,
    loserCanWinNowCount: losWinRows.length,
    firstLowSafeAt: firstLow < 0 ? null : firstLow,
    lowSafeFrom: firstLow < 0 ? null : (losRows.length - firstLow),
    lastSafeCount: losRows.length ? losRows[losRows.length - 1].safe : null,
    tail: losRows.slice(-8).map(r => `p${r.ply} c${r.chain} safe${r.safe}${r.canWinNow ? ' WIN!' : ''}${r.playedSafe ? '' : ' ✗'}`)
  });
}

console.log(JSON.stringify(summary, null, 1));
console.log('输方有「本可一回合赢」的局数:', missedWin, '/', summary.games);
for (const t of loseTrace){
  console.log(`seed ${t.seed} ${t.reason} ${t.plies}手 输方${t.loser} 决策${t.loserDecisions}次 可赢未赢${t.loserCanWinNowCount} 次; 首次 safe<=1 在输方第${t.firstLowSafeAt}次决策(距终局${t.lowSafeFrom}次)`);
  console.log('   末段: ' + t.tail.join(' | '));
}
